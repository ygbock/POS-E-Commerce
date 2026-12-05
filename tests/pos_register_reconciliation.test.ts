process.env.NODE_ENV = 'test';
import assert from 'node:assert';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { getDatabaseClient } from '../server/db/client';
import { runMigrations } from '../server/db/migrator';
import { PosService } from '../server/services/posService';
import { PosRepository } from '../server/repositories/posRepository';
import { OrderRepository } from '../server/repositories/orderRepository';
import { InventoryRepository } from '../server/repositories/inventoryRepository';
import { AuditRepository } from '../server/repositories/auditRepository';
import { getBillDefinitionsForCurrency, computeDenominationSum } from '../src/utils/cashDenominations';

async function runTests() {
  console.log('Running POS Register, Cashier Reconciliation & Owner Routing Tests...');

  const db = getDatabaseClient({ forceNew: true });
  await runMigrations(db);

  await db.exec(`
    INSERT INTO organizations (id, name, code, is_active) VALUES
      ('org_rec_a', 'Recon Org A', 'REC_A', TRUE),
      ('org_rec_b', 'Recon Org B', 'REC_B', TRUE)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO locations (id, organization_id, code, name, type) VALUES
      ('loc_rec_a', 'org_rec_a', 'RA1', 'Recon Store A', 'Retail Store'),
      ('loc_rec_b', 'org_rec_b', 'RB1', 'Recon Store B', 'Retail Store')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO units_of_measure (id, organization_id, code, name, category) VALUES
      ('uom_rec_a', 'org_rec_a', 'PCS', 'Piece', 'Count')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO products (id, organization_id, name, slug, status, product_type, unit_code, tax_rate) VALUES
      ('prod_rec_1', 'org_rec_a', 'Ceramic Kettle', 'ceramic-kettle', 'active', 'standard', 'PCS', 0.00)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO product_variants (id, organization_id, product_id, sku, barcode, name, cost_price, retail_price) VALUES
      ('var_rec_1', 'org_rec_a', 'prod_rec_1', 'KTL-01', '77009911', 'White 1.5L', 20.00, 45.00)
    ON CONFLICT (id) DO NOTHING;
  `);

  const invRepo = new InventoryRepository(db);
  const posRepo = new PosRepository(db);
  const orderRepo = new OrderRepository(db);
  const auditRepo = new AuditRepository(db);
  const posService = new PosService(posRepo, orderRepo, invRepo, auditRepo, db);

  await invRepo.recordMovement({
    organization_id: 'org_rec_a',
    location_id: 'loc_rec_a',
    variant_id: 'var_rec_1',
    movement_type: 'PURCHASE_RECEIVE',
    quantity_change: '20.0000',
    unit_cost: '20.00',
    performed_by: 'test-seed',
    idempotency_key: `seed_${crypto.randomUUID()}`,
  });

  // 1. Open register session
  const session = await posService.openSession('org_rec_a', 'loc_rec_a', 'Terminal 01', 'alice@recon.test', '100.00');
  assert.strictEqual(session.status, 'OPEN');
  assert.strictEqual(session.expected_cash, '100.00');

  // 2. Reject invalid cash movements (zero amount / empty reason)
  await assert.rejects(
    () => posService.recordCashMovement(session.id, 'org_rec_a', 'Cash In', '0.00', 'Invalid zero', 'alice@recon.test'),
    /greater than zero/i
  );
  await assert.rejects(
    () => posService.recordCashMovement(session.id, 'org_rec_a', 'Cash Out', '15.00', '   ', 'alice@recon.test'),
    /reason/i
  );

  // 3. Record valid Cash In and Cash Out movements & verify expected_cash math
  await posService.recordCashMovement(session.id, 'org_rec_a', 'Cash In', '50.00', 'Safe float top-up', 'alice@recon.test');
  await posService.recordCashMovement(session.id, 'org_rec_a', 'Cash Out', '12.50', 'Courier fee payout', 'alice@recon.test');

  const afterMovements = await posRepo.findSessionById(session.id, 'org_rec_a');
  assert.strictEqual(afterMovements?.expected_cash, '137.50'); // 100 + 50 - 12.50

  // 4. Perform cash sale checkout & refund
  const sale = await posService.checkout({
    organization_id: 'org_rec_a',
    location_id: 'loc_rec_a',
    session_id: session.id,
    cashier_name: 'alice@recon.test',
    cart_items: [{ variant_id: 'var_rec_1', quantity: '2.0000' }],
    payment_method: 'Cash',
    amount_paid: '90.00',
    idempotency_key: `sale_${crypto.randomUUID()}`,
  });
  assert.strictEqual(sale.order.total_amount, '90.00');

  // Expected cash = 137.50 + 90.00 = 227.50
  const beforeClose = await posRepo.findSessionById(session.id, 'org_rec_a');
  assert.strictEqual(beforeClose?.expected_cash, '227.50');

  // 5. Reject mismatched second count during closeSession
  await assert.rejects(
    () =>
      posService.closeSession(session.id, 'org_rec_a', '225.00', 'manager@recon.test', {
        secondCount: '220.00',
        varianceReason: 'Change Dispense Error',
      }),
    /VALIDATION_ERROR/
  );

  // 6. Close session with valid double-checked count & full reconciliation metadata
  const closed = await posService.closeSession(session.id, 'org_rec_a', '225.00', 'manager@recon.test', {
    secondCount: '225.00',
    varianceReason: 'Change Dispense Error',
    notes: 'Short 2.50 on rush hour change.',
    denominations: {
      hundreds: 0,
      fifties: 0,
      twenties: 5,
      tens: 4,
      fives: 3,
      twos: 6,
      ones: 8,
      coins: 5,
    },
  });

  assert.strictEqual(closed.status, 'CLOSED');
  assert.strictEqual(closed.expected_cash, '227.50');
  assert.strictEqual(closed.counted_cash, '225.00');
  assert.strictEqual(closed.variance, '-2.50');
  assert.strictEqual(closed.closing_actor, 'manager@recon.test');

  // 7. Verify summary, cash movements list, and reconciliation audit trail persistence
  const [summary, movementsMap, reconMap] = await Promise.all([
    posRepo.getSessionSummary(session.id, 'org_rec_a'),
    posRepo.listCashMovementsForSessions([session.id], 'org_rec_a'),
    posRepo.getSessionReconciliationMap([session.id], 'org_rec_a'),
  ]);

  assert.strictEqual(summary.transactions_count, 1);
  assert.strictEqual(summary.total_cash_sales, '90.00');
  assert.strictEqual(summary.cash_in_total, '50.00');
  assert.strictEqual(summary.cash_out_total, '12.50');

  const movements = movementsMap.get(session.id) || [];
  assert.strictEqual(movements.length, 2);
  assert.strictEqual(movements[0].type, 'Cash In');
  assert.strictEqual(movements[1].type, 'Cash Out');

  const recon = reconMap.get(session.id);
  assert.ok(recon, 'Reconciliation metadata must be persisted in audit_events');
  assert.strictEqual(recon?.primaryCount, 225);
  assert.strictEqual(recon?.secondCount, 225);
  assert.strictEqual(recon?.variance, -2.5);
  assert.strictEqual(recon?.varianceReason, 'Change Dispense Error');
  assert.strictEqual(recon?.notes, 'Short 2.50 on rush hour change.');
  assert.strictEqual(recon?.denominations?.twenties, 5);
  assert.strictEqual(recon?.denominations?.fives, 3);
  assert.strictEqual(recon?.denominations?.twos, 6);
  assert.strictEqual(recon?.denominations?.ones, 8);

  // SLE denomination definitions and sum helper checks
  const sleBills = getBillDefinitionsForCurrency('SLE');
  assert.deepStrictEqual(
    sleBills.map((b) => b.value),
    [20, 10, 5, 2, 1]
  );
  assert.strictEqual(
    computeDenominationSum({ twenties: 2, tens: 1, fives: 1, twos: 3, ones: 4, coins: 0.5 }),
    65.5
  );

  // 8. Verify cross-tenant isolation on movements and reconciliation lookups
  const [crossMovements, crossRecon] = await Promise.all([
    posRepo.listCashMovementsForSessions([session.id], 'org_rec_b'),
    posRepo.getSessionReconciliationMap([session.id], 'org_rec_b'),
  ]);
  assert.strictEqual(crossMovements.size, 0);
  assert.strictEqual(crossRecon.size, 0);
  console.log('  [PASS] Register cash movements, double-check reconciliation persistence, and tenant isolation verified');

  // 9. Source Contract Checks: Owner Portal Redirect & Register UI
  const portalSrc = fs.readFileSync('src/components/merchant/BusinessOwnerPortal.tsx', 'utf8');
  assert.ok(
    portalSrc.indexOf('if (loading)') < portalSrc.indexOf('if (onboardingRequested)'),
    'BusinessOwnerPortal must check loading state before onboarding fallback'
  );
  assert.doesNotMatch(
    portalSrc,
    /if\s*\(\s*onboardingRequested\s*\|\|\s*businesses\.length\s*===\s*0\s*\)/,
    'BusinessOwnerPortal must not hijack businesses.length === 0 into DiscoveryBusinessContainer'
  );

  const sidebarSrc = fs.readFileSync('src/components/layout/Sidebar.tsx', 'utf8');
  assert.match(sidebarSrc, /btn-sidebar-merchant-portal/);
  assert.match(sidebarSrc, /window\.location\.assign\('\/business'\)/);

  const headerSrc = fs.readFileSync('src/components/layout/Header.tsx', 'utf8');
  assert.match(headerSrc, /Merchant Portal/);

  const discoveryHeaderSrc = fs.readFileSync('src/components/discovery/DiscoveryHeader.tsx', 'utf8');
  assert.match(discoveryHeaderSrc, /Merchant Portal/);

  const loginSrc = fs.readFileSync('src/components/auth/LoginPage.tsx', 'utf8');
  assert.match(loginSrc, /window\.location\.assign\('\/business'\)/);

  const shiftModalSrc = fs.readFileSync('src/components/pos/ShiftModal.tsx', 'utf8');
  assert.match(shiftModalSrc, /toBaseCurrency/);
  assert.match(shiftModalSrc, /secondCount:\s*secondCountBase\.toFixed\(2\)/);
  assert.match(shiftModalSrc, /varianceReason/);
  assert.match(shiftModalSrc, /reloadActiveLocationSessions/);
  assert.match(shiftModalSrc, /getBillDefinitionsForCurrency/);
  assert.match(shiftModalSrc, /h-\[100dvh\]/);

  const cashModalSrc = fs.readFileSync('src/components/pos/CashMovementModal.tsx', 'utf8');
  assert.match(cashModalSrc, /await addPosCashMovement/);
  assert.match(cashModalSrc, /h-\[100dvh\]/);

  const reportModalSrc = fs.readFileSync('src/components/pos/ReconciliationReportModal.tsx', 'utf8');
  assert.doesNotMatch(reportModalSrc, /Elena Rostova|Marcus Vance/);
  assert.match(reportModalSrc, /modalManager\.registerModal\('pos-reconciliation-report-modal'/);
  assert.match(reportModalSrc, /escapeCsvCell/);
  assert.match(reportModalSrc, /h-\[100dvh\]/);

  console.log('  [PASS] Owner Merchant Portal routing & POS Register UI contracts verified');
  console.log('All POS Register, Reconciliation & Owner Routing tests PASSED!');
}

runTests().catch((err) => {
  console.error('POS Register & Reconciliation tests FAILED:', err);
  process.exit(1);
});
