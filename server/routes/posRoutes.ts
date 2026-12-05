import { Router, Request, Response } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { requireAuth, requirePermission, requireTenantAccess } from '../middleware/auth';
import { PERMISSIONS } from '../auth/roles';
import { PosService } from '../services/posService';
import { PosRepository, stripReturnFingerprintPrefix } from '../repositories/posRepository';
import { OrderRepository } from '../repositories/orderRepository';
import { DatabaseClient, getDatabaseClient } from '../db/client';
import { formatScaledToQtyString, parseExactMoney, parseExactQuantity, parseQtyToScaled } from '../inventory/inventoryPolicies';
import { SubscriptionService } from '../services/subscriptionService';
import { seedSampleCatalogForOrg } from '../services/sampleCatalogSeeder';

// ============================================================================
// STRICT INPUT VALIDATION UTILITIES (Rejects non-strings and whitespace)
// ============================================================================

export function validateHTTPMoney(value: unknown, fieldName: string, options?: { allowNegative?: boolean }): string {
  if (value === null || value === undefined) {
    throw new Error(`VALIDATION_ERROR: '${fieldName}' is required and cannot be null or undefined.`);
  }
  if (typeof value !== 'string') {
    throw new Error(`VALIDATION_ERROR: '${fieldName}' must be supplied as a decimal string.`);
  }
  if (!value) {
    throw new Error(`VALIDATION_ERROR: '${fieldName}' cannot be empty.`);
  }
  const regex = options?.allowNegative ? /^-?\d+(?:\.\d+)?$/ : /^\d+(?:\.\d+)?$/;
  if (!regex.test(value)) {
    throw new Error(`VALIDATION_ERROR: '${fieldName}' has invalid decimal format (no whitespace or floats allowed).`);
  }
  const parts = value.split('.');
  if (parts[1] && parts[1].length > 2) {
    throw new Error(`VALIDATION_ERROR: '${fieldName}' precision exceeds maximum supported 2 decimal places.`);
  }
  return value;
}

export function validateHTTPQuantity(value: unknown, fieldName: string): string {
  if (value === null || value === undefined) {
    throw new Error(`VALIDATION_ERROR: '${fieldName}' is required and cannot be null or undefined.`);
  }
  if (typeof value !== 'string') {
    throw new Error(`VALIDATION_ERROR: '${fieldName}' must be supplied as a decimal string.`);
  }
  if (!value) {
    throw new Error(`VALIDATION_ERROR: '${fieldName}' cannot be empty.`);
  }
  if (!/^\d+(?:\.\d+)?$/.test(value)) {
    throw new Error(`VALIDATION_ERROR: '${fieldName}' has invalid decimal format.`);
  }
  const parts = value.split('.');
  if (parts[1] && parts[1].length > 4) {
    throw new Error(`VALIDATION_ERROR: '${fieldName}' precision exceeds maximum supported 4 decimal places.`);
  }
  return value;
}

export function validateHTTPPositiveQuantity(value: unknown, fieldName: string): string {
  const str = validateHTTPQuantity(value, fieldName);
  const scaled = parseQtyToScaled(str);
  if (scaled <= 0n) {
    throw new Error(`VALIDATION_ERROR: '${fieldName}' must be greater than zero.`);
  }
  return str;
}

export function validateHTTPDiscountPercentage(value: unknown, fieldName: string): string {
  if (value === undefined || value === null) {
    return '0.00';
  }
  if (typeof value !== 'string') {
    throw new Error(`VALIDATION_ERROR: '${fieldName}' must be supplied as a decimal string.`);
  }
  if (!value) {
    throw new Error(`VALIDATION_ERROR: '${fieldName}' cannot be empty.`);
  }
  if (!/^\d+(?:\.\d+)?$/.test(value)) {
    throw new Error(`VALIDATION_ERROR: '${fieldName}' has invalid decimal format.`);
  }
  const parts = value.split('.');
  if (parts[1] && parts[1].length > 2) {
    throw new Error(`VALIDATION_ERROR: '${fieldName}' precision exceeds maximum supported 2 decimal places.`);
  }
  
  const whole = BigInt(parts[0]);
  let fracStr = parts[1] || '';
  while (fracStr.length < 2) {
    fracStr += '0';
  }
  const frac = BigInt(fracStr);
  const scaled = whole * 100n + frac;
  if (scaled < 0n || scaled > 10000n) {
    throw new Error(`VALIDATION_ERROR: '${fieldName}' must be between 0.00 and 100.00 inclusive.`);
  }
  return value;
}

