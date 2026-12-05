process.env.NODE_ENV = 'test';
import assert from 'node:assert';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { getDatabaseClient } from '../server/db/client';
import { runMigrations } from '../server/db/migrator';
import { PosService } from '../server/services/posService';
import { PosRepository, stripReturnFingerprintPrefix } from '../server/repositories/posRepository';
import { OrderRepository } from '../server/repositories/orderRepository';
import { InventoryRepository } from '../server/repositories/inventoryRepository';
import { AuditRepository } from '../server/repositories/auditRepository';
import { parseReturnReceiptCode } from '../src/utils/returnReceiptParser';

async function runTests() {
  console.log('Running POS Return & Refund Upgrade Tests...');

  // 1. Receipt QR & Barcode Parser Tests
  const p1 = parseReturnReceiptCode('https://abacha.app/returns?order=ORD-8801&verify=ABCD1234', 'scanner');
  assert.strictEqual(p1?.orderLookup, 'ORD-8801');
  assert.strictEqual(p1?.verifyCode, 'ABCD1234');
  assert.strictEqual(p1?.sourceType, 'qr-url');

  const p2 = parseReturnReceiptCode('https://abacha.app/receipt/ORD-9910?token=XYZ999', 'scanner');
  assert.strictEqual(p2?.orderLookup, 'ORD-9910');
  assert.strictEqual(p2?.verifyCode, 'XYZ999');
  assert.strictEqual(p2?.sourceType, 'qr-url');

  const p3 = parseReturnReceiptCode(
    'TAX-VERIFY|ORD-7742|AMT:125.00|TAX:10.00|HASH:FA1299|DATE:2026-12-01',
    'scanner'
  );
  assert.strictEqual(p3?.orderLookup, 'ORD-7742');
  assert.strictEqual(p3?.verifyCode, 'FA1299');
  assert.strictEqual(p3?.sourceType, 'tax-verify');

  const p4 = parseReturnReceiptCode('{"orderNumber":"ORD-5521","verify":"C0DE"}', 'scanner');
  assert.strictEqual(p4?.orderLookup, 'ORD-5521');
  assert.strictEqual(p4?.verifyCode, 'C0DE');
  assert.strictEqual(p4?.sourceType, 'qr-json');

  const p5 = parseReturnReceiptCode('#ORD-4410', 'manual');
  assert.strictEqual(p5?.orderLookup, 'ORD-4410');
  assert.strictEqual(p5?.sourceType, 'manual');

  assert.strictEqual(parseReturnReceiptCode('   ', 'scanner'), null);
  console.log('  [PASS] Receipt QR/Barcode parser handles all 5 formats safely');

  // 2. Backend Repository, Tenant Isolation & Cash Drawer Session Reconciliation Tests
  const db = getDatabaseClient({ forceNew: true });
  await runMigrations(db);

  await db.exec(`
    INSERT INTO organizations (id, name, code, is_active) VALUES
      ('org_ret_a', 'Return Org A', 'RET_A', TRUE),
      ('org_ret_b', 'Return Org B', 'RET_B', TRUE)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO locations (id, organization_id, code, name, type) VALUES
      ('loc_ret_a', 'org_ret_a', 'LA', 'Main Store A', 'Retail Store'),
      ('loc_ret_b', 'org_ret_b', 'LB', 'Main Store B', 'Retail Store')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO units_of_measure (id, organization_id, code, name, category) VALUES
      ('uom_ret_a', 'org_ret_a', 'PCS', 'Piece', 'Count')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO products (id, organization_id, name, slug, status, product_type, unit_code, tax_rate) VALUES
      ('prod_ret_1', 'org_ret_a', 'Espresso Grinder', 'espresso-grinder', 'active', 'standard', 'PCS', 0.00)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO product_variants (id, organization_id, product_id, sku, barcode, name, cost_price, retail_price) VALUES
      ('var_ret_1', 'org_ret_a', 'prod_ret_1', 'GRIND-01', '88001122', 'Matte Black', 40.00, 100.00)
    ON CONFLICT (id) DO NOTHING;
  `);

  const invRepo = new InventoryRepository(db);
  const posRepo = new PosRepository(db);
  const orderRepo = new OrderRepository(db);
  const auditRepo = new AuditRepository(db);
  const posService = new PosService(posRepo, orderRepo, invRepo, auditRepo, db);

  // Seed initial inventory (10 units)
  await invRepo.recordMovement({
    organization_id: 'org_ret_a',
    location_id: 'loc_ret_a',
    variant_id: 'var_ret_1',
    movement_type: 'PURCHASE_RECEIVE',
    quantity_change: '10.0000',
    unit_cost: '40.00',
    performed_by: 'test-runner',
    idempotency_key: `seed_${crypto.randomUUID()}`,
  });

  // Open Shift 1, make sale, close Shift 1, open Shift 2, process cash return on Shift 2
  const shift1 = await posService.openSession('org_ret_a', 'loc_ret_a', 'POS-1', 'Cashier 1', '100.00');

  const checkoutRes = await posService.checkout({
    organization_id: 'org_ret_a',
    location_id: 'loc_ret_a',
    session_id: shift1.id,
    cashier_name: 'Cashier 1',
    cart_items: [{ variant_id: 'var_ret_1', quantity: '2.0000' }],
    payment_method: 'Cash',
    amount_paid: '200.00',
    idempotency_key: `sale_${crypto.randomUUID()}`,
  });

  await posService.closeSession(shift1.id, 'org_ret_a', '300.00', 'Cashier 1');

  const shift2 = await posService.openSession('org_ret_a', 'loc_ret_a', 'POS-1', 'Cashier 2', '250.00');

  // Normalized lookup with '#' and lowercase should find order for org_ret_a, never org_ret_b
  const foundA = await orderRepo.findOrderByIdOrNumber(
    `#${checkoutRes.order.order_number.toLowerCase()}`,
    'org_ret_a'
  );
  assert.ok(foundA && foundA.order.id === checkoutRes.order.id);
  const foundB = await orderRepo.findOrderByIdOrNumber(checkoutRes.order.order_number, 'org_ret_b');
  assert.strictEqual(foundB, null);

  // Process partial cash return on shift2
  const returnRes = await posService.processReturn({
    organization_id: 'org_ret_a',
    order_id: checkoutRes.order.id,
    refund_method: 'Cash',
    performed_by: 'Cashier 2',
    reason: 'Defective / Damaged — Scratched finish',
    return_items: [{ variant_id: 'var_ret_1', quantity: '1.0000' }],
    idempotency_key: `ret_${crypto.randomUUID()}`,
    session_id: shift2.id,
  });

  assert.strictEqual(returnRes.returnRecord.refund_amount, '100.00');
  const updatedShift2 = await posRepo.findSessionById(shift2.id, 'org_ret_a');
  assert.strictEqual(updatedShift2?.expected_cash, '150.00');

  const orgAReturns = await posRepo.listReturnsByOrg('org_ret_a');
  assert.strictEqual(orgAReturns.length, 1);
  assert.strictEqual(orgAReturns[0].reason, 'Defective / Damaged — Scratched finish');
  assert.strictEqual(stripReturnFingerprintPrefix(orgAReturns[0].reason), 'Defective / Damaged — Scratched finish');

  const orgBReturns = await posRepo.listReturnsByOrg('org_ret_b');
  assert.strictEqual(orgBReturns.length, 0);

  const eligibleSalesA = await orderRepo.listReturnEligibleSales({ orgId: 'org_ret_a' });
  assert.strictEqual(eligibleSalesA.length, 1);
  assert.strictEqual(eligibleSalesA[0].refunded_amount, '100.00');

  const eligibleSalesB = await orderRepo.listReturnEligibleSales({ orgId: 'org_ret_b' });
  assert.strictEqual(eligibleSalesB.length, 0);
  console.log('  [PASS] Normalized receipt lookup, cross-shift cash drawer reconciliation & tenant isolation');

  // 3. UI Component Contract Checks
  const modalSource = fs.readFileSync('src/components/pos/ReturnRefundModal.tsx', 'utf8');
  assert.match(modalSource, /pos-return-qr-viewfinder/);
  assert.match(modalSource, /pos-return-qr-file-helper/);
  assert.match(modalSource, /Html5Qrcode/);
  assert.match(modalSource, /parseReturnReceiptCode/);
  assert.match(modalSource, /Return All Remaining/);
  assert.match(modalSource, /Recent Returns/);
  assert.match(modalSource, /h-\[100dvh\]/);
  assert.match(modalSource, /Credit Note/);
  console.log('  [PASS] ReturnRefundModal responsive & scanner contract checks passed');

  console.log('All POS Return & Refund Upgrade tests PASSED!');
}

runTests().catch((err) => {
  console.error('POS Return & Refund Upgrade tests FAILED:', err);
  process.exit(1);
});