export function sanitizePosErrorMessage(rawMessage: string): string {
  if (!rawMessage) return 'Unknown POS error';

  return rawMessage
    .replace(/\b(?:password|secret|key|token|bearer|credential|authorization|auth_token)\s*[:=]\s*["']?[^&;\s,}'"]+["']?/gi, '***')
    .replace(/\b[a-zA-Z0-9_+.-]+:\/\/[^\s"',;]+/gi, '[REDACTED_CONN_URI]')
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\b(?:SELECT|INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE)\b[\s\S]*?(?=(?:violates|error|at\s+|\n|$))/gi, '[REDACTED_SQL] ')
    .replace(/\b(?:WHERE|FROM|JOIN|LEFT JOIN|RIGHT JOIN|INNER JOIN|CROSS JOIN|ORDER BY|GROUP BY|HAVING|LIMIT|OFFSET|UNION)\b[\s\S]*?(?=(?:violates|error|at\s+|\n|$))/gi, '[REDACTED_SQL] ')
    .replace(/(?:duplicate key value violates unique constraint|violates foreign key constraint|violates not-null constraint|violates check constraint)[^\n;]*/gi, '[REDACTED_DB_CONSTRAINT]')
    .replace(/(?:value too long for type character varying|syntax error at or near)[^\n;]*/gi, '[REDACTED_DB_SYNTAX]')
    .replace(/\b(?:relation|table|column)\s+["']?[a-zA-Z0-9_]+["']?/gi, '[REDACTED_DB_SCHEMA]')
    .replace(/\b(?:pos_sessions|pos_cash_movements|pos_returns|pos_return_items|inventory_balances|inventory_movements|orders|order_items|payments|customers|audit_events|schema_migrations)\b/g, '[REDACTED_TABLE]')
    .replace(/(?:\/[a-zA-Z0-9_\-\.]+){2,}/g, '[REDACTED_PATH]')
    .replace(/[a-zA-Z]:\\[a-zA-Z0-9_\-\.\\]+/g, '[REDACTED_PATH]')
    .replace(/\s+at\s+[^\n]+/g, '')
    .trim();
}

export function handlePosRouteError(res: Response, err: any): Response {
  const msg: string = err?.message || 'Unknown POS error';
  const safeMessage = sanitizePosErrorMessage(msg);

  if (msg.includes('VALIDATION_ERROR') || msg.includes('IDEMPOTENCY_CONFLICT')) {
    const isConflict = msg.includes('IDEMPOTENCY_CONFLICT');
    return res.status(isConflict ? 409 : 400).json({
      success: false,
      error: {
        code: isConflict ? 'IDEMPOTENCY_CONFLICT' : 'VALIDATION_ERROR',
        message: safeMessage,
      },
    });
  }

  if (
    msg.includes('TENANT_ACCESS_DENIED') ||
    msg.includes('LOCATION_ACCESS_DENIED') ||
    msg.includes('LOCATION_MISMATCH')
  ) {
    return res.status(403).json({
      success: false,
      error: {
        code: 'FORBIDDEN',
        message: 'Access to the specified POS resource is denied.',
      },
    });
  }

  if (msg.includes('SUBSCRIPTION_LIMIT_REACHED')) {
    return res.status(403).json({
      success: false,
      error: {
        code: 'SUBSCRIPTION_LIMIT_REACHED',
        message: safeMessage,
      },
    });
  }

  if (msg.includes('FEATURE_NOT_AVAILABLE') || msg.includes('FEATURE_NOT_INCLUDED')) {
    return res.status(403).json({
      success: false,
      error: {
        code: 'FEATURE_NOT_AVAILABLE',
        message: safeMessage,
      },
    });
  }

  if (msg.includes('SESSION_NOT_FOUND')) {
    return res.status(404).json({
      success: false,
      error: {
        code: 'SESSION_NOT_FOUND',
        message: safeMessage,
      },
    });
  }

  if (msg.includes('SESSION_CLOSED')) {
    return res.status(400).json({
      success: false,
      error: {
        code: 'SESSION_CLOSED',
        message: safeMessage,
      },
    });
  }

  if (msg.includes('PRODUCT_NOT_FOUND')) {
    return res.status(404).json({
      success: false,
      error: {
        code: 'PRODUCT_NOT_FOUND',
        message: safeMessage,
      },
    });
  }

  if (msg.includes('INSUFFICIENT_STOCK')) {
    return res.status(422).json({
      success: false,
      error: {
        code: 'INSUFFICIENT_STOCK',
        message: safeMessage,
      },
    });
  }

  if (msg.includes('PAYMENT_INVALID')) {
    return res.status(400).json({
      success: false,
      error: {
        code: 'PAYMENT_INVALID',
        message: safeMessage,
      },
    });
  }

  if (msg.includes('RETURN_INVALID')) {
    return res.status(400).json({
      success: false,
      error: {
        code: 'RETURN_INVALID',
        message: safeMessage,
      },
    });
  }

  if (msg.includes('SALE_NOT_FOUND')) {
    return res.status(404).json({
      success: false,
      error: {
        code: 'SALE_NOT_FOUND',
        message: safeMessage,
      },
    });
  }

  if (msg.includes('DUPLICATE_SESSION')) {
    return res.status(400).json({
      success: false,
      error: {
        code: 'DUPLICATE_SESSION',
        message: safeMessage,
      },
    });
  }

  return res.status(500).json({
    success: false,
    error: {
      code: 'SERVER_ERROR',
      message: safeMessage,
    },
  });
}

export function createPosRouter(db: DatabaseClient, posService: PosService, subscriptionService?: SubscriptionService): Router {
  const router = Router();
  const posRepo = new PosRepository(db);
  const orderRepo = new OrderRepository(db);

  /**
   * GET /api/pos/products
   * List active POS catalog products, variants, and per-location stock balances from PostgreSQL
   */
  router.get(
    '/products',
    requireAuth(),
    requirePermission(PERMISSIONS.POS_VIEW),
    requireTenantAccess(),
    async (req: Request, res: Response) => {
      try {
        const orgId = req.auth!.organizationId;
        const productsRes = await db.query<any>(
          `SELECT p.id, p.organization_id, p.name, p.slug, p.description, p.short_description,
                  p.unit_code, p.product_type, p.status, p.channels_pos, p.channels_ecommerce,
                  p.channels_wholesale, p.tax_rate::text, p.rating::text, p.review_count,
                  p.tags, p.images, p.created_at, p.updated_at,
                  COALESCE(c.name, 'General') AS category_name,
                  COALESCE(b.name, 'Generic') AS brand_name
             FROM products p
             LEFT JOIN categories c ON c.id = p.category_id AND c.organization_id = p.organization_id
             LEFT JOIN brands b ON b.id = p.brand_id AND b.organization_id = p.organization_id
            WHERE p.organization_id = $1
              AND p.status = 'active'
              AND p.channels_pos = TRUE
            ORDER BY p.created_at DESC`,
          [orgId]
        );

        if (productsRes.rows.length === 0) {
          return res.json({ success: true, products: [] });
        }

        const productIds = productsRes.rows.map((row) => row.id);
        const variantsRes = await db.query<any>(
          `SELECT pv.id, pv.product_id, pv.sku, pv.barcode, pv.name, pv.attributes,
                  pv.cost_price::text, pv.retail_price::text, pv.wholesale_price::text,
                  pv.member_price::text, pv.min_selling_price::text,
                  pv.low_stock_threshold::text, pv.image_url
             FROM product_variants pv
            WHERE pv.organization_id = $1
              AND pv.product_id = ANY($2::varchar[])
            ORDER BY pv.name ASC`,
          [orgId, productIds]
        );

        const variantIds = variantsRes.rows.map((v) => v.id);
        const balancesByVariant = new Map<string, Record<string, number>>();
        if (variantIds.length > 0) {
          const balancesRes = await db.query<any>(
            `SELECT variant_id, location_id,
                    available::text AS available_quantity,
                    on_hand::text AS on_hand_quantity
               FROM inventory_balances
              WHERE organization_id = $1
                AND variant_id = ANY($2::varchar[])`,
            [orgId, variantIds]
          );
          for (const bal of balancesRes.rows) {
            const stockMap = balancesByVariant.get(bal.variant_id) || {};
            const qty = Number(bal.available_quantity ?? bal.on_hand_quantity ?? 0);
            stockMap[bal.location_id] = Number.isFinite(qty) ? qty : 0;
            balancesByVariant.set(bal.variant_id, stockMap);
          }
        }

        const variantsByProduct = new Map<string, any[]>();
        for (const v of variantsRes.rows) {
          const list = variantsByProduct.get(v.product_id) || [];
          list.push({
            id: v.id,
            sku: v.sku,
            barcode: v.barcode,
            name: v.name,
            attributes: v.attributes || {},
            costPrice: Number(v.cost_price || 0),
            retailPrice: Number(v.retail_price || 0),
            wholesalePrice: Number(v.wholesale_price || v.retail_price || 0),
            memberPrice: Number(v.member_price || v.retail_price || 0),
            minSellingPrice: Number(v.min_selling_price || v.retail_price || 0),
            lowStockThreshold: Number(v.low_stock_threshold || 10),
            image: v.image_url || undefined,
            stockByLocation: balancesByVariant.get(v.id) || {},
          });
          variantsByProduct.set(v.product_id, list);
        }

        const products = productsRes.rows.map((p) => ({
          id: p.id,
          organizationId: p.organization_id,
          name: p.name,
          slug: p.slug,
          brand: p.brand_name,
          category: p.category_name,
          subcategory: 'General',
          description: p.description || '',
          shortDescription: p.short_description || p.name,
          unit: p.unit_code || 'pcs',
          productType: p.product_type || 'standard',
          status: p.status || 'active',
          channels: {
            pos: Boolean(p.channels_pos),
            ecommerce: Boolean(p.channels_ecommerce),
            wholesale: Boolean(p.channels_wholesale),
          },
          taxRate: Number(p.tax_rate || 0),
          rating: Number(p.rating || 5),
          reviewCount: Number(p.review_count || 0),
          tags: Array.isArray(p.tags) ? p.tags : [],
          images: Array.isArray(p.images) ? p.images : [],
          variants: variantsByProduct.get(p.id) || [],
          createdAt: p.created_at,
          updatedAt: p.updated_at,
        }));

        res.json({ success: true, products });
      } catch (err) {
        handlePosRouteError(res, err);
      }
    }
  );

  /**
   * POST /api/pos/sample-catalog
   * Idempotently seed starter sample catalog products, categories, brands, variants,
   * and opening inventory balances into PostgreSQL for the caller's tenant if empty.
   */
  router.post(
    '/sample-catalog',
    requireAuth(),
    requirePermission(PERMISSIONS.POS_VIEW),
    requireTenantAccess(),
    async (req: Request, res: Response) => {
      try {
        const orgId = req.auth!.organizationId;
        const actor = req.auth!.email || req.auth!.userId || 'system';
        const requestedLocationId =
          typeof req.body?.locationId === 'string' && req.body.locationId.trim()
            ? req.body.locationId.trim()
            : undefined;

        const result = await seedSampleCatalogForOrg(db, orgId, actor, requestedLocationId);
        if (!result.seeded) {
          return res.json({
            success: true,
            seeded: false,
            message: 'Tenant catalog already initialized.',
          });
        }

        res.status(200).json({
          success: true,
          seeded: true,
          count: result.count,
        });
      } catch (err) {
        handlePosRouteError(res, err);
      }
    }
  );

  /**
   * GET /api/pos/products/search
   * Search catalog products/variants for POS cashier flow
   */
  router.get(
    '/products/search',
    requireAuth(),
    requirePermission(PERMISSIONS.POS_VIEW),
    requireTenantAccess(),
    async (req: Request, res: Response) => {
      try {
        const orgId = req.auth!.organizationId;
        const query = (req.query.q || '').toString().trim();

        if (!query) {
          return res.json({ success: true, products: [] });
        }

        // Perform efficient tenant-scoped lookup joining product_variants and products
        const results = await db.query<any>(
          `SELECT pv.id as variant_id, pv.sku, pv.barcode, pv.name as variant_name, pv.cost_price::text, pv.retail_price::text,
                  p.id as product_id, p.name as product_name, p.tax_rate::text, p.status
           FROM product_variants pv
           JOIN products p ON pv.product_id = p.id
           WHERE p.organization_id = $1 
             AND p.status = 'active'
             AND (pv.sku ILIKE $2 OR pv.barcode = $3 OR p.name ILIKE $2 OR pv.name ILIKE $2)
           LIMIT 20`,
          [orgId, `%${query}%`, query]
        );

        res.json({
          success: true,
          products: results.rows.map((row) => ({
            ...row,
            cost_price: parseExactMoney(row.cost_price),
            retail_price: parseExactMoney(row.retail_price),
            tax_rate: parseExactQuantity(row.tax_rate, 'tax_rate', { maxDecimals: 4 }),
          })),
        });
      } catch (err) {
        handlePosRouteError(res, err);
      }
    }
  );

  /**
   * GET /api/pos/sessions
   * List POS sessions
   */
  router.get(
    '/sessions',
    requireAuth(),
    requirePermission(PERMISSIONS.POS_VIEW),
    requireTenantAccess(),
    async (req: Request, res: Response) => {
      try {
        const orgId = req.auth!.organizationId;
        const locationId = req.query.locationId?.toString();
        const limit = req.query.limit ? parseInt(req.query.limit.toString(), 10) : 50;
        const offset = req.query.offset ? parseInt(req.query.offset.toString(), 10) : 0;

        const sessions = await posRepo.listSessions({ orgId, locationId, limit, offset });
        const sessionIds = sessions.map((s) => s.id);
        const [movementsMap, reconciliationMap] = await Promise.all([
          posRepo.listCashMovementsForSessions(sessionIds, orgId),
          posRepo.getSessionReconciliationMap(sessionIds, orgId),
        ]);
        const sessionsWithSummary = await Promise.all(
          sessions.map(async (session) => ({
            ...session,
            summary: await posRepo.getSessionSummary(session.id, orgId),
            movements: movementsMap.get(session.id) || [],
            reconciliation: reconciliationMap.get(session.id) || undefined,
          }))
        );
        res.json({ success: true, sessions: sessionsWithSummary });
      } catch (err) {
        handlePosRouteError(res, err);
      }
    }
  );

  /**
   * POST /api/pos/sessions
   * Open POS cashier session
   */
  router.post(
    '/sessions',
    requireAuth(),
    requirePermission(PERMISSIONS.POS_SESSION_OPEN),
    requireTenantAccess(),
    async (req: Request, res: Response) => {
      try {
        const orgId = req.auth!.organizationId;
        const { locationId, terminalId, openingCash } = req.body;

        if (!locationId || !terminalId || openingCash === undefined) {
          return res.status(400).json({
            success: false,
            error: { code: 'VALIDATION_ERROR', message: 'locationId, terminalId, and openingCash are required.' },
          });
        }

        const validOpeningCash = validateHTTPMoney(openingCash, 'openingCash');
        const cashierName = req.auth!.email || 'Cashier';
        const session = await posService.openSession(orgId, locationId, terminalId, cashierName, validOpeningCash);

        res.json({ success: true, session });
      } catch (err) {
        handlePosRouteError(res, err);
      }
    }
  );

  /**
   * GET /api/pos/sessions/:id
   * Get session details with its cash movements
   */
  router.get(
    '/sessions/:id',
    requireAuth(),
    requirePermission(PERMISSIONS.POS_VIEW),
    requireTenantAccess(),
    async (req: Request, res: Response) => {
      try {
        const orgId = req.auth!.organizationId;
        const { id } = req.params;

        const session = await posRepo.findSessionById(id, orgId);
        if (!session) {
          throw new Error(`SESSION_NOT_FOUND: POS Session '${id}' not found.`);
        }

        const [summary, movements, reconMap] = await Promise.all([
          posRepo.getSessionSummary(id, orgId),
          posRepo.listCashMovements(id),
          posRepo.getSessionReconciliationMap([id], orgId),
        ]);

        res.json({
          success: true,
          session: {
            ...session,
            summary,
            movements,
            reconciliation: reconMap.get(id) || undefined,
          },
          movements,
        });
      } catch (err) {
        handlePosRouteError(res, err);
      }
    }
  );

  /**
   * POST /api/pos/sessions/:id/close
   * Close session
   */
  router.post(
    '/sessions/:id/close',
    requireAuth(),
    requirePermission(PERMISSIONS.POS_SESSION_CLOSE),
    requireTenantAccess(),
    async (req: Request, res: Response) => {
      try {
        const orgId = req.auth!.organizationId;
        const { id } = req.params;
        const { countedCash, secondCount, varianceReason, notes, denominations } = req.body;

        if (countedCash === undefined) {
          return res.status(400).json({
            success: false,
            error: { code: 'VALIDATION_ERROR', message: 'countedCash is required to close a session.' },
          });
        }

        const validCountedCash = validateHTTPMoney(countedCash, 'countedCash');
        const validSecondCount =
          secondCount !== undefined && secondCount !== null && secondCount !== ''
            ? validateHTTPMoney(String(secondCount), 'secondCount')
            : undefined;
        const closingActor = req.auth!.email || 'Store Manager';
        const closedSession = await posService.closeSession(id, orgId, validCountedCash, closingActor, {
          secondCount: validSecondCount,
          varianceReason: typeof varianceReason === 'string' ? varianceReason : undefined,
          notes: typeof notes === 'string' ? notes : undefined,
          denominations: denominations && typeof denominations === 'object' ? denominations : undefined,
        });

        const [summary, movements, reconMap] = await Promise.all([
          posRepo.getSessionSummary(id, orgId),
          posRepo.listCashMovements(id),
          posRepo.getSessionReconciliationMap([id], orgId),
        ]);

        res.json({
          success: true,
          session: {
            ...closedSession,
            summary,
            movements,
            reconciliation: reconMap.get(id) || undefined,
          },
        });
      } catch (err) {
        handlePosRouteError(res, err);
      }
    }
  );

  /**
   * POST /api/pos/sessions/:id/cash-movement
   * Record a Cash In / Cash Out drawer movement
   */
  router.post(
    '/sessions/:id/cash-movement',
    requireAuth(),
    requirePermission(PERMISSIONS.POS_SELL),
    requireTenantAccess(),
    async (req: Request, res: Response) => {
      try {
        const orgId = req.auth!.organizationId;
        const { id } = req.params;
        const { type, amount, reason } = req.body;
        const cleanReason = typeof reason === 'string' ? reason.trim() : '';

        if (!type || amount === undefined || !cleanReason) {
          return res.status(400).json({
            success: false,
            error: { code: 'VALIDATION_ERROR', message: 'type, amount, and non-empty reason are required.' },
          });
        }

        if (cleanReason.length > 240) {
          return res.status(400).json({
            success: false,
            error: { code: 'VALIDATION_ERROR', message: 'reason must be 240 characters or fewer.' },
          });
        }

        if (type !== 'Cash In' && type !== 'Cash Out') {
          return res.status(400).json({
            success: false,
            error: { code: 'VALIDATION_ERROR', message: "type must be 'Cash In' or 'Cash Out'." },
          });
        }

        const validAmount = validateHTTPMoney(amount, 'amount');
        const performedBy = req.auth!.email || 'Cashier';
        const movement = await posService.recordCashMovement(id, orgId, type, validAmount, cleanReason, performedBy);
        const [updatedSession, summary, movements] = await Promise.all([
          posRepo.findSessionById(id, orgId),
          posRepo.getSessionSummary(id, orgId),
          posRepo.listCashMovements(id),
        ]);

        res.json({
          success: true,
          movement,
          session: updatedSession ? { ...updatedSession, summary, movements } : undefined,
        });
      } catch (err) {
        handlePosRouteError(res, err);
      }
    }
  );

  /**
   * POST /api/pos/checkout
   * Checkout an active POS cart (creates sale + deductions)
   */
  router.post(
    '/checkout',
    requireAuth(),
    requirePermission(PERMISSIONS.POS_SELL),
    requireTenantAccess(),
    async (req: Request, res: Response) => {
      try {
        const orgId = req.auth!.organizationId;

        if (subscriptionService) {
          await subscriptionService.assertFeatureEnabled(orgId, 'pos');
          await subscriptionService.assertCanCreateOrder(orgId, db);
        }

        const { locationId, sessionId, customerId, cartItems, paymentMethod, amountPaid, notes } = req.body;

        if (!locationId || !sessionId || !cartItems || !Array.isArray(cartItems) || !paymentMethod || amountPaid === undefined) {
          return res.status(400).json({
            success: false,
            error: { code: 'VALIDATION_ERROR', message: 'locationId, sessionId, cartItems, paymentMethod, and amountPaid are required.' },
          });
        }

        const validAmountPaid = validateHTTPMoney(amountPaid, 'amountPaid');
        const validatedCartItems = cartItems.map((item: any, idx: number) => {
          if (!item || typeof item !== 'object') {
            throw new Error(`VALIDATION_ERROR: cartItems[${idx}] must be an object.`);
          }
          if (!item.variant_id || typeof item.variant_id !== 'string') {
            throw new Error(`VALIDATION_ERROR: cartItems[${idx}].variant_id must be a string.`);
          }
          const quantityStr = validateHTTPPositiveQuantity(item.quantity, `cartItems[${idx}].quantity`);
          const discountStr = validateHTTPDiscountPercentage(item.discount_percentage, `cartItems[${idx}].discount_percentage`);
          return {
            variant_id: item.variant_id,
            quantity: quantityStr,
            discount_percentage: discountStr,
          };
        });

        const cashierName = req.auth!.email || 'Cashier';
        const idempotencyKey = req.headers['idempotency-key']?.toString();

        const result = await posService.checkout({
          organization_id: orgId,
          location_id: locationId,
          session_id: sessionId,
          cashier_name: cashierName,
          customer_id: customerId,
          cart_items: validatedCartItems,
          payment_method: paymentMethod,
          amount_paid: validAmountPaid,
          notes,
          idempotency_key: idempotencyKey,
        });

        res.json({ success: true, ...result });
      } catch (err) {
        handlePosRouteError(res, err);
      }
    }
  );

  /**
   * GET /api/pos/sales
   * List recent POS and store orders eligible for receipt lookup and returns
   */
  router.get(
    '/sales',
    requireAuth(),
    requirePermission(PERMISSIONS.POS_VIEW),
    requireTenantAccess(),
    async (req: Request, res: Response) => {
      try {
        const orgId = req.auth!.organizationId;
        const q = typeof req.query.q === 'string' ? req.query.q : undefined;
        const limit = typeof req.query.limit === 'string' ? parseInt(req.query.limit, 10) : 20;

        const sales = await orderRepo.listReturnEligibleSales({
          orgId,
          query: q,
          limit: Number.isFinite(limit) ? limit : 20,
        });

        res.json({ success: true, sales });
      } catch (err) {
        handlePosRouteError(res, err);
      }
    }
  );

  /**
   * GET /api/pos/sales/:id
   * Get transaction sale/order by ID or order number, enriched with prior return quantities & eligibility
   */
  router.get(
    '/sales/:id',
    requireAuth(),
    requirePermission(PERMISSIONS.POS_VIEW),
    requireTenantAccess(),
    async (req: Request, res: Response) => {
      try {
        const orgId = req.auth!.organizationId;
        const { id } = req.params;

        const sale = await orderRepo.findOrderByIdOrNumber(id, orgId);
        if (!sale) {
          throw new Error(`SALE_NOT_FOUND: POS Sale with ID '${id}' was not found.`);
        }

        const payment = (await orderRepo.findPaymentByOrderId(sale.order.id, orgId)) || undefined;

        let customerName: string | null = null;
        if (sale.order.customer_id) {
          const custRes = await db.query<any>(
            `SELECT name FROM customers WHERE id = $1 AND organization_id = $2 LIMIT 1`,
            [sale.order.customer_id, orgId]
          );
          customerName = custRes.rows[0]?.name || null;
        }

        const locRes = await db.query<any>(
          `SELECT name FROM locations WHERE id = $1 AND organization_id = $2 LIMIT 1`,
          [sale.order.location_id, orgId]
        );
        const locationName: string | null = locRes.rows[0]?.name || null;

        const prevReturns = await posRepo.listReturnsByOrderId(sale.order.id);
        const returnedByVariantScaled: Record<string, bigint> = {};
        let totalRefundedCents = 0n;

        const enrichedReturns = await Promise.all(
          prevReturns.map(async (ret) => {
            const retItems = await posRepo.getReturnItems(ret.id);
            const refundParts = ret.refund_amount.split('.');
            totalRefundedCents +=
              BigInt(refundParts[0] || '0') * 100n + BigInt((refundParts[1] || '00').padEnd(2, '0').slice(0, 2));
            for (const ri of retItems) {
              returnedByVariantScaled[ri.variant_id] =
                (returnedByVariantScaled[ri.variant_id] || 0n) + parseQtyToScaled(ri.quantity);
            }
            return {
              ...ret,
              reason: stripReturnFingerprintPrefix(ret.reason),
              items: retItems,
            };
          })
        );

        const returnedQuantities: Record<string, string> = {};
        for (const [variantId, scaledQty] of Object.entries(returnedByVariantScaled)) {
          returnedQuantities[variantId] = formatScaledToQtyString(scaledQty);
        }

        // Aggregate per-variant purchased qty to expose accurate remaining returnable qty
        const purchasedByVariantScaled: Record<string, bigint> = {};
        for (const item of sale.items) {
          purchasedByVariantScaled[item.variant_id] =
            (purchasedByVariantScaled[item.variant_id] || 0n) + parseQtyToScaled(item.quantity);
        }

        const enrichedItems = sale.items.map((item) => {
          const purchasedScaled = purchasedByVariantScaled[item.variant_id] || 0n;
          const returnedScaled = returnedByVariantScaled[item.variant_id] || 0n;
          const remainingScaled = purchasedScaled > returnedScaled ? purchasedScaled - returnedScaled : 0n;
          return {
            ...item,
            returned_quantity: formatScaledToQtyString(returnedScaled),
            remaining_quantity: formatScaledToQtyString(remainingScaled),
          };
        });

        const totalParts = sale.order.total_amount.split('.');
        const orderTotalCents =
          BigInt(totalParts[0] || '0') * 100n + BigInt((totalParts[1] || '00').padEnd(2, '0').slice(0, 2));
        const remainingCents = orderTotalCents > totalRefundedCents ? orderTotalCents - totalRefundedCents : 0n;
        const totalRefunded = `${totalRefundedCents / 100n}.${(totalRefundedCents % 100n).toString().padStart(2, '0')}`;
        const remainingRefundable = `${remainingCents / 100n}.${(remainingCents % 100n).toString().padStart(2, '0')}`;

        res.json({
          success: true,
          order: {
            ...sale.order,
            customer_name: customerName,
            location_name: locationName,
          },
          items: enrichedItems,
          payment,
          returns: enrichedReturns,
          returnedQuantities,
          totalRefunded,
          remainingRefundable,
        });
      } catch (err) {
        handlePosRouteError(res, err);
      }
    }
  );

  /**
   * GET /api/pos/returns
   * List recent POS return/refund transactions for the organization
   */
  router.get(
    '/returns',
    requireAuth(),
    requirePermission(PERMISSIONS.POS_VIEW),
    requireTenantAccess(),
    async (req: Request, res: Response) => {
      try {
        const orgId = req.auth!.organizationId;
        const q = typeof req.query.q === 'string' ? req.query.q : undefined;
        const limit = typeof req.query.limit === 'string' ? parseInt(req.query.limit, 10) : 25;

        const returns = await posRepo.listReturnsByOrg(orgId, {
          query: q,
          limit: Number.isFinite(limit) ? limit : 25,
        });

        res.json({ success: true, returns });
      } catch (err) {
        handlePosRouteError(res, err);
      }
    }
  );

  /**
   * POST /api/pos/returns
   * Process product return and trigger inventory return movement
   */
  router.post(
    '/returns',
    requireAuth(),
    requirePermission(PERMISSIONS.POS_RETURN),
    requireTenantAccess(),
    async (req: Request, res: Response) => {
      try {
        const orgId = req.auth!.organizationId;
        const { orderId, refundMethod, reason, returnItems, sessionId } = req.body;

        if (!orderId || !refundMethod || !reason || !returnItems || !Array.isArray(returnItems)) {
          return res.status(400).json({
            success: false,
            error: { code: 'VALIDATION_ERROR', message: 'orderId, refundMethod, reason, and returnItems are required.' },
          });
        }

        if (typeof reason !== 'string' || !reason.trim()) {
          return res.status(400).json({
            success: false,
            error: { code: 'VALIDATION_ERROR', message: 'reason must be a non-empty string.' },
          });
        }
        const cleanReason = reason.trim().slice(0, 500);

        const validatedReturnItems = returnItems.map((item: any, idx: number) => {
          if (!item || typeof item !== 'object') {
            throw new Error(`VALIDATION_ERROR: returnItems[${idx}] must be an object.`);
          }
          if (!item.variant_id || typeof item.variant_id !== 'string') {
            throw new Error(`VALIDATION_ERROR: returnItems[${idx}].variant_id must be a string.`);
          }
          const quantityStr = validateHTTPPositiveQuantity(item.quantity, `returnItems[${idx}].quantity`);
          return {
            variant_id: item.variant_id,
            quantity: quantityStr,
          };
        });

        const performedBy = req.auth!.email || 'Store Manager';
        const idempotencyKey = req.headers['idempotency-key']?.toString();

        const result = await posService.processReturn({
          organization_id: orgId,
          order_id: orderId,
          refund_method: refundMethod,
          performed_by: performedBy,
          reason: cleanReason,
          return_items: validatedReturnItems,
          idempotency_key: idempotencyKey,
          session_id: typeof sessionId === 'string' && sessionId.trim() ? sessionId.trim() : undefined,
        });

        res.json({
          success: true,
          ...result,
          returnRecord: {
            ...result.returnRecord,
            reason: stripReturnFingerprintPrefix(result.returnRecord.reason),
          },
        });
      } catch (err) {
        handlePosRouteError(res, err);
      }
    }
  );

  /**
   * GET /api/pos/receipts/:id
   * Fetch receipt details formatted for thermal printers / receipts
   */
  router.get(
    '/receipts/:id',
    requireAuth(),
    requirePermission(PERMISSIONS.POS_VIEW),
    requireTenantAccess(),
    async (req: Request, res: Response) => {
      try {
        const orgId = req.auth!.organizationId;
        const { id } = req.params;

        const sale = await orderRepo.findOrderById(id, orgId);
        if (!sale) {
          throw new Error(`SALE_NOT_FOUND: Receipt transaction '${id}' was not found.`);
        }

        const payment = await orderRepo.findPaymentByOrderId(id, orgId);

        const orgRes = await db.query<any>(
          `SELECT * FROM organizations WHERE id = $1`,
          [orgId]
        );

        const locRes = await db.query<any>(
          `SELECT * FROM locations WHERE id = $1 AND organization_id = $2`,
          [sale.order.location_id, orgId]
        );

        res.json({
          success: true,
          receipt: {
            receipt_number: sale.order.order_number,
            transaction_date: sale.order.created_at,
            organization_name: orgRes.rows[0]?.name || 'AbaCha Org',
            location_name: locRes.rows[0]?.name || 'AbaCha Location',
            cashier_name: sale.order.cashier_name,
            line_items: sale.items,
            subtotal: sale.order.subtotal,
            discount: sale.order.discount_amount,
            tax: sale.order.tax_amount,
            total: sale.order.total_amount,
            payment_method: payment?.payment_method || 'N/A',
            amount_received: payment?.transaction_payload?.amount_paid || sale.order.total_amount,
            change_due: payment?.transaction_payload?.change_due || '0.00',
            status: sale.order.status,
          },
        });
      } catch (err) {
        handlePosRouteError(res, err);
      }
    }
  );

  return router;
}
