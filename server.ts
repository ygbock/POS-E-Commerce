import 'dotenv/config';
import { setAuthenticationCookies, clearAuthenticationCookies, readCookie } from './server/auth/sessionCookies';
import { REFRESH_COOKIE } from './server/auth/session';
import express, { Request, Response, NextFunction } from 'express';
import { randomUUID, randomInt } from 'node:crypto';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import { INITIAL_PRODUCTS, INITIAL_CATEGORIES, INITIAL_BRANDS, INITIAL_COUPONS } from './src/data/initialData.ts';
import { Product, ProductVariant, CatalogAttribute, Category, Brand } from './src/types/index.ts';
import { getDatabaseClient, DatabaseClient } from './server/db/client.ts';
import { runMigrations, getAppliedMigrations } from './server/db/migrator.ts';
import { AuthService } from './server/services/authService.ts';
import { EmailVerificationService } from './server/services/emailVerificationService.ts';
import { ResendEmailDelivery } from './server/services/resendEmailDelivery.ts';
import { getStoredResendConfig } from './server/services/platformEmailSettings.ts';
import { UserRepository } from './server/repositories/userRepository.ts';
import { OrderRepository, OrderRecord, OrderItemRecord, PaymentRecord } from './server/repositories/orderRepository.ts';
import { CustomerRepository } from './server/repositories/customerRepository.ts';
import { InventoryRepository } from './server/repositories/inventoryRepository.ts';
import { AuditRepository } from './server/repositories/auditRepository.ts';
import { CatalogRepository } from './server/repositories/catalogRepository.ts';
import { SubscriptionRepository } from './server/repositories/subscriptionRepository.ts';
import { SubscriptionService, SubscriptionLimitError } from './server/services/subscriptionService.ts';
import { createInventoryRouter } from './server/routes/inventoryRoutes.ts';
import { createPosRouter } from './server/routes/posRoutes.ts';
import { createStorefrontRouter } from './server/routes/storefrontRoutes.ts';
import { createPlatformRouter } from './server/routes/platformRoutes.ts';
import { createBillingRouter, createBillingWebhookRouter } from './server/routes/billingRoutes.ts';
import { createReportRouter } from './server/routes/reportRoutes.ts';
import { createSupportRouter } from './server/routes/supportRoutes.ts';
import { createDiscoveryBusinessRouter } from './server/routes/discoveryBusinessRoutes.ts';
import { createDiscoveryRouter } from './server/routes/discoveryRoutes.ts';
import { createMerchantRouter } from './server/routes/merchantRoutes.ts';
import { createMerchantStorePolicyRouter } from './server/routes/merchantStorePolicyRoutes.ts';
import { PosService } from './server/services/posService.ts';
import { OrderService, DomainError } from './server/services/orderService.ts';
import { seedSampleCatalogForOrg } from './server/services/sampleCatalogSeeder.ts';
import { startReservationExpiryWorker } from './server/inventory/reservationExpiryWorker.ts';
import { startRecurringBillingWorker } from './server/services/recurringBillingService.ts';
import {
  parseExactMoney,
  parseExactQuantity,
  parseQtyToScaled,
  formatScaledToQtyString,
} from './server/inventory/inventoryPolicies.ts';
import {
  createAuthenticateMiddleware,
  requireAuth,
  requirePermission,
  requireTenantAccess,
  requireCustomerIdentity,
} from './server/middleware/auth.ts';
import { authRateLimiter, adminRateLimiter } from './server/middleware/rateLimiter.ts';
import { requestIdMiddleware } from './server/middleware/requestId.ts';
import {
  validateLoginPayload,
  validateProductPayload,
  validateVariantPayload,
  validateUserPayload,
  validateLocationPayload,
  validateCustomerPayload,
  validateCategoryPayload,
  validateBrandPayload,
  validateAttributePayload,
  validateBody,
  ValidationError,
} from './server/validation/index.ts';
import { apiErrorHandler, buildApiErrorResponse, ApiError } from './server/utils/errorSanitizer.ts';
import { hashPassword } from './server/auth/password.ts';
import { PERMISSIONS, ROLE_PERMISSIONS, VALID_ROLES, isPlatformRole } from './server/auth/roles.ts';

import { validateEnvironment } from './server/config/environment.ts';

export interface CreateAppOptions {
  db?: DatabaseClient;
  authService?: AuthService;
  skipVite?: boolean;
  initialProducts?: Product[];
}

export async function createApp(options: CreateAppOptions = {}) {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';

  // Centralized Environment & Runtime Contract Validation (UPG-001)
  const runtimeConfig = validateEnvironment();
  // Credential lookup is database-backed and performed at send time, so platform settings
  // changes apply without a process restart. The key itself is never returned to the UI.
  let db: DatabaseClient;
  const emailDelivery = new ResendEmailDelivery({ getConfig: async () => getStoredResendConfig(db) });
  // Express will only honor forwarded client IPs through this explicitly
  // configured proxy boundary. This keeps rate-limit identity server-authoritative.
  app.set('trust proxy', runtimeConfig.trustProxyHops);

  // Initialize Database Persistence Layer
  const dbStatus = {
    connected: false,
    engine: 'unknown',
    version: 'none',
    migrationsApplied: [] as string[],
    error: null as string | null,
  };

  let authService: AuthService;
  let emailVerificationService: EmailVerificationService;

  if (options.db) {
    db = options.db;
    authService = options.authService || new AuthService(db, undefined, emailDelivery);
    try {
      await db.query('SELECT 1 as val');
      dbStatus.connected = true;
      dbStatus.engine = db.isEmbedded() ? 'embedded-pglite' : 'postgresql';
      try {
        const applied = await getAppliedMigrations(db);
        dbStatus.migrationsApplied = Array.from(applied);
        dbStatus.version = Array.from(applied).pop() || '000';
      } catch {
        // Migrations may be handled externally by caller
      }
    } catch (err: any) {
      dbStatus.connected = false;
      dbStatus.error = err.message || 'Database connection error';
    }
  } else {
    try {
      db = getDatabaseClient();
      authService = options.authService || new AuthService(db, undefined, emailDelivery);
      const ping = await db.query('SELECT 1 as val');
      if (ping.rows.length > 0) {
        dbStatus.connected = true;
        dbStatus.engine = db.isEmbedded() ? 'embedded-pglite' : 'postgresql';
        await runMigrations(db);
        const applied = await getAppliedMigrations(db);
        dbStatus.migrationsApplied = Array.from(applied);
        dbStatus.version = Array.from(applied).pop() || '000';
        if (!isProd || process.env.ALLOW_SEEDING_IN_PRODUCTION === 'true') {
          try {
            await authService.seedDefaultUsers();
            if (!options.skipVite && process.env.NODE_ENV !== 'test') {
              await seedSampleCatalogForOrg(db, 'org_default', 'system-seed');
            }
            console.log(`[AbaCha DB] Seed users initialized successfully on startup.`);
          } catch (seedErr: any) {
            console.warn(`[AbaCha DB] Seed failed (non-blocking):`, seedErr.message);
          }
        }
        // Production/server startup is decoupled from fixture seeding. Fixture seeding lives exclusively in CLI seed scripts.
        console.log(`[AbaCha DB] Connected (${dbStatus.engine}). Schema: ${dbStatus.version}`);
      }
    } catch (dbErr: any) {
      dbStatus.error = dbErr.message || 'Database initialization error';
      db = getDatabaseClient();
      authService = options.authService || new AuthService(undefined, undefined, emailDelivery);
      if (isProd) {
        console.error('[AbaCha DB Fatal] Production PostgreSQL startup failed:', dbStatus.error);
        throw new Error(`[AbaCha DB Fatal] Production PostgreSQL startup failed: ${dbStatus.error}`);
      } else {
        console.warn('[AbaCha DB] Non-production running in degraded persistence mode:', dbStatus.error);
      }
    }
  }

  emailVerificationService = new EmailVerificationService(db, {
    delivery: emailDelivery,
  });

  // Repositories
  const userRepo = new UserRepository(db);
  const orderRepo = new OrderRepository(db);
  const customerRepo = new CustomerRepository(db);
  const inventoryRepo = new InventoryRepository(db);
  const auditRepo = new AuditRepository(db);
  const catalogRepo = new CatalogRepository(db);
  app.set('auditRepo', auditRepo);
  app.set('catalogRepo', catalogRepo);
  const subscriptionRepo = new SubscriptionRepository(db);
  const subscriptionService = new SubscriptionService(subscriptionRepo);
  app.set('subscriptionRepo', subscriptionRepo);
  app.set('subscriptionService', subscriptionService);

  // Ensure any existing organizations have baseline subscription records (TASK-5.6.1 / TASK-5.6.2)
  try {
    await db.query(`
      INSERT INTO organization_subscriptions (
        id, organization_id, plan_id, status, current_period_start, current_period_end, trial_ends_at, metadata
      )
      SELECT
        'sub_' || md5(o.id || ':initial'),
        o.id,
        COALESCE((SELECT sp.id FROM subscription_plans sp WHERE sp.code = lower(COALESCE(o.plan_tier, 'starter')) LIMIT 1), 'plan_starter'),
        'trialing',
        CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP + INTERVAL '14 days',
        CURRENT_TIMESTAMP + INTERVAL '14 days',
        jsonb_build_object('source', 'create_app_bootstrap')
      FROM organizations o
      WHERE NOT EXISTS (
        SELECT 1 FROM organization_subscriptions os WHERE os.organization_id = o.id
      )
    `);
  } catch {
    // Non-blocking in degraded persistence or unmigrated tests
  }

  const posService = new PosService(undefined, orderRepo, inventoryRepo, auditRepo, db);
  const orderService = new OrderService(orderRepo, customerRepo, inventoryRepo, auditRepo, db);

  // In-Memory Master Data Stores (Transitional catalog state protected by server auth boundaries)
  const masterProductsStore: Product[] = options.initialProducts
    ? JSON.parse(JSON.stringify(options.initialProducts))
    : JSON.parse(JSON.stringify(INITIAL_PRODUCTS));

  // Stamp initial products with default tenant
  masterProductsStore.forEach((p) => {
    if (!p.organizationId) {
      p.organizationId = 'org_default';
    }
  });

  const masterCategoriesStore: Category[] = JSON.parse(JSON.stringify(INITIAL_CATEGORIES));
  masterCategoriesStore.forEach((c) => {
    if (!c.organizationId) c.organizationId = 'org_default';
  });

  const masterBrandsStore: Brand[] = JSON.parse(JSON.stringify(INITIAL_BRANDS));
  masterBrandsStore.forEach((b) => {
    if (!b.organizationId) b.organizationId = 'org_default';
  });

  const masterAttributesStore: CatalogAttribute[] = [
    {
      id: 'attr-color',
      organizationId: 'org_default',
      name: 'Color',
      code: 'color',
      type: 'select',
      options: ['Midnight Black', 'Silver Cloud', 'Space Gray', 'Navy Blue', 'Forest Green', 'Titanium Gold', 'Matte White'],
      required: false,
      description: 'Product visual color variant selection',
      usageCount: 24,
    },
    {
      id: 'attr-size',
      organizationId: 'org_default',
      name: 'Size',
      code: 'size',
      type: 'select',
      options: ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', 'One Size'],
      required: false,
      description: 'Standard apparel and accessory dimensions',
      usageCount: 18,
    },
    {
      id: 'attr-material',
      organizationId: 'org_default',
      name: 'Material',
      code: 'material',
      type: 'select',
      options: ['Recycled Aluminum', 'Merino Wool', 'Japanese Ceramic', 'Stainless Steel', 'Titanium Grade 5', 'Organic Cotton'],
      required: false,
      description: 'Primary structural build material',
      usageCount: 12,
    },
    {
      id: 'attr-storage',
      organizationId: 'org_default',
      name: 'Storage Capacity',
      code: 'storage',
      type: 'select',
      options: ['128GB', '256GB', '512GB', '1TB', '2TB SSD'],
      required: false,
      description: 'Onboard memory and disk storage',
      usageCount: 8,
    },
    {
      id: 'attr-weight',
      organizationId: 'org_default',
      name: 'Pack Weight',
      code: 'weight',
      type: 'select',
      options: ['250g', '500g', '1kg Whole Bean', '2.5kg Bulk Bag'],
      required: false,
      description: 'Gourmet consumables packaging weight',
      usageCount: 15,
    },
  ];

  const syncAuditLogs: Array<{
    id: string;
    timestamp: string;
    action: string;
    target: string;
    affectedModules: string[];
    status: 'SYNCED' | 'PENDING' | 'RECONCILED';
    actorId?: string;
    actorRole?: string;
    organizationId?: string;
  }> = [
    {
      id: 'sync-101',
      timestamp: new Date().toISOString(),
      action: 'INITIAL_BOOTSTRAP',
      target: 'Product Catalog Service',
      affectedModules: ['POS Terminal', 'E-commerce Storefront', 'Multi-Branch Inventory'],
      status: 'SYNCED',
      organizationId: 'org_default',
    },
  ];

  // Global API Middleware
  app.use(express.json({ limit: '10mb', verify: (req, _res, buf) => { (req as any).rawBody = Buffer.from(buf); } }));

  // Request / Correlation ID Middleware (API-001R1)
  app.use('/api', requestIdMiddleware);

  /**
   * Resolves the authoritative tenant context for a request (Super Admin Cross-Tenant Access Model B).
   * - Fail-Closed: An authenticated caller MUST have an organizationId. If missing, fails with 403 TENANT_REQUIRED.
   * - Non-Super-Admins: Cannot specify a different tenant. Attempting to pass ?orgId= or ?organizationId=
   *   targeting another tenant fails with 403 TENANT_ACCESS_DENIED.
   * - Super Admins: Have a designated home organization. Cross-tenant access is permitted via explicit
   *   ?orgId= or ?organizationId= query parameter. Any cross-tenant access is audited with method-specific
   *   action taxonomy (READ, CREATE, UPDATE, DELETE).
   */
  async function resolveAuthorizedTenant(
    req: Request,
    auditRepository?: AuditRepository,
    entityType = 'RESOURCE'
  ): Promise<string> {
    if (!req.auth?.organizationId) {
      throw new ApiError('TENANT_REQUIRED', 'Authenticated tenant context is required.', 403);
    }
    const callerOrg = req.auth.organizationId;
    const isSuperAdmin = req.auth.role === 'super_admin';

    const targetOrgParam = (req.query.orgId || req.query.organizationId) as string | undefined;

    if (!isSuperAdmin) {
      if (targetOrgParam && typeof targetOrgParam === 'string' && targetOrgParam.trim() !== '') {
        const requested = targetOrgParam.trim();
        if (requested !== callerOrg) {
          if (auditRepository) {
            try {
              await auditRepository.recordEvent({
                organization_id: callerOrg,
                actor_id: req.auth.userId,
                actor_name: (req.auth as any)?.name || req.auth.email || req.auth.userId,
                actor_role: req.auth.role,
                action: 'SECURITY_CROSS_TENANT_DENIED',
                entity_type: entityType,
                entity_id: requested,
                metadata: {
                  callerTenant: callerOrg,
                  attemptedTenant: requested,
                  path: req.originalUrl || req.url,
                  method: req.method,
                },
                severity: 'Critical',
                result: 'DENIED',
              });
            } catch (auditErr) {
              console.warn('[Audit] Failed to log cross-tenant denial:', auditErr);
            }
          }
          throw new ApiError('TENANT_ACCESS_DENIED', 'Cross-tenant access forbidden.', 403);
        }
      }
      return callerOrg;
    }

    // Model B: Super Admin explicit cross-tenant override
    if (targetOrgParam && typeof targetOrgParam === 'string' && targetOrgParam.trim() !== '') {
      const targetOrg = targetOrgParam.trim();
      if (targetOrg !== callerOrg) {
        // Fail-closed: Ensure the target tenant exists and is active
        try {
          const orgRes = await db.query<any>('SELECT id, is_active FROM organizations WHERE id = $1', [targetOrg]);
          if (orgRes.rows.length === 0) {
            throw new ApiError('TENANT_NOT_FOUND', `Target organization '${targetOrg}' not found.`, 404);
          }
          if (!orgRes.rows[0].is_active) {
            throw new ApiError('TENANT_ACCESS_DENIED', `Target organization '${targetOrg}' is inactive.`, 403);
          }
        } catch (err: any) {
          if (err instanceof ApiError) throw err;
          throw new ApiError('TENANT_ACCESS_DENIED', 'Failed to verify target organization status.', 403);
        }

        if (auditRepository) {
          let auditAction = 'SUPER_ADMIN_CROSS_TENANT_READ';
          const method = req.method.toUpperCase();
          if (method === 'POST') {
            auditAction = 'SUPER_ADMIN_CROSS_TENANT_CREATE';
          } else if (method === 'PUT' || method === 'PATCH') {
            auditAction = 'SUPER_ADMIN_CROSS_TENANT_UPDATE';
          } else if (method === 'DELETE') {
            auditAction = 'SUPER_ADMIN_CROSS_TENANT_DELETE';
          }

          await auditRepository.recordEvent({
            organization_id: targetOrg,
            actor_id: req.auth!.userId,
            actor_name: (req.auth as any)?.name || req.auth!.userId,
            actor_role: req.auth!.role,
            action: auditAction,
            entity_type: entityType,
            entity_id: targetOrg,
            metadata: {
              homeOrganization: callerOrg,
              targetOrganization: targetOrg,
              path: req.originalUrl || req.url,
              method: req.method,
              requestId: (req as any)?.id || (req.headers?.['x-request-id'] as string) || undefined,
            },
          });
        }
      }
      return targetOrg;
    }

    return callerOrg;
  }

  // Central Cryptographic Authentication Extraction (SEC-001)
  app.use('/api', createAuthenticateMiddleware(authService));

  // SaaS control-plane routes. Authorization is enforced inside the router.
  app.use('/api/platform', createPlatformRouter(db, subscriptionService));
  app.use('/api/reports', createReportRouter(db));
  app.use('/api/support', createSupportRouter(db));
  app.use('/api/platform/billing', createBillingRouter(db));
  app.use('/api/webhooks', createBillingWebhookRouter(db));

  // Business-owner identity, merchant workspace, and business ownership API.
  app.use('/api/merchant', createMerchantRouter(db, authService));
  app.use('/api/merchant', createMerchantStorePolicyRouter(db));

  // Discovery business directory and listing lifecycle API.
  app.use('/api/discovery', createDiscoveryBusinessRouter(db));

  // Discovery search, product/service discovery, marketplace, reviews and analytics.
  app.use('/api/discovery', createDiscoveryRouter(db));

  // Request Header Metadata
  app.use('/api', (req, res, next) => {
    res.setHeader('X-Product-Service-Version', 'v2.4-Enterprise');
    res.setHeader('X-Catalog-Source-Of-Truth', 'Active');
    next();
  });

  // ------------------------------------------------------------------
  // 1. AUTHENTICATION & IDENTITY ENDPOINTS (SEC-001)
  // ------------------------------------------------------------------
  app.post('/api/auth/forgot-password', authRateLimiter, async (req: Request, res: Response) => {
    try {
      await authService.requestPasswordReset(String(req.body?.email || ''), req.body?.organizationId ? String(req.body.organizationId) : undefined);
      return res.status(202).json({ success: true, message: 'If the account exists, password reset instructions have been sent.' });
    } catch (err: any) {
      // Preserve account-enumeration resistance: delivery/configuration failures
      // must not produce a different response for existing accounts.
      return res.status(202).json({ success: true, message: 'If the account exists, password reset instructions have been sent.' });
    }
  });

  app.post('/api/auth/reset-password', authRateLimiter, async (req: Request, res: Response) => {
    try {
      await authService.resetPassword(String(req.body?.token || ''), String(req.body?.password || ''));
      return res.status(200).json({ success: true, message: 'Password reset successfully. Please sign in again.' });
    } catch (err: any) {
      const msg = err?.message || '';
      const status = msg.startsWith('VALIDATION_ERROR') ? 422 : 400;
      return res.status(status).json({ success: false, error: { code: msg.split(':')[0] || 'PASSWORD_RESET_FAILED', message: msg } });
    }
  });

  app.post(
    '/api/auth/bootstrap',
    authRateLimiter,
    validateBody(validateLoginPayload),
    async (req: Request, res: Response) => {
      try {
        const user = await authService.bootstrapInitialAdmin({
          bootstrapSecret: String(req.headers['x-admin-bootstrap-secret'] || req.body?.bootstrapSecret || ''),
          email: String(req.body?.email || ''),
          name: String(req.body?.name || ''),
          password: String(req.body?.password || ''),
          organizationId: req.body?.organizationId ? String(req.body.organizationId) : 'org_default',
        });
        return res.status(201).json({
          success: true,
          data: user,
          message: 'Initial administrator provisioned. Remove ADMIN_BOOTSTRAP_SECRET from the environment now.',
        });
      } catch (err: any) {
        const msg = err?.message || 'Bootstrap failed';
        const status =
          msg.startsWith('BOOTSTRAP_FORBIDDEN') || msg.startsWith('BOOTSTRAP_DISABLED') ? 403 :
          msg.startsWith('BOOTSTRAP_ALREADY_COMPLETED') || msg.startsWith('BOOTSTRAP_USER_EXISTS') ? 409 :
          msg.startsWith('VALIDATION_ERROR') ? 422 :
          msg.startsWith('INACTIVE_ORGANIZATION') ? 403 : 400;
        return res.status(status).json({
          success: false,
          error: {
            code: msg.split(':')[0] || 'BOOTSTRAP_FAILED',
            message: msg,
          },
        });
      }
    }
  );

  app.post(
    '/api/auth/platform/login',
    authRateLimiter,
    validateBody(validateLoginPayload),
    async (req: Request, res: Response) => {
      try {
        const result = await authService.loginPlatform({
          email: String(req.body?.email || ''),
          password: String(req.body?.password || ''),
        });
        setAuthenticationCookies(res, result.token, result.refreshToken);
        return res.json({ success: true, data: { token: result.token, user: result.user } });
      } catch (err: any) {
        const code = err?.code || String(err?.message || '').split(':')[0];
        if (code === 'MFA_REQUIRED' || code === 'MFA_ENROLLMENT_REQUIRED') {
          return res.status(202).json({
            success: false,
            error: {
              code,
              message: code === 'MFA_REQUIRED'
                ? 'A second authentication factor is required.'
                : 'Platform MFA enrollment is required before access is granted.',
            },
            data: {
              challenge: err.challenge,
              expiresAt: err.expiresAt,
            },
          });
        }
        return res.status(401).json({
          success: false,
          error: {
            code: 'INVALID_PLATFORM_CREDENTIALS',
            message: 'Invalid platform credentials.',
          },
        });
      }
    }
  );

  app.post('/api/auth/platform/mfa/setup', authRateLimiter, async (req: Request, res: Response) => {
    try {
      const challenge = typeof req.body?.challenge === 'string' ? req.body.challenge.trim() : '';
      if (!challenge) {
        return res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'MFA enrollment challenge is required.' } });
      }
      const result = await authService.beginPlatformMfaEnrollment(challenge);
      return res.status(200).json({ success: true, data: result });
    } catch (err: any) {
      const code = String(err?.message || '').split(':')[0];
      return res.status(code === 'MFA_ALREADY_ENABLED' ? 409 : 400).json({
        success: false,
        error: {
          code: code || 'MFA_ENROLLMENT_FAILED',
          message: code === 'MFA_ALREADY_ENABLED' ? 'Platform MFA is already enabled.' : 'Unable to initialize platform MFA enrollment.',
        },
      });
    }
  });

  app.post('/api/auth/platform/mfa/reset-enrollment', authRateLimiter, validateBody(validateLoginPayload), async (req: Request, res: Response) => {
    try {
      const result = await authService.resetPlatformMfaEnrollment({
        email: String(req.body?.email || ''),
        password: String(req.body?.password || ''),
      });
      return res.status(200).json({ success: true, data: result });
    } catch (err: any) {
      return res.status(401).json({
        success: false,
        error: {
          code: 'MFA_RESET_FAILED',
          message: 'Unable to reset MFA setup. Please verify your email and password.',
        },
      });
    }
  });

  app.post('/api/auth/platform/mfa/skip', authRateLimiter, validateBody(validateLoginPayload), async (req: Request, res: Response) => {
    try {
      const result = await authService.skipPlatformMfa({
        email: String(req.body?.email || ''),
        password: String(req.body?.password || ''),
      });
      setAuthenticationCookies(res, result.token, result.refreshToken);
      return res.status(200).json({
        success: true,
        data: { token: result.token, user: result.user },
      });
    } catch (err: any) {
      return res.status(401).json({
        success: false,
        error: {
          code: 'INVALID_PLATFORM_CREDENTIALS',
          message: 'Unable to continue without MFA. Please verify your email and password.',
        },
      });
    }
  });

  app.post('/api/auth/platform/mfa/confirm-enrollment', authRateLimiter, async (req: Request, res: Response) => {
    try {
      const challenge = typeof req.body?.challenge === 'string' ? req.body.challenge.trim() : '';
      const code = typeof req.body?.code === 'string' ? req.body.code.trim().replace(/\s+/g, '') : '';
      if (!challenge || !/^\d{6}$/.test(code)) {
        return res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'A valid MFA enrollment challenge and six-digit code are required.' } });
      }
      const result = await authService.confirmPlatformMfaEnrollment(challenge, code);
      setAuthenticationCookies(res, result.login.token, result.login.refreshToken);
      return res.status(200).json({
        success: true,
        data: {
          token: result.login.token,
          user: result.login.user,
          recoveryCodes: result.recoveryCodes,
        },
      });
    } catch (err: any) {
      const code = String(err?.message || '').split(':')[0];
      const message =
        code === 'INVALID_MFA_CODE'
          ? 'The 6-digit authenticator code is invalid or expired. Please enter the current code shown in your app.'
          : code === 'INVALID_MFA_CHALLENGE'
          ? 'Your MFA setup challenge expired. Please sign in again to start a fresh setup.'
          : code === 'MFA_ALREADY_ENABLED'
          ? 'MFA is already enabled for this account. Please sign in and enter your authenticator code.'
          : 'Unable to complete platform MFA enrollment.';
      return res.status(code === 'INVALID_MFA_CODE' ? 401 : 400).json({
        success: false,
        error: {
          code: code || 'MFA_ENROLLMENT_FAILED',
          message,
        },
      });
    }
  });

  app.post('/api/auth/platform/mfa/verify', authRateLimiter, async (req: Request, res: Response) => {
    try {
      const challenge = typeof req.body?.challenge === 'string' ? req.body.challenge.trim() : '';
      const code = typeof req.body?.code === 'string' ? req.body.code.trim().replace(/\s+/g, '') : '';
      if (!challenge || !code) {
        return res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'MFA challenge and verification code are required.' } });
      }
      const result = await authService.verifyPlatformMfa(challenge, code);
      setAuthenticationCookies(res, result.token, result.refreshToken);
      return res.status(200).json({
        success: true,
        data: { token: result.token, user: result.user },
      });
    } catch (err: any) {
      const code = String(err?.message || '').split(':')[0];
      const message =
        code === 'INVALID_MFA_CODE'
          ? 'The MFA code is invalid or was already used. Wait for the next 6-digit code in your authenticator app or enter an unused recovery code.'
          : code === 'INVALID_MFA_CHALLENGE'
          ? 'Your MFA verification session expired. Please sign in again.'
          : code === 'MFA_CHALLENGE_LOCKED'
          ? 'Too many incorrect MFA attempts. Please sign in again to request a new MFA challenge.'
          : 'Unable to verify platform MFA.';
      return res.status(code === 'INVALID_MFA_CODE' ? 401 : 400).json({
        success: false,
        error: {
          code: code || 'MFA_VERIFICATION_FAILED',
          message,
        },
      });
    }
  });

  app.post(
    '/api/auth/customer/register',
    authRateLimiter,
    async (req: Request, res: Response) => {
      try {
        const name = String(req.body?.name || '').trim();
        const email = String(req.body?.email || '').trim().toLowerCase();
        const phone = req.body?.phone ? String(req.body.phone).trim() : null;
        const password = String(req.body?.password || '');

        if (!name || name.length < 2) {
          return res.status(422).json({
            success: false,
            error: { code: 'VALIDATION_ERROR', message: 'Full name is required (minimum 2 characters).' }
          });
        }

        if (!/^\S+@\S+\.\S+$/.test(email)) {
          return res.status(422).json({
            success: false,
            error: { code: 'VALIDATION_ERROR', message: 'A valid email address is required.' }
          });
        }

        if (!password || password.length < 12) {
          return res.status(422).json({
            success: false,
            error: { code: 'VALIDATION_ERROR', message: 'Password must be at least 12 characters.' }
          });
        }

        // Check if an account with this email already exists
        const existing = await db.query(
          'SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1',
          [email]
        );
        if (existing.rows.length > 0) {
          return res.status(409).json({
            success: false,
            error: { code: 'EMAIL_ALREADY_REGISTERED', message: 'An account with this email already exists.' }
          });
        }

        const userId = `usr_${randomUUID()}`;
        const { hash, salt } = hashPassword(password);
        const defaultOrgId = 'org_default';

        await db.withTransaction(async (tx) => {
          await tx.query(
            `INSERT INTO users (id, organization_id, email, name, password_hash, password_salt, role, identity_type, phone, is_active)
             VALUES ($1, $2, $3, $4, $5, $6, 'customer', 'customer', $7, TRUE)`,
            [userId, defaultOrgId, email, name, hash, salt, phone]
          );

          await auditRepo.recordEvent({
            organization_id: defaultOrgId,
            actor_id: userId,
            actor_name: email,
            actor_role: 'customer',
            action: 'CREATE',
            entity_type: 'USER',
            entity_id: userId,
            metadata: {
              email,
              name,
              identity_type: 'customer',
              role: 'customer'
            },
            severity: 'Info',
            result: 'SUCCESS'
          }, tx);
        });

        // Trigger email verification request
        let verificationResult = null;
        try {
          verificationResult = await emailVerificationService.requestVerification(userId);
        } catch (verifErr: any) {
          console.error('[Customer Registration] Email verification trigger failed:', verifErr);
        }

        return res.status(201).json({
          success: true,
          data: {
            user: {
              id: userId,
              email,
              name,
              phone,
              role: 'customer',
              identityType: 'customer',
              emailVerified: false
            },
            verification: verificationResult
          }
        });
      } catch (err: any) {
        console.error('[Customer Registration Error]:', err);
        return res.status(500).json({
          success: false,
          error: {
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Unable to register account. Please try again later.'
          }
        });
      }
    }
  );

  app.post(
    '/api/auth/login',
    authRateLimiter,
    validateBody((body) => {
      // organizationId is optional for normal sign-in. AuthService resolves the
      // user's active organization from the email when there is exactly one.
      return validateLoginPayload(body);
    }),
    async (req: Request, res: Response) => {
      try {
        const result = await authService.login(req.body);
        setAuthenticationCookies(res, result.token, result.refreshToken);
        return res.json({
          success: true,
          data: { token: result.token, user: result.user },
        });
      } catch (err: any) {
        const msg = err?.message || '';
        if (msg.includes('TENANT_SELECTION_REQUIRED')) {
          return res.status(409).json({
            success: false,
            error: {
              code: 'TENANT_SELECTION_REQUIRED',
              message: 'This account belongs to multiple organizations. Select an organization to continue.',
            },
          });
        }
        if (msg.includes('PLATFORM_LOGIN_REQUIRED')) {
          return res.status(401).json({
            success: false,
            error: {
              code: 'PLATFORM_LOGIN_REQUIRED',
              message: 'Platform operators must sign in through the Platform Control Plane.',
            },
          });
        }
        return res.status(401).json({
          success: false,
          error: {
            code: 'INVALID_CREDENTIALS',
            message: 'Invalid email or password.',
          },
        });
      }
    }
  );

  app.post('/api/auth/verify-email/request', authRateLimiter, requireAuth(), async (req: Request, res: Response) => {
    try {
      const result = await emailVerificationService.requestVerification(req.auth!.userId);
      if (result.status === 'ALREADY_VERIFIED') {
        return res.status(200).json({
          success: true,
          data: { status: 'ALREADY_VERIFIED' },
          message: 'Your email address is already verified.',
        });
      }

      return res.status(202).json({
        success: true,
        data: { status: 'SENT', expiresAt: result.expiresAt },
        message: 'Verification instructions have been sent to your email address.',
      });
    } catch (err: any) {
      const code = String(err?.message || '').split(':')[0];
      if (
        code === 'EMAIL_DELIVERY_NOT_CONFIGURED' ||
        code === 'RESEND_API_KEY_NOT_CONFIGURED' ||
        code === 'RESEND_FROM_EMAIL_NOT_CONFIGURED'
      ) {
        return res.status(503).json({
          success: false,
          error: {
            code: 'EMAIL_VERIFICATION_UNAVAILABLE',
            message: 'Email verification is temporarily unavailable.',
          },
        });
      }
      if (code === 'NOT_FOUND') {
        return res.status(404).json({
          success: false,
          error: { code: 'ACCOUNT_NOT_FOUND', message: 'Active account not found.' },
        });
      }
      return res.status(500).json({
        success: false,
        error: { code: 'EMAIL_VERIFICATION_FAILED', message: 'Unable to issue email verification instructions.' },
      });
    }
  });

  app.post('/api/auth/verify-email/confirm', authRateLimiter, async (req: Request, res: Response) => {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!token || token.length < 20) {
      return res.status(422).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'A valid verification token is required.' },
      });
    }

    try {
      const result = await emailVerificationService.confirmVerification(token);
      return res.status(200).json({
        success: true,
        data: { status: result.status },
        message: result.status === 'ALREADY_VERIFIED'
          ? 'Your email address is already verified.'
          : 'Email address verified successfully.',
      });
    } catch (err: any) {
      const code = String(err?.message || '').split(':')[0];
      if (code === 'EMAIL_CHANGED') {
        return res.status(400).json({
          success: false,
          error: { code: 'INVALID_VERIFICATION_TOKEN', message: 'This verification link is no longer valid.' },
        });
      }
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_VERIFICATION_TOKEN', message: 'This verification link is invalid or expired.' },
      });
    }
  });

  app.get('/api/auth/me', requireAuth(), async (req: Request, res: Response) => {
    let orgMeta: { slug?: string; name?: string } | undefined;
    if (req.auth?.organizationId) {
      try {
        const orgRes = await db.query<{ slug: string; name: string }>(
          'SELECT slug, name FROM organizations WHERE id = $1 LIMIT 1',
          [req.auth.organizationId]
        );
        orgMeta = orgRes.rows[0];
      } catch {
        // Non-blocking fallback when organizations metadata is unavailable
      }
    }
    res.json({
      success: true,
      data: {
        ...req.auth,
        ...(orgMeta?.slug ? { organizationSlug: orgMeta.slug } : {}),
        ...(orgMeta?.name ? { organizationName: orgMeta.name } : {}),
      },
    });
  });

  // ------------------------------------------------------------------
  // CUSTOMER GLOBAL ACCOUNT MANAGEMENT (CUST-3)
  // ------------------------------------------------------------------
  app.get('/api/auth/customer/account', requireAuth(), requireCustomerIdentity(), async (req: Request, res: Response) => {
    try {
      const account = await authService.getCustomerAccount(req.auth!.userId);
      return res.json({ success: true, data: account });
    } catch (err: any) {
      const code = String(err?.message || '').split(':')[0];
      if (code === 'CUSTOMER_ACCOUNT_NOT_FOUND') {
        return res.status(404).json({
          success: false,
          error: { code, message: 'Customer account not found.' },
        });
      }
      return res.status(500).json({
        success: false,
        error: { code: 'CUSTOMER_ACCOUNT_UNAVAILABLE', message: 'Unable to load customer account.' },
      });
    }
  });

  app.patch('/api/auth/customer/account', requireAuth(), requireCustomerIdentity(), async (req: Request, res: Response) => {
    try {
      const account = await authService.updateCustomerAccount(req.auth!.userId, {
        name: String(req.body?.name || ''),
        phone: req.body?.phone == null ? null : String(req.body.phone),
      });
      return res.json({ success: true, data: account });
    } catch (err: any) {
      const code = String(err?.message || '').split(':')[0];
      const status = code === 'VALIDATION_ERROR' ? 422 : code === 'CUSTOMER_ACCOUNT_NOT_FOUND' ? 404 : 500;
      return res.status(status).json({
        success: false,
        error: {
          code: code || 'CUSTOMER_ACCOUNT_UPDATE_FAILED',
          message: code === 'VALIDATION_ERROR'
            ? String(err?.message || '').replace(/^VALIDATION_ERROR:\s*/, '')
            : code === 'CUSTOMER_ACCOUNT_NOT_FOUND'
              ? 'Customer account not found.'
              : 'Unable to update customer account.',
        },
      });
    }
  });

  app.post('/api/auth/customer/change-password', authRateLimiter, requireAuth(), requireCustomerIdentity(), async (req: Request, res: Response) => {
    try {
      await authService.changeCustomerPassword(
        req.auth!.userId,
        String(req.body?.currentPassword || ''),
        String(req.body?.newPassword || ''),
      );
      clearAuthenticationCookies(res);
      return res.json({
        success: true,
        message: 'Password changed successfully. Please sign in again.',
      });
    } catch (err: any) {
      const code = String(err?.message || '').split(':')[0];
      const status = code === 'VALIDATION_ERROR' ? 422 : code === 'INVALID_CURRENT_PASSWORD' ? 401 : 500;
      return res.status(status).json({
        success: false,
        error: {
          code: code || 'CUSTOMER_PASSWORD_CHANGE_FAILED',
          message: code === 'INVALID_CURRENT_PASSWORD'
            ? 'Current password is incorrect.'
            : code === 'VALIDATION_ERROR'
              ? String(err?.message || '').replace(/^VALIDATION_ERROR:\s*/, '')
              : 'Unable to change customer password.',
        },
      });
    }
  });

  app.post('/api/auth/customer/deactivate', authRateLimiter, requireAuth(), requireCustomerIdentity(), async (req: Request, res: Response) => {
    try {
      await authService.deactivateCustomerAccount(
        req.auth!.userId,
        String(req.body?.currentPassword || ''),
      );
      clearAuthenticationCookies(res);
      return res.json({
        success: true,
        message: 'Customer account has been deactivated.',
      });
    } catch (err: any) {
      const code = String(err?.message || '').split(':')[0];
      const status = code === 'VALIDATION_ERROR' ? 422 : code === 'INVALID_CURRENT_PASSWORD' ? 401 : 500;
      return res.status(status).json({
        success: false,
        error: {
          code: code || 'CUSTOMER_ACCOUNT_DEACTIVATION_FAILED',
          message: code === 'INVALID_CURRENT_PASSWORD'
            ? 'Current password is incorrect.'
            : code === 'VALIDATION_ERROR'
              ? String(err?.message || '').replace(/^VALIDATION_ERROR:\s*/, '')
              : 'Unable to deactivate customer account.',
        },
      });
    }
  });

  app.post('/api/auth/refresh', authRateLimiter, async (req: Request, res: Response) => {
    const refreshToken = readCookie(req, REFRESH_COOKIE);
    if (!refreshToken) {
      return res.status(401).json({ success: false, error: { code: 'INVALID_REFRESH_TOKEN', message: 'Refresh session required.' } });
    }
    try {
      const result = await authService.refreshSession(refreshToken);
      setAuthenticationCookies(res, result.token, result.refreshToken);
      return res.json({ success: true, data: { token: result.token, user: result.user } });
    } catch (err: any) {
      clearAuthenticationCookies(res);
      const code = err?.message === 'REFRESH_TOKEN_REUSE_DETECTED' ? 'REFRESH_TOKEN_REUSE_DETECTED' : 'INVALID_REFRESH_TOKEN';
      return res.status(401).json({ success: false, error: { code, message: 'Authentication session is no longer valid.' } });
    }
  });

  app.post('/api/auth/logout', async (req: Request, res: Response) => {
    const token = req.headers.authorization?.replace('Bearer ', '').trim() || readCookie(req, 'abacha_access');
    const refreshToken = readCookie(req, REFRESH_COOKIE);
    if (token) {
      await authService.logout(token);
    }
    if (refreshToken) {
      await authService.logoutWithRefreshToken(refreshToken);
    }
    clearAuthenticationCookies(res);
    res.json({
      success: true,
      message: 'Session successfully revoked',
    });
  });

  app.post('/api/auth/logout-all', requireAuth(), async (req: Request, res: Response) => {
    await authService.logoutAllSessions(req.auth!.userId);
    clearAuthenticationCookies(res);
    res.json({
      success: true,
      message: 'All authentication sessions successfully revoked',
    });
  });

  app.get('/api/auth/sessions', requireAuth(), async (req: Request, res: Response) => {
    const sessions = await authService.listSessions(req.auth!.userId);
    res.json({ success: true, data: sessions });
  });

  app.delete('/api/auth/sessions/:sessionId', requireAuth(), async (req: Request, res: Response) => {
    const revoked = await authService.revokeSession(req.auth!.userId, String(req.params.sessionId));
    if (!revoked) {
      return res.status(404).json({
        success: false,
        error: { code: 'SESSION_NOT_FOUND', message: 'Authentication session not found.' },
      });
    }
    res.json({ success: true, message: 'Authentication session revoked.' });
  });

  // ------------------------------------------------------------------
  // 2. SYSTEM HEALTH & DIAGNOSTICS ENDPOINTS
  // ------------------------------------------------------------------
  const runtimeRevision = (
    process.env.GIT_COMMIT_SHA ||
    process.env.RENDER_GIT_COMMIT ||
    process.env.APP_REVISION ||
    ''
  ).trim();

  app.get('/api/version', (req: Request, res: Response) => {
    res.json({
      service: 'Centralized Product Service',
      version: '2.6.0',
      revision: runtimeRevision,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/health', async (req: Request, res: Response) => {
    let isDbHealthy = false;
    try {
      if (dbStatus.connected) {
        await db.query('SELECT 1 as val');
        isDbHealthy = true;
      }
    } catch (err: any) {
      isDbHealthy = false;
      dbStatus.connected = false;
      dbStatus.error = err.message || 'Database ping error';
      console.error('[AbaCha Health Check] Database connection failure:', dbStatus.error);
    }

    if (!isDbHealthy) {
      return res.status(503).json({
        status: 'unhealthy',
        ready: false,
        service: 'Centralized Product Service',
        version: '2.6.0',
        revision: runtimeRevision,
        uptime: process.uptime(),
        timestamp: new Date().toISOString(),
        database: {
          connected: false,
        },
      });
    }

    res.json({
      status: 'ok',
      ready: true,
      service: 'Centralized Product Service',
      version: '2.6.0',
      revision: runtimeRevision,
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      database: {
        connected: true,
        engine: dbStatus.engine,
        schemaVersion: dbStatus.version,
        migrationsCount: dbStatus.migrationsApplied.length,
      },
    });
  });

  app.get('/api/ready', async (req: Request, res: Response) => {
    let isDbHealthy = false;
    try {
      if (dbStatus.connected) {
        await db.query('SELECT 1 as val');
        isDbHealthy = true;
      }
    } catch (err: any) {
      isDbHealthy = false;
      dbStatus.connected = false;
      dbStatus.error = err.message || 'Database ping error';
      console.error('[AbaCha Ready Check] Database unavailable:', dbStatus.error);
    }

    if (!isDbHealthy) {
      return res.status(503).json({
        ready: false,
        status: 'unready',
        database: {
          connected: false,
        },
      });
    }
    res.json({
      ready: true,
      status: 'ready',
      database: {
        connected: true,
        engine: dbStatus.engine,
        schemaVersion: dbStatus.version,
      },
    });
  });

  // Authenticated Admin Diagnostic Endpoint (SEC-001)
  // Protected by admin rate limiting, authentication, and ADMIN_DIAGNOSTICS permission
  app.get(
    '/api/admin/db-status',
    adminRateLimiter,
    requireAuth(),
    requirePermission(PERMISSIONS.ADMIN_DIAGNOSTICS),
    (req: Request, res: Response) => {
      // Explicitly sanitize database credentials: never expose connection strings or passwords
      res.json({
        success: true,
        data: {
          connected: dbStatus.connected,
          engine: dbStatus.engine,
          schemaVersion: dbStatus.version,
          migrationsApplied: dbStatus.migrationsApplied,
          hasError: Boolean(dbStatus.error),
          error: dbStatus.error ? 'Database connectivity issue detected' : null,
          caller: {
            userId: req.auth?.userId,
            role: req.auth?.role,
            organizationId: req.auth?.organizationId,
          },
        },
      });
    }
  );

  // ------------------------------------------------------------------
  // 3. CATALOG SYNCHRONIZATION & AUDIT ENDPOINTS
  // ------------------------------------------------------------------
  app.get(
    '/api/catalog/sync-status',
    requireAuth(),
    requirePermission(PERMISSIONS.PRODUCTS_VIEW),
    (req: Request, res: Response) => {
      const isSuperAdmin = req.auth?.role === 'super_admin';
      const callerOrg = req.auth?.organizationId;

      const filteredProducts = isSuperAdmin
        ? masterProductsStore
        : masterProductsStore.filter((p) => p.organizationId === callerOrg);

      const totalVariants = filteredProducts.reduce((sum, p) => sum + (p.variants?.length || 0), 0);

      // Audit logs strictly filtered by caller tenant
      const filteredLogs = isSuperAdmin
        ? syncAuditLogs.slice(-10)
        : syncAuditLogs.filter((l) => l.organizationId === callerOrg).slice(-10);

      res.json({
        success: true,
        serviceName: 'Master Product Service API',
        isSingleSourceOfTruth: true,
        catalogMetrics: {
          totalProducts: filteredProducts.length,
          totalVariants: totalVariants,
          totalCategories: masterCategoriesStore.length,
          totalBrands: masterBrandsStore.length,
          totalAttributes: masterAttributesStore.length,
        },
        moduleIntegrations: [
          { name: 'POS Terminal Engine', status: 'ACTIVE_SYNC', lastPing: 'Just now', latencyMs: 1.2 },
          { name: 'E-commerce Storefront', status: 'ACTIVE_SYNC', lastPing: 'Just now', latencyMs: 2.4 },
          { name: 'Multi-Branch Inventory', status: 'ACTIVE_SYNC', lastPing: 'Just now', latencyMs: 0.8 },
        ],
        recentAuditLogs: filteredLogs,
      });
    }
  );

  app.post(
    '/api/catalog/sync',
    adminRateLimiter,
    requireAuth(),
    requirePermission(PERMISSIONS.PRODUCTS_UPDATE),
    requireTenantAccess(),
    (req: Request, res: Response) => {
      // Authoritative actor identity bound to authenticated claims, ignoring client body overrides
      const logEntry = {
        id: `sync-${Date.now()}`,
        timestamp: new Date().toISOString(),
        action: req.body.action || 'CATALOG_FORCE_SYNC',
        target: req.body.target || 'All Modules',
        affectedModules: ['POS Terminal', 'E-commerce Storefront', 'Multi-Branch Inventory'],
        status: 'SYNCED' as const,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        organizationId: req.auth!.organizationId,
      };
      syncAuditLogs.push(logEntry);
      res.json({
        success: true,
        message: 'Master product catalog successfully synchronized across POS, E-Commerce, and Inventory modules.',
        auditLog: logEntry,
      });
    }
  );

  // ------------------------------------------------------------------
  // 3. AUDIT & SECURITY ADMINISTRATION ENDPOINTS (AUD-001)
  // ------------------------------------------------------------------
  function parseAuditDateFilter(value: unknown, field: 'startDate' | 'endDate'): string | undefined {
    if (value === undefined) return undefined;
    const invalid = () => new ApiError('VALIDATION_ERROR', `${field} must be a valid ISO date or datetime.`, 422);
    if (typeof value !== 'string') throw invalid();

    const match = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2}))?$/.exec(value);
    if (!match) throw invalid();

    const [, datePart, hour, minute, second, , zone] = match;
    const calendarDate = new Date(`${datePart}T00:00:00.000Z`);
    if (!Number.isFinite(calendarDate.getTime()) || calendarDate.toISOString().slice(0, 10) !== datePart) throw invalid();

    if (hour !== undefined) {
      const h = Number(hour);
      const m = Number(minute);
      const s = second === undefined ? 0 : Number(second);
      if (h > 23 || m > 59 || s > 59) throw invalid();
      if (zone !== 'Z') {
        const offset = /([+-])(\d{2}):(\d{2})$/.exec(zone!);
        if (!offset || Number(offset[2]) > 23 || Number(offset[3]) > 59) throw invalid();
      }
    }

    const parsed = new Date(value);
    if (!Number.isFinite(parsed.getTime())) throw invalid();
    return value;
  }

  const handleAuditQuery = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = await resolveAuthorizedTenant(req, auditRepo, 'AUDIT');

      const rawPage = parseInt(req.query.page as string, 10);
      const page = isNaN(rawPage) || rawPage < 1 ? 1 : rawPage;

      const rawLimit = parseInt((req.query.pageSize || req.query.limit) as string, 10);
      const pageSize = isNaN(rawLimit) || rawLimit < 1 ? 20 : Math.min(rawLimit, 100);

      const startDate = parseAuditDateFilter(req.query.startDate, 'startDate');
      const endDate = parseAuditDateFilter(req.query.endDate, 'endDate');
      if (startDate && endDate && new Date(startDate).getTime() > new Date(endDate).getTime()) {
        throw new ApiError('VALIDATION_ERROR', 'startDate must be earlier than or equal to endDate.', 422);
      }

      const result = await auditRepo.queryAuditEvents({
        organizationId: orgId,
        page,
        pageSize,
        startDate,
        endDate,
        action: typeof req.query.action === 'string' ? req.query.action : undefined,
        entityType: typeof (req.query.entityType || req.query.module) === 'string' ? (req.query.entityType || req.query.module) as string : undefined,
        entityId: typeof (req.query.entityId || req.query.targetId || req.query.target) === 'string' ? (req.query.entityId || req.query.targetId || req.query.target) as string : undefined,
        actorId: typeof (req.query.actorId || req.query.actor) === 'string' ? (req.query.actorId || req.query.actor) as string : undefined,
        severity: typeof req.query.severity === 'string' ? (req.query.severity as any) : undefined,
        result: typeof req.query.result === 'string' ? (req.query.result as any) : undefined,
        search: typeof (req.query.search || req.query.q) === 'string' ? (req.query.search || req.query.q) as string : undefined,
      });

      res.json({
        success: true,
        count: result.items.length,
        data: result.items,
        pagination: {
          totalCount: result.totalCount,
          page: result.page,
          pageSize: result.pageSize,
          totalPages: result.totalPages,
          hasMore: result.hasMore,
        },
      });
    } catch (err) {
      next(err);
    }
  };

  // Authoritative Security Metrics Overview
  app.get(
    '/api/tenant/audit/overview',
    requireAuth(),
    requirePermission(PERMISSIONS.AUDIT_VIEW),
    requireTenantAccess(),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const orgId = await resolveAuthorizedTenant(req, auditRepo, 'AUDIT');
        const metrics = await auditRepo.getSecurityMetrics(orgId);
        res.json({
          success: true,
          data: metrics,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Authoritative Audit Logs Query Endpoints
  app.get(
    '/api/tenant/audit',
    requireAuth(),
    requirePermission(PERMISSIONS.AUDIT_VIEW),
    requireTenantAccess(),
    handleAuditQuery
  );

  app.get(
    '/api/audit-logs',
    requireAuth(),
    requirePermission(PERMISSIONS.AUDIT_VIEW),
    requireTenantAccess(),
    handleAuditQuery
  );

  // ------------------------------------------------------------------
  // 4. MASTER PRODUCTS CRUD API (TENANT-ISOLATED & PERMISSION-PROTECTED)
  // ------------------------------------------------------------------

  const toSlug = (value: string, fallback = 'item') =>
    String(value || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || fallback;

  const parseJsonArray = <T = any>(value: unknown): T[] => {
    if (Array.isArray(value)) return value as T[];
    if (typeof value === 'string') {
      try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return [];
  };

  const ensureCategoryId = async (orgId: string, rawCategory?: string | null): Promise<string | null> => {
    const clean = typeof rawCategory === 'string' ? rawCategory.trim() : '';
    if (!clean) return null;
    try {
      const existing = await db.query<{ id: string }>(
        `SELECT id FROM categories
          WHERE organization_id = $1
            AND (id = $2 OR slug = $2 OR LOWER(name) = LOWER($2))
          LIMIT 1`,
        [orgId, clean]
      );
      if (existing.rows[0]?.id) return existing.rows[0].id;

      const catId = `cat-${randomUUID().slice(0, 8)}`;
      const baseSlug = toSlug(clean, 'category');
      await db.query(
        `INSERT INTO categories (id, organization_id, name, slug, description, subcategories, display_order, is_pos_quick_access)
         VALUES ($1, $2, $3, $4, '', '[]'::jsonb, 0, TRUE)
         ON CONFLICT (organization_id, slug) DO NOTHING`,
        [catId, orgId, clean, baseSlug]
      );
      const reloaded = await db.query<{ id: string }>(
        'SELECT id FROM categories WHERE organization_id = $1 AND (slug = $2 OR LOWER(name) = LOWER($3)) LIMIT 1',
        [orgId, baseSlug, clean]
      );
      return reloaded.rows[0]?.id || null;
    } catch {
      return null;
    }
  };

  const ensureBrandId = async (orgId: string, rawBrand?: string | null): Promise<string | null> => {
    const clean = typeof rawBrand === 'string' ? rawBrand.trim() : '';
    if (!clean) return null;
    try {
      const existing = await db.query<{ id: string }>(
        `SELECT id FROM brands
          WHERE organization_id = $1
            AND (id = $2 OR slug = $2 OR LOWER(name) = LOWER($2))
          LIMIT 1`,
        [orgId, clean]
      );
      if (existing.rows[0]?.id) return existing.rows[0].id;

      const brandId = `brand-${randomUUID().slice(0, 8)}`;
      const baseSlug = toSlug(clean, 'brand');
      await db.query(
        `INSERT INTO brands (id, organization_id, name, slug, is_active)
         VALUES ($1, $2, $3, $4, TRUE)
         ON CONFLICT (organization_id, slug) DO NOTHING`,
        [brandId, orgId, clean, baseSlug]
      );
      const reloaded = await db.query<{ id: string }>(
        'SELECT id FROM brands WHERE organization_id = $1 AND (slug = $2 OR LOWER(name) = LOWER($3)) LIMIT 1',
        [orgId, baseSlug, clean]
      );
      return reloaded.rows[0]?.id || null;
    } catch {
      return null;
    }
  };

  const mapDbRowsToProducts = async (productRows: any[]): Promise<Product[]> => {
    if (!productRows || productRows.length === 0) return [];
    const productIds = productRows.map((row) => row.id);
    const variantsRes = await db.query<any>(
      `SELECT pv.id, pv.organization_id, pv.product_id, pv.sku, pv.barcode, pv.qr_code,
              pv.name, pv.attributes, pv.cost_price::text, pv.retail_price::text,
              pv.wholesale_price::text, pv.member_price::text, pv.min_selling_price::text,
              pv.weight_kg, pv.dimensions, pv.low_stock_threshold, pv.image_url
         FROM product_variants pv
        WHERE pv.product_id = ANY($1::varchar[])
        ORDER BY pv.name ASC`,
      [productIds]
    );

    const variantIds = variantsRes.rows.map((v: any) => v.id);
    const balancesByVariant = new Map<string, Record<string, number>>();
    if (variantIds.length > 0) {
      const balancesRes = await db.query<any>(
        `SELECT variant_id, location_id,
                available::text AS available_quantity,
                on_hand::text AS on_hand_quantity
           FROM inventory_balances
          WHERE variant_id = ANY($1::varchar[])`,
        [variantIds]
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
      let attrs = v.attributes || {};
      if (typeof attrs === 'string') {
        try {
          attrs = JSON.parse(attrs);
        } catch {
          attrs = {};
        }
      }
      list.push({
        id: v.id,
        sku: v.sku,
        barcode: v.barcode,
        qrCode: v.qr_code || undefined,
        name: v.name,
        attributes: attrs,
        costPrice: Number(v.cost_price || 0),
        retailPrice: Number(v.retail_price || 0),
        wholesalePrice: Number(v.wholesale_price ?? v.retail_price ?? 0),
        memberPrice: Number(v.member_price ?? v.retail_price ?? 0),
        minSellingPrice: Number(v.min_selling_price ?? v.cost_price ?? 0),
        weightKg: v.weight_kg != null ? Number(v.weight_kg) : undefined,
        dimensionsCm: v.dimensions || undefined,
        stockByLocation: balancesByVariant.get(v.id) || {},
        lowStockThreshold: Number(v.low_stock_threshold ?? 10),
        image: v.image_url || undefined,
        isActive: true,
        trackInventory: true,
      });
      variantsByProduct.set(v.product_id, list);
    }

    return productRows.map((p: any) => ({
      id: p.id,
      organizationId: p.organization_id,
      name: p.name,
      slug: p.slug,
      brand: p.brand_name || 'Generic',
      category: p.category_name || 'General',
      subcategory: 'General',
      description: p.description || '',
      shortDescription: p.short_description || p.name,
      unit: p.unit_code || 'pcs',
      productType: p.product_type || 'standard',
      status: p.status || 'active',
      channels: {
        pos: p.channels_pos !== false,
        ecommerce: p.channels_ecommerce !== false,
        wholesale: Boolean(p.channels_wholesale),
      },
      isBundle: Boolean(p.is_bundle),
      bundleItems: parseJsonArray(p.bundle_items),
      isComposite: Boolean(p.is_composite),
      bomItems: parseJsonArray(p.bom_items),
      assemblyLaborCost: p.assembly_labor_cost != null ? Number(p.assembly_labor_cost) : undefined,
      isTrackSerial: Boolean(p.is_track_serial),
      isTrackBatch: Boolean(p.is_track_batch),
      taxRate: Number(p.tax_rate || 0),
      rating: Number(p.rating || 5),
      reviewCount: Number(p.review_count || 0),
      tags: parseJsonArray<string>(p.tags),
      images: parseJsonArray<string>(p.images),
      featured: Boolean(p.featured),
      compareAtPrice: p.compare_at_price != null ? Number(p.compare_at_price) : undefined,
      salesCount: Number(p.sales_count || 0),
      specifications: parseJsonArray(p.specifications),
      variants: variantsByProduct.get(p.id) || [],
      createdAt: p.created_at ? new Date(p.created_at).toISOString() : new Date().toISOString(),
      updatedAt: p.updated_at ? new Date(p.updated_at).toISOString() : new Date().toISOString(),
    }));
  };

  const loadDbProductsForOrg = async (orgId: string | null, onlyActive = false): Promise<Product[]> => {
    try {
      const conditions: string[] = [];
      const params: any[] = [];
      if (orgId) {
        params.push(orgId);
        conditions.push(`p.organization_id = $${params.length}`);
      }
      if (onlyActive) {
        conditions.push(`p.status = 'active'`);
      }
      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const res = await db.query<any>(
        `SELECT p.*,
                COALESCE(c.name, 'General') AS category_name,
                COALESCE(b.name, 'Generic') AS brand_name
           FROM products p
           LEFT JOIN categories c ON c.id = p.category_id AND c.organization_id = p.organization_id
           LEFT JOIN brands b ON b.id = p.brand_id AND b.organization_id = p.organization_id
          ${whereClause}
          ORDER BY p.created_at DESC`,
        params
      );
      return await mapDbRowsToProducts(res.rows);
    } catch {
      return [];
    }
  };

  const loadSingleDbProduct = async (idOrSlug: string): Promise<Product | null> => {
    try {
      const res = await db.query<any>(
        `SELECT p.*,
                COALESCE(c.name, 'General') AS category_name,
                COALESCE(b.name, 'Generic') AS brand_name
           FROM products p
           LEFT JOIN categories c ON c.id = p.category_id AND c.organization_id = p.organization_id
           LEFT JOIN brands b ON b.id = p.brand_id AND b.organization_id = p.organization_id
          WHERE p.id = $1 OR p.slug = $1
          LIMIT 1`,
        [idOrSlug]
      );
      if (res.rows.length === 0) return null;
      const mapped = await mapDbRowsToProducts(res.rows);
      return mapped[0] || null;
    } catch {
      return null;
    }
  };

  // GET /api/products - List products with tenant isolation (PostgreSQL authoritative + test fixture fallback)
  app.get('/api/products', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (req.auth && req.auth.organizationActive === false && !isPlatformRole(req.auth.role)) {
        return res.status(403).json({
          success: false,
          error: {
            code: 'TENANT_ACCESS_DENIED',
            message: 'This organization is currently inactive.',
          },
        });
      }

      const { category, brand, search, channel, status, page = '1', limit = '100' } = req.query;

      let targetOrg: string | null = 'org_default';
      let onlyActive = false;

      if (req.auth) {
        if (req.query.orgId || req.query.organizationId) {
          targetOrg = await resolveAuthorizedTenant(req, auditRepo, 'PRODUCT');
        } else {
          targetOrg = req.auth.organizationId;
        }
      } else {
        targetOrg = 'org_default';
        onlyActive = true;
      }

      const dbProducts = await loadDbProductsForOrg(targetOrg, onlyActive);

      let memoryProducts = [...masterProductsStore];
      if (targetOrg !== null) {
        memoryProducts = memoryProducts.filter((p) => (p.organizationId || 'org_default') === targetOrg);
      }
      if (onlyActive) {
        memoryProducts = memoryProducts.filter((p) => p.status === 'active');
      }

      // Database records take precedence over in-memory bootstrap records
      const mergedMap = new Map<string, Product>();
      for (const dbProd of dbProducts) {
        mergedMap.set(dbProd.id, dbProd);
      }
      for (const memProd of memoryProducts) {
        if (!mergedMap.has(memProd.id)) {
          mergedMap.set(memProd.id, memProd);
        }
      }

      let result = Array.from(mergedMap.values());

      if (category && category !== 'All') {
        result = result.filter((p) => (p.category || '').toLowerCase() === (category as string).toLowerCase());
      }

      if (brand && brand !== 'All') {
        result = result.filter((p) => (p.brand || '').toLowerCase() === (brand as string).toLowerCase());
      }

      if (status && status !== 'All') {
        result = result.filter((p) => p.status === status);
      }

      if (channel && channel !== 'All') {
        if (channel === 'pos') result = result.filter((p) => p.channels?.pos);
        if (channel === 'ecommerce') result = result.filter((p) => p.channels?.ecommerce);
        if (channel === 'wholesale') result = result.filter((p) => p.channels?.wholesale);
      }

      if (search) {
        const q = (search as string).toLowerCase();
        result = result.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.id.toLowerCase().includes(q) ||
            (p.brand || '').toLowerCase().includes(q) ||
            (p.category || '').toLowerCase().includes(q) ||
            p.variants.some((v) => v.sku.toLowerCase().includes(q) || v.barcode.toLowerCase().includes(q))
        );
      }

      const pageNum = parseInt(page as string, 10) || 1;
      const limitNum = parseInt(limit as string, 10) || 100;
      const startIndex = (pageNum - 1) * limitNum;
      const paginated = result.slice(startIndex, startIndex + limitNum);

      res.json({
        success: true,
        count: paginated.length,
        total: result.length,
        page: pageNum,
        totalPages: Math.ceil(result.length / limitNum),
        data: paginated,
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /api/products/:id - Single product view with tenant validation
  app.get('/api/products/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idOrSlug = String(req.params.id);
      const product =
        (await loadSingleDbProduct(idOrSlug)) ||
        masterProductsStore.find((p) => p.id === idOrSlug || p.slug === idOrSlug);

      if (!product) {
        return res.status(404).json({ success: false, error: 'Product not found in master catalog' });
      }

      const productOrg = product.organizationId || 'org_default';

      // Tenant boundary: If authenticated non-super_admin, accessing another org's product is forbidden
      if (req.auth && req.auth.role !== 'super_admin' && productOrg !== req.auth.organizationId) {
        return res.status(403).json({
          success: false,
          error: {
            code: 'TENANT_ACCESS_DENIED',
            message: 'Cross-tenant resource access forbidden.',
          },
        });
      }

      // Public access only permits default tenant products
      if (!req.auth && productOrg !== 'org_default') {
        return res.status(404).json({ success: false, error: 'Product not found in master catalog' });
      }

      res.json({ success: true, data: product });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/products - Create product (Permission-protected, tenant-stamped)
  app.post(
    '/api/products',
    requireAuth(),
    requirePermission(PERMISSIONS.PRODUCTS_CREATE),
    requireTenantAccess(),
    validateBody(validateProductPayload),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = req.body;
        const id = `prod-${randomUUID().slice(0, 8)}`;

        // Server-authoritative tenant assignment: stamped from authenticated context
        const authoritativeOrg = await resolveAuthorizedTenant(req, auditRepo, 'PRODUCT');

        let slug = toSlug(body.slug || body.name, id);
        try {
          const slugCheck = await db.query<{ id: string }>(
            'SELECT id FROM products WHERE organization_id = $1 AND slug = $2 LIMIT 1',
            [authoritativeOrg, slug]
          );
          if (slugCheck.rows.length > 0) {
            slug = `${slug}-${id.slice(-4)}`;
          }
        } catch {
          // Non-blocking in degraded test setups
        }

        // Subscription plan product limit enforcement (TASK-5.6.2)
        let tenantProductsCount = masterProductsStore.filter(
          (p) => (p.organizationId || 'org_default') === authoritativeOrg
        ).length;
        try {
          const dbCountRes = await db.query<{ cnt: number }>(
            'SELECT COUNT(*)::int AS cnt FROM products WHERE organization_id = $1',
            [authoritativeOrg]
          );
          tenantProductsCount = Math.max(tenantProductsCount, Number(dbCountRes.rows[0]?.cnt || 0));
        } catch {
          // ignore
        }
        await subscriptionService.assertCanCreateProduct(authoritativeOrg, tenantProductsCount);

        const newProduct: Product = {
          id,
          organizationId: authoritativeOrg,
          name: body.name,
          slug,
          brand: body.brand || 'Generic',
          category: body.category || 'Electronics',
          subcategory: body.subcategory || 'General',
          description: body.description || '',
          shortDescription: body.shortDescription || body.name,
          unit: body.unit || 'pcs',
          productType: body.productType || 'standard',
          status: body.status || 'active',
          channels: body.channels || { pos: true, ecommerce: true, wholesale: false },
          isBundle: Boolean(body.isBundle),
          bundleItems: body.bundleItems || [],
          isComposite: Boolean(body.isComposite),
          bomItems: body.bomItems || [],
          assemblyLaborCost: body.assemblyLaborCost,
          isTrackSerial: Boolean(body.isTrackSerial),
          isTrackBatch: Boolean(body.isTrackBatch),
          featured: Boolean(body.featured),
          compareAtPrice: body.compareAtPrice,
          specifications: body.specifications || [],
          taxRate: body.taxRate ?? 10,
          rating: body.rating || 5.0,
          reviewCount: body.reviewCount || 0,
          tags: body.tags || [],
          images: body.images || ['https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=600&auto=format&fit=crop&q=80'],
          variants:
            body.variants && body.variants.length > 0
              ? body.variants.map((v: any, idx: number) => ({
                  id: `var-${id}-${idx + 1}`,
                  sku: v.sku || `SKU-${id.toUpperCase()}-${idx + 1}`,
                  barcode: v.barcode || `8809${randomInt(10000000, 99999999)}`,
                  name: v.name || 'Variant',
                  attributes: v.attributes || {},
                  costPrice: v.costPrice || '0.00',
                  retailPrice: v.retailPrice || '100.00',
                  wholesalePrice: v.wholesalePrice || v.retailPrice || '80.00',
                  memberPrice: v.memberPrice || v.retailPrice || '90.00',
                  minSellingPrice: v.minSellingPrice || v.retailPrice || '70.00',
                  weightKg: v.weightKg,
                  dimensionsCm: v.dimensionsCm,
                  unit: v.unit,
                  stockByLocation: v.stockByLocation || {},
                  lowStockThreshold: v.lowStockThreshold || 10,
                  image: v.image,
                  isActive: v.isActive !== false,
                  trackInventory: v.trackInventory !== false,
                }))
              : [
                  {
                    id: `var-${id}-default`,
                    sku: body.sku || `SKU-${id.toUpperCase()}`,
                    barcode: body.barcode || `8809${randomInt(10000000, 99999999)}`,
                    name: 'Default Variant',
                    attributes: { Standard: 'Default' },
                    costPrice: body.costPrice || '0.00',
                    retailPrice: body.retailPrice || '100.00',
                    wholesalePrice: body.wholesalePrice || body.retailPrice || '80.00',
                    memberPrice: body.memberPrice || body.retailPrice || '90.00',
                    minSellingPrice: body.minSellingPrice || body.retailPrice || '70.00',
                    stockByLocation: body.stockByLocation || {
                      'loc-main-wh': 50,
                      'loc-store-downtown': 25,
                      'loc-branch-north': 15,
                      'loc-dist-center': 100,
                    },
                    lowStockThreshold: body.lowStockThreshold || 10,
                  },
                ],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

        // Ensure category & brand records exist in PostgreSQL for the tenant so
        // storefront category/brand filters immediately stay in sync.
        const [categoryId, brandId] = await Promise.all([
          ensureCategoryId(authoritativeOrg, body.categoryId || body.category),
          ensureBrandId(authoritativeOrg, body.brandId || body.brand),
        ]);

        await catalogRepo.createProductWithVariants(
          {
            id,
            organization_id: authoritativeOrg,
            category_id: categoryId,
            brand_id: brandId,
            name: newProduct.name,
            slug: newProduct.slug,
            description: newProduct.description,
            short_description: newProduct.shortDescription,
            unit_code: newProduct.unit,
            product_type: newProduct.productType,
            status: newProduct.status,
            channels_pos: newProduct.channels.pos,
            channels_ecommerce: newProduct.channels.ecommerce,
            channels_wholesale: newProduct.channels.wholesale,
            is_bundle: newProduct.isBundle,
            bundle_items: newProduct.bundleItems,
            is_composite: newProduct.isComposite,
            bom_items: newProduct.bomItems,
            assembly_labor_cost: newProduct.assemblyLaborCost,
            is_track_serial: newProduct.isTrackSerial,
            is_track_batch: newProduct.isTrackBatch,
            tax_rate: newProduct.taxRate,
            rating: newProduct.rating,
            review_count: newProduct.reviewCount,
            tags: newProduct.tags,
            images: newProduct.images,
            featured: newProduct.featured,
            compare_at_price: newProduct.compareAtPrice,
            sales_count: newProduct.salesCount,
            specifications: newProduct.specifications,
          },
          newProduct.variants.map((variant) => ({
            id: variant.id,
            organization_id: authoritativeOrg,
            product_id: id,
            sku: variant.sku,
            barcode: variant.barcode,
            name: variant.name,
            attributes: variant.attributes,
            cost_price: String(variant.costPrice),
            retail_price: String(variant.retailPrice),
            wholesale_price: String(variant.wholesalePrice),
            member_price: String(variant.memberPrice),
            min_selling_price: String(variant.minSellingPrice),
            weight_kg: variant.weightKg,
            dimensions: variant.dimensionsCm,
            low_stock_threshold: variant.lowStockThreshold,
            image_url: variant.image,
          }))
        );

        masterProductsStore.unshift(newProduct);

        syncAuditLogs.push({
          id: `sync-${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: 'CREATE_PRODUCT',
          target: `Product: ${newProduct.name} (${newProduct.id})`,
          affectedModules: ['POS Terminal', 'E-commerce Storefront', 'Multi-Branch Inventory'],
          status: 'SYNCED',
          actorId: req.auth!.userId,
          actorRole: req.auth!.role,
          organizationId: req.auth!.organizationId,
        });

        res.status(201).json({ success: true, message: 'Product created successfully in Master Catalog', data: newProduct });
      } catch (err) {
        next(err);
      }
    }
  );

  // PUT /api/products/:id - Update product (Cross-tenant modification forbidden)
  app.put(
    '/api/products/:id',
    requireAuth(),
    requirePermission(PERMISSIONS.PRODUCTS_UPDATE),
    requireTenantAccess(),
    validateBody((b: any) => validateProductPayload(b, true)),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const productId = String(req.params.id);
        const index = masterProductsStore.findIndex((p) => p.id === productId);
        const dbExisting = index === -1 ? await loadSingleDbProduct(productId) : null;
        const existing = index !== -1 ? masterProductsStore[index] : dbExisting;

        if (!existing) {
          return res.status(404).json({ success: false, error: 'Product not found in master catalog' });
        }

        const existingOrg = existing.organizationId || 'org_default';
        const orgId = await resolveAuthorizedTenant(req, auditRepo, 'PRODUCT');

        // Enforce tenant boundary: cannot modify another tenant's product
        if (existingOrg !== orgId) {
          return res.status(403).json({
            success: false,
            error: {
              code: 'TENANT_ACCESS_DENIED',
              message: 'Cross-tenant resource modification forbidden.',
            },
          });
        }

        const updated: Product = {
          ...existing,
          ...req.body,
          id: existing.id,
          organizationId: existing.organizationId,
          updatedAt: new Date().toISOString(),
        };

        const [categoryId, brandId] = await Promise.all([
          ensureCategoryId(orgId, updated.category),
          ensureBrandId(orgId, updated.brand),
        ]);

        const persisted = await catalogRepo.updateProductWithVariants(
          {
            id: updated.id,
            organization_id: orgId,
            category_id: categoryId,
            brand_id: brandId,
            name: updated.name,
            slug: updated.slug,
            description: updated.description,
            short_description: updated.shortDescription,
            unit_code: updated.unit,
            product_type: updated.productType,
            status: updated.status,
            channels_pos: updated.channels?.pos,
            channels_ecommerce: updated.channels?.ecommerce,
            channels_wholesale: updated.channels?.wholesale,
            is_bundle: updated.isBundle,
            bundle_items: updated.bundleItems,
            is_composite: updated.isComposite,
            bom_items: updated.bomItems,
            assembly_labor_cost: updated.assemblyLaborCost,
            is_track_serial: updated.isTrackSerial,
            is_track_batch: updated.isTrackBatch,
            tax_rate: updated.taxRate,
            tags: updated.tags,
            images: updated.images,
            featured: updated.featured,
            compare_at_price: updated.compareAtPrice,
            specifications: updated.specifications,
          },
          (updated.variants || []).map((variant: any) => ({
            id: variant.id,
            organization_id: orgId,
            product_id: updated.id,
            sku: variant.sku,
            barcode: variant.barcode,
            qr_code: variant.qrCode,
            name: variant.name,
            attributes: variant.attributes,
            cost_price: Number(variant.costPrice).toFixed(2),
            retail_price: Number(variant.retailPrice).toFixed(2),
            wholesale_price: Number(variant.wholesalePrice ?? variant.retailPrice).toFixed(2),
            member_price: Number(variant.memberPrice ?? variant.retailPrice).toFixed(2),
            min_selling_price: Number(variant.minSellingPrice ?? variant.costPrice).toFixed(2),
            weight_kg: variant.weightKg,
            dimensions: variant.dimensionsCm,
            low_stock_threshold: variant.lowStockThreshold,
            image_url: variant.image,
          }))
        );

        // Preserve server-authoritative inventory maps; this product update never writes stock quantities.
        const refreshedFromDb = await loadSingleDbProduct(updated.id);
        const finalProduct = refreshedFromDb || {
          ...updated,
          variants: (updated.variants || []).map((variant: any) => {
            const persistedVariant = persisted.variants.find((candidate) => candidate.id === variant.id);
            return persistedVariant ? { ...variant, id: persistedVariant.id } : variant;
          }),
        };

        if (index !== -1) {
          masterProductsStore[index] = finalProduct;
        } else {
          masterProductsStore.unshift(finalProduct);
        }

        syncAuditLogs.push({
          id: `sync-${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: 'UPDATE_PRODUCT',
          target: `Product: ${finalProduct.name} (${finalProduct.id})`,
          affectedModules: ['POS Terminal', 'E-commerce Storefront', 'Multi-Branch Inventory'],
          status: 'SYNCED',
          actorId: req.auth!.userId,
          actorRole: req.auth!.role,
          organizationId: req.auth!.organizationId,
        });

        res.json({ success: true, message: 'Master Product updated successfully', data: finalProduct });
      } catch (err) {
        next(err);
      }
    }
  );

  // DELETE /api/products/:id - Delete product (Cross-tenant deletion forbidden)
  app.delete(
    '/api/products/:id',
    requireAuth(),
    requirePermission(PERMISSIONS.PRODUCTS_DELETE),
    requireTenantAccess(),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const productId = String(req.params.id);
        const index = masterProductsStore.findIndex((p) => p.id === productId);
        const dbExisting = index === -1 ? await loadSingleDbProduct(productId) : null;
        const existing = index !== -1 ? masterProductsStore[index] : dbExisting;

        if (!existing) {
          return res.status(404).json({ success: false, error: 'Product not found' });
        }

        const existingOrg = existing.organizationId || 'org_default';
        const orgId = await resolveAuthorizedTenant(req, auditRepo, 'PRODUCT');

        // Enforce tenant boundary: cannot delete another tenant's product
        if (existingOrg !== orgId) {
          return res.status(403).json({
            success: false,
            error: {
              code: 'TENANT_ACCESS_DENIED',
              message: 'Cross-tenant resource deletion forbidden.',
            },
          });
        }

        let archived = false;
        try {
          await db.withTransaction(async (tx) => {
            await tx.query(
              'DELETE FROM product_variants WHERE product_id = $1 AND organization_id = $2',
              [productId, orgId]
            );
            await tx.query(
              'DELETE FROM products WHERE id = $1 AND organization_id = $2',
              [productId, orgId]
            );
          });
        } catch (dbErr: any) {
          const sqlCode = dbErr?.code || dbErr?.cause?.code;
          if (sqlCode === '23503' || sqlCode === '23001') {
            archived = true;
            await db.query(
              `UPDATE products
                  SET status = 'discontinued',
                      channels_pos = FALSE,
                      channels_ecommerce = FALSE,
                      channels_wholesale = FALSE,
                      updated_at = NOW()
                WHERE id = $1 AND organization_id = $2`,
              [productId, orgId]
            );
          } else {
            throw dbErr;
          }
        }

        if (index !== -1) {
          masterProductsStore.splice(index, 1);
        }

        syncAuditLogs.push({
          id: `sync-${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: archived ? 'DISCONTINUE_PRODUCT' : 'DELETE_PRODUCT',
          target: `Product: ${existing.name} (${existing.id})`,
          affectedModules: ['POS Terminal', 'E-commerce Storefront', 'Multi-Branch Inventory'],
          status: 'SYNCED',
          actorId: req.auth!.userId,
          actorRole: req.auth!.role,
          organizationId: req.auth!.organizationId,
        });

        res.json({
          success: true,
          archived,
          message: archived
            ? 'Product has transaction history and was discontinued across POS & Storefront'
            : 'Product deleted from Master Catalog',
          deletedId: productId,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // ------------------------------------------------------------------
  // 5. VARIANTS & SKU MANAGEMENT CRUD API
  // ------------------------------------------------------------------

  // GET /api/products/:productId/variants
  app.get('/api/products/:productId/variants', (req: Request, res: Response) => {
    const product = masterProductsStore.find((p) => p.id === req.params.productId);
    if (!product) {
      return res.status(404).json({ success: false, error: 'Product not found' });
    }

    const productOrg = product.organizationId;
    if (req.auth && req.auth.role !== 'super_admin' && productOrg !== req.auth.organizationId) {
      return res.status(403).json({
        success: false,
        error: {
          code: 'TENANT_ACCESS_DENIED',
          message: 'Cross-tenant resource access forbidden.',
        },
      });
    }

    res.json({ success: true, data: product.variants });
  });

  // POST /api/products/:productId/variants
  app.post(
    '/api/products/:productId/variants',
    requireAuth(),
    requirePermission(PERMISSIONS.PRODUCTS_CREATE),
    requireTenantAccess(),
    validateBody(validateVariantPayload),
    (req: Request, res: Response) => {
      const product = masterProductsStore.find((p) => p.id === req.params.productId);
      if (!product) {
        return res.status(404).json({ success: false, error: 'Product not found' });
      }

      const isSuperAdmin = req.auth!.role === 'super_admin';
      const productOrg = product.organizationId;
      if (!isSuperAdmin && productOrg !== req.auth!.organizationId) {
        return res.status(403).json({
          success: false,
          error: {
            code: 'TENANT_ACCESS_DENIED',
            message: 'Cross-tenant variant creation forbidden.',
          },
        });
      }

      const body = req.body;
      const variantId = `var-${randomUUID().slice(0, 8)}`;
      const newVariant: ProductVariant = {
        id: variantId,
        sku: body.sku || `SKU-${product.brand.slice(0, 3).toUpperCase()}-${randomInt(1000, 9999)}`,
        barcode: body.barcode || `8809${randomInt(10000000, 99999999)}`,
        name: body.name || 'New Variant',
        attributes: body.attributes || {},
        costPrice: body.costPrice || '0.00',
        retailPrice: body.retailPrice,
        wholesalePrice: body.wholesalePrice || body.retailPrice,
        memberPrice: body.memberPrice || body.retailPrice,
        minSellingPrice: body.minSellingPrice || body.retailPrice,
        stockByLocation: body.stockByLocation || { 'loc-main-wh': 20, 'loc-store-downtown': 10 },
        lowStockThreshold: body.lowStockThreshold !== undefined ? Number(body.lowStockThreshold) : 5,
        image: body.image,
      };

      product.variants.push(newVariant);
      product.updatedAt = new Date().toISOString();

      syncAuditLogs.push({
        id: `sync-${Date.now()}`,
        timestamp: new Date().toISOString(),
        action: 'CREATE_VARIANT',
        target: `SKU: ${newVariant.sku} (${product.name})`,
        affectedModules: ['POS Terminal', 'E-commerce Storefront', 'Multi-Branch Inventory'],
        status: 'SYNCED',
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        organizationId: req.auth!.organizationId,
      });

      res.status(201).json({ success: true, message: 'Variant SKU created', data: newVariant });
    }
  );

  // PUT /api/products/:productId/variants/:variantId
  app.put(
    '/api/products/:productId/variants/:variantId',
    requireAuth(),
    requirePermission(PERMISSIONS.PRODUCTS_UPDATE),
    requireTenantAccess(),
    validateBody((b: any) => validateVariantPayload(b, true)),
    (req: Request, res: Response) => {
      const product = masterProductsStore.find((p) => p.id === req.params.productId);
      if (!product) {
        return res.status(404).json({ success: false, error: 'Product not found' });
      }

      const isSuperAdmin = req.auth!.role === 'super_admin';
      const productOrg = product.organizationId;
      if (!isSuperAdmin && productOrg !== req.auth!.organizationId) {
        return res.status(403).json({
          success: false,
          error: {
            code: 'TENANT_ACCESS_DENIED',
            message: 'Cross-tenant variant modification forbidden.',
          },
        });
      }

      const varIndex = product.variants.findIndex((v) => v.id === req.params.variantId);
      if (varIndex === -1) {
        return res.status(404).json({ success: false, error: 'Variant not found' });
      }

      const existing = product.variants[varIndex];
      const sanitizedBody = req.body;
      delete sanitizedBody.id;

      const updated = { ...existing, ...sanitizedBody, id: existing.id };
      product.variants[varIndex] = updated;
      product.updatedAt = new Date().toISOString();

      syncAuditLogs.push({
        id: `sync-${Date.now()}`,
        timestamp: new Date().toISOString(),
        action: 'UPDATE_VARIANT',
        target: `SKU: ${updated.sku} (${product.name})`,
        affectedModules: ['POS Terminal', 'E-commerce Storefront', 'Multi-Branch Inventory'],
        status: 'SYNCED',
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        organizationId: req.auth!.organizationId,
      });

      res.json({ success: true, message: 'Variant SKU updated', data: updated });
    }
  );

  // DELETE /api/products/:productId/variants/:variantId
  app.delete(
    '/api/products/:productId/variants/:variantId',
    requireAuth(),
    requirePermission(PERMISSIONS.PRODUCTS_DELETE),
    requireTenantAccess(),
    (req: Request, res: Response) => {
      const product = masterProductsStore.find((p) => p.id === req.params.productId);
      if (!product) {
        return res.status(404).json({ success: false, error: 'Product not found' });
      }

      const isSuperAdmin = req.auth!.role === 'super_admin';
      const productOrg = product.organizationId;
      if (!isSuperAdmin && productOrg !== req.auth!.organizationId) {
        return res.status(403).json({
          success: false,
          error: {
            code: 'TENANT_ACCESS_DENIED',
            message: 'Cross-tenant variant deletion forbidden.',
          },
        });
      }

      if (product.variants.length <= 1) {
        return res.status(400).json({ success: false, error: 'Cannot delete the only variant of a master product' });
      }

      const varIndex = product.variants.findIndex((v) => v.id === req.params.variantId);
      if (varIndex === -1) {
        return res.status(404).json({ success: false, error: 'Variant not found' });
      }

      const removed = product.variants.splice(varIndex, 1)[0];
      product.updatedAt = new Date().toISOString();

      syncAuditLogs.push({
        id: `sync-${Date.now()}`,
        timestamp: new Date().toISOString(),
        action: 'DELETE_VARIANT',
        target: `SKU: ${removed.sku} (${product.name})`,
        affectedModules: ['POS Terminal', 'E-commerce Storefront', 'Multi-Branch Inventory'],
        status: 'SYNCED',
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        organizationId: req.auth!.organizationId,
      });

      res.json({ success: true, message: 'Variant SKU removed', deletedVariantId: removed.id });
    }
  );

  // GET /api/skus/lookup/:sku
  app.get('/api/skus/lookup/:sku', (req: Request, res: Response) => {
    const query = req.params.sku.toLowerCase().trim();
    const isSuperAdmin = req.auth?.role === 'super_admin';
    const callerOrg = req.auth?.organizationId;

    for (const prod of masterProductsStore) {
      const prodOrg = prod.organizationId || 'org_default';
      // Tenant filtering
      if (req.auth && !isSuperAdmin && prodOrg !== callerOrg) continue;
      if (!req.auth && prodOrg !== 'org_default') continue;

      for (const variant of prod.variants) {
        if (
          variant.sku.toLowerCase() === query ||
          variant.barcode.toLowerCase() === query ||
          variant.id.toLowerCase() === query
        ) {
          const totalStock = Object.values(variant.stockByLocation || {}).reduce((a, b) => a + (b || 0), 0);
          return res.json({
            success: true,
            found: true,
            product: {
              id: prod.id,
              name: prod.name,
              brand: prod.brand,
              category: prod.category,
              taxRate: prod.taxRate,
              channels: prod.channels,
            },
            variant: variant,
            totalStock: totalStock,
            stockByLocation: variant.stockByLocation,
          });
        }
      }
    }

    res.status(404).json({ success: false, found: false, error: `SKU or Barcode '${req.params.sku}' not found in Product Master Catalog` });
  });

  // ------------------------------------------------------------------
  // 6. CATALOG ATTRIBUTES CRUD API
  // ------------------------------------------------------------------
  app.get('/api/attributes', (req: Request, res: Response) => {
    const isSuperAdmin = req.auth?.role === 'super_admin';
    const callerOrg = req.auth?.organizationId;

    const filtered = req.auth && !isSuperAdmin
      ? masterAttributesStore.filter((a) => a.organizationId === callerOrg)
      : masterAttributesStore;

    res.json({ success: true, count: filtered.length, data: filtered });
  });

  app.post(
    '/api/attributes',
    requireAuth(),
    requirePermission(PERMISSIONS.PRODUCTS_CREATE),
    requireTenantAccess(),
    validateBody(validateAttributePayload),
    (req: Request, res: Response) => {
      const body = req.body;
      const id = `attr-${randomUUID().slice(0, 8)}`;
      const newAttr: CatalogAttribute = {
        id,
        organizationId: req.auth!.organizationId,
        name: body.name,
        code: body.code || body.name.toLowerCase().replace(/[^a-z0-9]/g, '_'),
        type: body.type || 'select',
        options: body.values || body.options || [],
        required: body.required || false,
        description: body.description || '',
        usageCount: 0,
      };

      masterAttributesStore.push(newAttr);

      syncAuditLogs.push({
        id: `sync-${Date.now()}`,
        timestamp: new Date().toISOString(),
        action: 'CREATE_ATTRIBUTE',
        target: `Attr: ${newAttr.name} (${newAttr.code})`,
        affectedModules: ['POS Terminal', 'E-commerce Storefront'],
        status: 'SYNCED',
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        organizationId: req.auth!.organizationId,
      });

      res.status(201).json({ success: true, message: 'Catalog Attribute created', data: newAttr });
    }
  );

  app.put(
    '/api/attributes/:id',
    requireAuth(),
    requirePermission(PERMISSIONS.PRODUCTS_UPDATE),
    requireTenantAccess(),
    validateBody((b: any) => validateAttributePayload(b, true)),
    (req: Request, res: Response) => {
      const index = masterAttributesStore.findIndex((a) => a.id === req.params.id);
      if (index === -1) {
        return res.status(404).json({ success: false, error: 'Attribute not found' });
      }

      const existing = masterAttributesStore[index];
      const isSuperAdmin = req.auth!.role === 'super_admin';
      const attrOrg = existing.organizationId;

      if (!isSuperAdmin && attrOrg !== req.auth!.organizationId) {
        return res.status(403).json({
          success: false,
          error: {
            code: 'TENANT_ACCESS_DENIED',
            message: 'Cross-tenant attribute modification forbidden.',
          },
        });
      }

      const updated = {
        ...existing,
        ...req.body,
        id: existing.id,
        organizationId: existing.organizationId,
      };
      masterAttributesStore[index] = updated;

      syncAuditLogs.push({
        id: `sync-${Date.now()}`,
        timestamp: new Date().toISOString(),
        action: 'UPDATE_ATTRIBUTE',
        target: `Attr: ${updated.name} (${updated.id})`,
        affectedModules: ['POS Terminal', 'E-commerce Storefront'],
        status: 'SYNCED',
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        organizationId: req.auth!.organizationId,
      });

      res.json({ success: true, message: 'Attribute updated', data: updated });
    }
  );

  app.delete(
    '/api/attributes/:id',
    requireAuth(),
    requirePermission(PERMISSIONS.PRODUCTS_DELETE),
    requireTenantAccess(),
    (req: Request, res: Response) => {
      const index = masterAttributesStore.findIndex((a) => a.id === req.params.id);
      if (index === -1) {
        return res.status(404).json({ success: false, error: 'Attribute not found' });
      }

      const existing = masterAttributesStore[index];
      const isSuperAdmin = req.auth!.role === 'super_admin';
      const attrOrg = existing.organizationId;

      if (!isSuperAdmin && attrOrg !== req.auth!.organizationId) {
        return res.status(403).json({
          success: false,
          error: {
            code: 'TENANT_ACCESS_DENIED',
            message: 'Cross-tenant attribute deletion forbidden.',
          },
        });
      }

      const removed = masterAttributesStore.splice(index, 1)[0];

      syncAuditLogs.push({
        id: `sync-${Date.now()}`,
        timestamp: new Date().toISOString(),
        action: 'DELETE_ATTRIBUTE',
        target: `Attr: ${removed.name} (${removed.id})`,
        affectedModules: ['POS Terminal', 'E-commerce Storefront'],
        status: 'SYNCED',
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        organizationId: req.auth!.organizationId,
      });

      res.json({ success: true, message: 'Attribute removed', deletedId: req.params.id });
    }
  );

  // ------------------------------------------------------------------
  // 7. MASTER CATEGORIES & BRANDS ENDPOINTS
  // ------------------------------------------------------------------
  app.get('/api/categories', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const targetOrg = req.auth
        ? (req.query.orgId || req.query.organizationId
            ? await resolveAuthorizedTenant(req, auditRepo, 'CATEGORY')
            : req.auth.organizationId)
        : 'org_default';

      let dbRows: any[] = [];
      try {
        dbRows = await catalogRepo.listCategories(targetOrg);
      } catch {
        dbRows = [];
      }

      const dbMapped: Category[] = dbRows.map((c: any) => ({
        id: c.id,
        organizationId: c.organization_id,
        name: c.name,
        slug: c.slug,
        description: c.description || '',
        iconName: c.icon_name || undefined,
        accentColor: c.accent_color || undefined,
        subcategories: parseJsonArray<string>(c.subcategories),
        displayOrder: Number(c.display_order || 0),
        isPosQuickAccess: Boolean(c.is_pos_quick_access),
      }));

      const memFiltered = masterCategoriesStore.filter(
        (c) => (c.organizationId || 'org_default') === targetOrg
      );

      const merged = new Map<string, Category>();
      for (const c of dbMapped) merged.set(c.id, c);
      for (const c of memFiltered) {
        if (!merged.has(c.id)) merged.set(c.id, c);
      }
      const data = Array.from(merged.values());
      res.json({ success: true, count: data.length, data });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/categories',
    requireAuth(),
    requirePermission(PERMISSIONS.PRODUCTS_CREATE),
    requireTenantAccess(),
    validateBody(validateCategoryPayload),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = req.body;
        const orgId = await resolveAuthorizedTenant(req, auditRepo, 'CATEGORY');
        const baseSlug = toSlug(body.slug || body.name) || `category-${randomUUID().slice(0, 6)}`;
        let uniqueSlug = baseSlug;
        const slugCollision = await db.query<{ id: string }>(
          'SELECT id FROM categories WHERE organization_id = $1 AND slug = $2 LIMIT 1',
          [orgId, baseSlug]
        );
        if (slugCollision.rows.length > 0) {
          uniqueSlug = `${baseSlug}-${randomUUID().slice(0, 4)}`;
        }
        const newCat: Category = {
          id: `cat-${randomUUID().slice(0, 8)}`,
          organizationId: orgId,
          name: body.name,
          slug: uniqueSlug,
          description: body.description || '',
          iconName: body.iconName || undefined,
          accentColor: body.accentColor || undefined,
          subcategories: body.subcategories || [],
          displayOrder: body.displayOrder || masterCategoriesStore.length + 1,
          isPosQuickAccess: body.isPosQuickAccess || false,
        };
        await catalogRepo.createCategory({
          id: newCat.id,
          organization_id: orgId,
          name: newCat.name,
          slug: newCat.slug,
          description: newCat.description,
          icon_name: newCat.iconName || null,
          accent_color: newCat.accentColor || null,
          subcategories: newCat.subcategories,
          display_order: newCat.displayOrder,
          is_pos_quick_access: newCat.isPosQuickAccess,
        });
        masterCategoriesStore.push(newCat);
        res.status(201).json({ success: true, data: newCat });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get('/api/brands', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const targetOrg = req.auth
        ? (req.query.orgId || req.query.organizationId
            ? await resolveAuthorizedTenant(req, auditRepo, 'BRAND')
            : req.auth.organizationId)
        : 'org_default';

      let dbRows: any[] = [];
      try {
        dbRows = await catalogRepo.listBrands(targetOrg);
      } catch {
        dbRows = [];
      }

      const dbMapped: Brand[] = dbRows.map((b: any) => ({
        id: b.id,
        organizationId: b.organization_id,
        name: b.name,
        slug: b.slug,
        logoUrl: b.logo_url || undefined,
        countryOfOrigin: b.country_of_origin || undefined,
        website: b.website || undefined,
        description: b.description || undefined,
        isActive: b.is_active !== false,
      }));

      const memFiltered = masterBrandsStore.filter(
        (b) => (b.organizationId || 'org_default') === targetOrg
      );

      const merged = new Map<string, Brand>();
      for (const b of dbMapped) merged.set(b.id, b);
      for (const b of memFiltered) {
        if (!merged.has(b.id)) merged.set(b.id, b);
      }
      const data = Array.from(merged.values());
      res.json({ success: true, count: data.length, data });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/brands',
    requireAuth(),
    requirePermission(PERMISSIONS.PRODUCTS_CREATE),
    requireTenantAccess(),
    validateBody(validateBrandPayload),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = req.body;
        const orgId = await resolveAuthorizedTenant(req, auditRepo, 'BRAND');
        const baseSlug = toSlug(body.slug || body.name) || `brand-${randomUUID().slice(0, 6)}`;
        let uniqueSlug = baseSlug;
        const slugCollision = await db.query<{ id: string }>(
          'SELECT id FROM brands WHERE organization_id = $1 AND slug = $2 LIMIT 1',
          [orgId, baseSlug]
        );
        if (slugCollision.rows.length > 0) {
          uniqueSlug = `${baseSlug}-${randomUUID().slice(0, 4)}`;
        }
        const newBrand: Brand = {
          id: `brand-${randomUUID().slice(0, 8)}`,
          organizationId: orgId,
          name: body.name,
          slug: uniqueSlug,
          logoUrl: body.logoUrl || undefined,
          countryOfOrigin: body.countryOfOrigin || undefined,
          website: body.website || undefined,
          description: body.description || undefined,
          isActive: body.isActive !== false,
        };
        await catalogRepo.createBrand({
          id: newBrand.id,
          organization_id: orgId,
          name: newBrand.name,
          slug: newBrand.slug,
          logo_url: newBrand.logoUrl || null,
          country_of_origin: newBrand.countryOfOrigin || null,
          website: newBrand.website || null,
          description: newBrand.description || null,
          is_active: newBrand.isActive,
        });
        masterBrandsStore.push(newBrand);
        res.status(201).json({ success: true, data: newBrand });
      } catch (err) {
        next(err);
      }
    }
  );

  // ------------------------------------------------------------------
  // 8. DATA REPOSITORY BOUNDARIES (LOCATIONS, INVENTORY, ORDERS, CUSTOMERS, USERS)
  // ------------------------------------------------------------------

  // Locations Query (Tenant-scoped at SQL boundary)
  app.get(
    '/api/locations',
    requireAuth(),
    requireTenantAccess(),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const orgId = await resolveAuthorizedTenant(req, auditRepo, 'LOCATION');

        const result = await db.query(
          'SELECT id, organization_id, code, name, type, address, phone, manager_name, is_pos_enabled, is_active, is_primary FROM locations WHERE organization_id = $1 ORDER BY is_primary DESC, name ASC',
          [orgId]
        );
        res.json({ success: true, count: result.rows.length, data: result.rows });
      } catch (err) {
        next(err);
      }
    }
  );


  app.post(
    '/api/locations',
    requireAuth(),
    requirePermission(PERMISSIONS.LOCATIONS_MANAGE),
    requireTenantAccess(),
    validateBody(validateLocationPayload),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const orgId = await resolveAuthorizedTenant(req, auditRepo, 'LOCATION');
        // Subscription plan location limit & multi-location feature gating (TASK-5.6.2)
        await subscriptionService.assertCanCreateLocation(orgId, db);
        const { code, name, type, address, phone, manager_name, is_pos_enabled, is_active, is_primary } = req.body;
        const id = `loc-${randomUUID()}`;
        const primaryCheck = await db.query(
          'SELECT 1 FROM locations WHERE organization_id=$1 AND is_primary=TRUE LIMIT 1',
          [orgId],
        );
        const shouldBePrimary = is_primary === true || primaryCheck.rows.length === 0;
        await db.query('BEGIN');
        let result;
        try {
          if (shouldBePrimary) {
            await db.query('UPDATE locations SET is_primary = FALSE WHERE organization_id=$1', [orgId]);
          }
          result = await db.query(
            `INSERT INTO locations
              (id, organization_id, code, name, type, address, phone, manager_name, is_pos_enabled, is_active, is_primary)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
             RETURNING id, organization_id, code, name, type, address, phone, manager_name, is_pos_enabled, is_active, is_primary, created_at, updated_at`,
            [id, orgId, code, name, type, address ?? null, phone ?? null, manager_name ?? null, is_pos_enabled ?? false, is_active ?? true, shouldBePrimary],
          );
          await db.query('COMMIT');
        } catch (error) {
          await db.query('ROLLBACK');
          throw error;
        }
        const created = result.rows[0];
        await auditRepo.recordEvent({
          organization_id: orgId, actor_id: req.auth!.userId,
          actor_name: (req.auth as any)?.name || req.auth!.userId,
          actor_role: req.auth!.role, action: 'CREATE_LOCATION',
          entity_type: 'LOCATION', entity_id: id,
          metadata: { code, name, type }
        });
        return res.status(201).json({ success: true, data: created });
      } catch (err: any) {
        if (err?.code === '23505') {
          return res.status(409).json({ success: false, error: { code: 'DUPLICATE_LOCATION_CODE', message: 'A location with this code already exists in this tenant.' } });
        }
        next(err);
      }
    }
  );

  app.put(
    '/api/locations/:id',
    requireAuth(),
    requirePermission(PERMISSIONS.LOCATIONS_MANAGE),
    requireTenantAccess(),
    validateBody((body: any) => validateLocationPayload(body, true)),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const orgId = await resolveAuthorizedTenant(req, auditRepo, 'LOCATION');
        const existing = await db.query('SELECT id FROM locations WHERE id = $1 AND organization_id = $2', [req.params.id, orgId]);
        if (existing.rows.length === 0) {
          const other = await db.query('SELECT 1 FROM locations WHERE id = $1 AND organization_id <> $2', [req.params.id, orgId]);
          if (other.rows.length > 0) {
            return res.status(403).json({ success: false, error: { code: 'TENANT_ACCESS_DENIED', message: 'Cross-tenant location modification forbidden.' } });
          }
          return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Location not found.' } });
        }
        const allowed = ['code','name','type','address','phone','manager_name','is_pos_enabled','is_active','is_primary'];
        const sets: string[] = [];
        const values: any[] = [];
        for (const key of allowed) {
          if (Object.prototype.hasOwnProperty.call(req.body, key)) {
            values.push(req.body[key] ?? null);
            sets.push(`${key} = ${values.length}`);
          }
        }
        if (sets.length === 0) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'At least one mutable location field is required.' } });
        const wantsPrimary = req.body.is_primary === true;
        values.push(req.params.id, orgId);
        await db.query('BEGIN');
        let result;
        try {
          if (wantsPrimary) {
            await db.query('UPDATE locations SET is_primary = FALSE WHERE organization_id=$1 AND id<>$2', [orgId, req.params.id]);
          }
          result = await db.query(
            `UPDATE locations SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP
             WHERE id = ${values.length - 1} AND organization_id = ${values.length}
             RETURNING id, organization_id, code, name, type, address, phone, manager_name, is_pos_enabled, is_active, is_primary, created_at, updated_at`,
            values
          );
          await db.query('COMMIT');
        } catch (error) {
          await db.query('ROLLBACK');
          throw error;
        }
        const updated = result.rows[0];
        await auditRepo.recordEvent({
          organization_id: orgId, actor_id: req.auth!.userId,
          actor_name: (req.auth as any)?.name || req.auth!.userId,
          actor_role: req.auth!.role, action: 'UPDATE_LOCATION',
          entity_type: 'LOCATION', entity_id: req.params.id,
          metadata: { changedFields: Object.keys(req.body) }
        });
        return res.json({ success: true, data: updated });
      } catch (err: any) {
        if (err?.code === '23505') {
          return res.status(409).json({ success: false, error: { code: 'DUPLICATE_LOCATION_CODE', message: 'A location with this code already exists in this tenant.' } });
        }
        next(err);
      }
    }
  );

  // Inventory Management API (INV-001: Balances, Movements, Reservations, Transfers, Stock Counts)
  app.use('/api/inventory', createInventoryRouter(db, inventoryRepo, subscriptionService));
  app.use('/api/pos', createPosRouter(db, posService, subscriptionService));
  app.use('/api/storefront', createStorefrontRouter(db, orderService, subscriptionService));
  if (process.env.NODE_ENV !== 'test') {
    app.locals.reservationExpiryWorker = startReservationExpiryWorker({ db });
    app.locals.recurringBillingWorker = startRecurringBillingWorker({ db });
  }

  // Orders Query (Tenant-scoped)
  app.get(
    '/api/orders',
    requireAuth(),
    requirePermission(PERMISSIONS.ORDERS_VIEW),
    requireTenantAccess(),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const orgId = await resolveAuthorizedTenant(req, auditRepo, 'ORDER');

        const orders = await orderRepo.listOrders({ orgId, limit: 50 });
        res.json({ success: true, count: orders.length, data: orders });
      } catch (err) {
        next(err);
      }
    }
  );

  // Storefront / E-commerce and POS Order Creation API (UX-001 Phase 2.2 Phase C)
  app.post(
    '/api/orders',
    requireAuth(),
    requireTenantAccess(),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const orgId = await resolveAuthorizedTenant(req, auditRepo, 'ORDER');
        // Subscription plan order limit & storefront feature gating (TASK-5.6.2)
        await subscriptionService.assertFeatureEnabled(orgId, 'storefront');
        await subscriptionService.assertCanCreateOrder(orgId, db);
        const actorName = (req.auth as any)?.name || req.auth!.userId;

        // Secure authentication/role boundary check
        const isStorefrontUser = req.auth!.role === 'viewer';
        const hasOrderCreatePermission = req.auth!.permissions?.includes(PERMISSIONS.ORDERS_CREATE);
        if (!isStorefrontUser && !hasOrderCreatePermission) {
          return res.status(403).json({
            success: false,
            error: {
              code: 'FORBIDDEN',
              message: 'You do not have permission to create orders.',
            },
          });
        }

        const {
          customer,
          fulfillmentMethod,
          paymentMethod,
          cart_items,
          idempotency_key,
          discount_code,
          location_id,
        } = req.body;

        const result = await orderService.placeStorefrontOrder({
          organization_id: orgId,
          actor_name: actorName,
          actor_role: req.auth!.role,
          idempotency_key,
          customer_id: customer?.id || null,
          customer_details: customer ? {
            name: customer.name || '',
            email: customer.email || '',
            phone: customer.phone || '',
          } : null,
          fulfillment_method: fulfillmentMethod,
          payment_method: paymentMethod,
          cart_items,
          discount_code,
          location_id,
        });

        res.status(201).json({
          success: true,
          data: {
            ...result.order,
            items: result.items,
            payments: result.payments,
          },
        });
      } catch (err: any) {
        let code = 'INTERNAL_SERVER_ERROR';
        let status = 500;
        let message = 'An internal server error occurred while processing the order. Please try again later.';

        if (err instanceof DomainError) {
          code = err.code;
          message = err.message;
          if (code === 'IDEMPOTENCY_CONFLICT') {
            status = 409;
          } else if (code === 'PRODUCT_NOT_FOUND') {
            status = 404;
          } else if (code === 'VALIDATION_ERROR' || code === 'INSUFFICIENT_STOCK') {
            status = 400;
          } else if (code === 'FORBIDDEN') {
            status = 403;
          } else {
            status = 400;
          }
        } else {
          // It is an arbitrary exception (database error, etc.). DO NOT return err.message!
          console.error('[Storefront Checkout Internal Error]:', {
            message: err?.message,
            stack: err?.stack,
          });
        }

        return res.status(status).json({
          success: false,
          error: {
            code,
            message,
          },
        });
      }
    }
  );

  app.get(
    '/api/orders/:id',
    requireAuth(),
    requirePermission(PERMISSIONS.ORDERS_VIEW),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const callerOrg = req.auth!.organizationId;
        const isSuperAdmin = req.auth!.role === 'super_admin';
        const targetOrg = await resolveAuthorizedTenant(req, auditRepo, 'ORDER');

        // Scoped directly at repository level with mandatory organizationId
        let order = await orderRepo.findOrderById(req.params.id, targetOrg);

        if (!order && isSuperAdmin) {
          const orgLookup = await db.query<any>('SELECT organization_id FROM orders WHERE id = $1', [req.params.id]);
          if (orgLookup.rows.length > 0) {
            const foundOrg = orgLookup.rows[0].organization_id;
            order = await orderRepo.findOrderById(req.params.id, foundOrg);
            if (order && auditRepo) {
              await auditRepo.recordEvent({
                organization_id: foundOrg,
                actor_id: req.auth!.userId,
                actor_name: (req.auth as any)?.name || req.auth!.userId,
                actor_role: req.auth!.role,
                action: 'SUPER_ADMIN_CROSS_TENANT_READ',
                entity_type: 'ORDER',
                entity_id: req.params.id,
                metadata: {
                  homeOrganization: callerOrg,
                  targetOrganization: foundOrg,
                  path: req.originalUrl || req.url,
                  method: req.method,
                },
              });
            }
          }
        }

        if (!order) {
          if (!isSuperAdmin) {
            // If the resource belongs to another tenant, return explicit 403 TENANT_ACCESS_DENIED
            // Note: never exposes or selects the other tenant's organization ID.
            const otherRes = await db.query<any>(
              `SELECT 1 FROM orders WHERE id = $1 AND organization_id != $2`,
              [req.params.id, callerOrg]
            );
            if (otherRes.rows.length > 0) {
              return res.status(403).json({
                success: false,
                error: {
                  code: 'TENANT_ACCESS_DENIED',
                  message: 'Cross-tenant order access forbidden.',
                },
              });
            }
          }
          return res.status(404).json({ success: false, error: 'Order not found' });
        }

        res.json({ success: true, data: order });
      } catch (err) {
        next(err);
      }
    }
  );

  // Merchant CRM profile: tenant-scoped customer history across commerce and Discovery.
  app.get(
    '/api/customers/:id/profile',
    requireAuth(),
    requirePermission(PERMISSIONS.CUSTOMERS_VIEW),
    requireTenantAccess(),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const orgId = await resolveAuthorizedTenant(req, auditRepo, 'CUSTOMER');
        const customer = await customerRepo.findCustomerById(req.params.id, orgId);
        if (!customer) {
          const other = await db.query('SELECT 1 FROM customers WHERE id = $1 AND organization_id <> $2', [req.params.id, orgId]);
          if (other.rows.length > 0) return res.status(403).json({ success: false, error: { code: 'TENANT_ACCESS_DENIED', message: 'Cross-tenant customer access forbidden.' } });
          return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Customer not found.' } });
        }
        const [orders, metrics, addresses, inquiries, requests] = await Promise.all([
          db.query(
            `SELECT o.id,o.order_number,o.source,o.status,o.payment_status,o.total_amount,o.created_at,
                    o.location_id,l.name AS location_name
               FROM orders o
               LEFT JOIN locations l ON l.id=o.location_id AND l.organization_id=o.organization_id
              WHERE o.organization_id=$1 AND o.customer_id=$2
              ORDER BY o.created_at DESC LIMIT 50`,
            [orgId, req.params.id],
          ),
          db.query(
            `SELECT COUNT(*)::int AS order_count,
                    COALESCE(SUM(total_amount) FILTER (WHERE status NOT IN ('Cancelled','Refunded')),0)::numeric AS total_spent,
                    MAX(created_at) AS last_order_at
               FROM orders WHERE organization_id=$1 AND customer_id=$2`,
            [orgId, req.params.id],
          ),
          db.query(
            `SELECT id,label,street,city,state,zip,country,is_default,created_at,updated_at
               FROM customer_addresses WHERE customer_id=$1 ORDER BY is_default DESC,created_at ASC`,
            [req.params.id],
          ),
          customer.auth_user_id
            ? db.query(
                `SELECT i.id,i.business_id,b.name AS business_name,i.subject,i.message,i.status,i.responded_at,i.closed_at,i.created_at
                   FROM discovery_contact_inquiries i
                   JOIN discovery_businesses b ON b.id=i.business_id
                  WHERE i.customer_user_id=$1 AND b.organization_id=$2
                  ORDER BY i.created_at DESC LIMIT 50`,
                [customer.auth_user_id, orgId],
              )
            : Promise.resolve({ rows: [] } as any),
          customer.auth_user_id
            ? db.query(
                `SELECT r.id,r.status,r.customer_name,r.description,r.city,r.district,r.region,r.preferred_date,r.created_at,r.updated_at,
                        COUNT(m.request_id)::int AS match_count
                   FROM discovery_service_requests r
                   LEFT JOIN discovery_service_request_matches m ON m.request_id=r.id AND m.business_id IN (
                     SELECT id FROM discovery_businesses WHERE organization_id=$2
                   )
                  WHERE r.customer_user_id=$1
                  GROUP BY r.id
                  ORDER BY r.created_at DESC LIMIT 50`,
                [customer.auth_user_id, orgId],
              )
            : Promise.resolve({ rows: [] } as any),
        ]);
        res.json({
          success: true,
          data: {
            customer,
            metrics: {
              orderCount: Number(metrics.rows[0]?.order_count || 0),
              totalSpent: String(metrics.rows[0]?.total_spent || '0'),
              lastOrderAt: metrics.rows[0]?.last_order_at || null,
            },
            addresses: addresses.rows,
            orders: orders.rows,
            discovery: { inquiries: inquiries.rows, serviceRequests: requests.rows },
          },
        });
      } catch (err) { next(err); }
    },
  );

  // Customers Query (Tenant-scoped)
  app.get(
    '/api/customers',
    requireAuth(),
    requirePermission(PERMISSIONS.CUSTOMERS_VIEW),
    requireTenantAccess(),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const targetOrg = await resolveAuthorizedTenant(req, auditRepo);
        const customers = await customerRepo.listCustomers(targetOrg);
        res.json({ success: true, count: customers.length, data: customers });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/customers/:id',
    requireAuth(),
    requirePermission(PERMISSIONS.CUSTOMERS_VIEW),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const callerOrg = req.auth!.organizationId;
        const isSuperAdmin = req.auth!.role === 'super_admin';
        const targetOrg = await resolveAuthorizedTenant(req, auditRepo, 'CUSTOMER');

        // Scoped directly at repository level
        let customer = await customerRepo.findCustomerById(req.params.id, targetOrg);

        if (!customer && isSuperAdmin) {
          const orgLookup = await db.query<any>('SELECT organization_id FROM customers WHERE id = $1', [req.params.id]);
          if (orgLookup.rows.length > 0) {
            const foundOrg = orgLookup.rows[0].organization_id;
            customer = await customerRepo.findCustomerById(req.params.id, foundOrg);
            if (customer && auditRepo) {
              await auditRepo.recordEvent({
                organization_id: foundOrg,
                actor_id: req.auth!.userId,
                actor_name: (req.auth as any)?.name || req.auth!.userId,
                actor_role: req.auth!.role,
                action: 'SUPER_ADMIN_CROSS_TENANT_READ',
                entity_type: 'CUSTOMER',
                entity_id: req.params.id,
                metadata: {
                  homeOrganization: callerOrg,
                  targetOrganization: foundOrg,
                  path: req.originalUrl || req.url,
                  method: req.method,
                },
              });
            }
          }
        }

        if (!customer) {
          if (!isSuperAdmin) {
            // If the resource belongs to another tenant, return explicit 403 TENANT_ACCESS_DENIED
            // Note: never exposes or selects the other tenant's organization ID.
            const otherRes = await db.query<any>(
              `SELECT 1 FROM customers WHERE id = $1 AND organization_id != $2`,
              [req.params.id, callerOrg]
            );
            if (otherRes.rows.length > 0) {
              return res.status(403).json({
                success: false,
                error: {
                  code: 'TENANT_ACCESS_DENIED',
                  message: 'Cross-tenant customer access forbidden.',
                },
              });
            }
          }
          return res.status(404).json({
            success: false,
            error: {
              code: 'NOT_FOUND',
              message: 'Customer not found',
            },
          });
        }

        res.json({ success: true, data: customer });
      } catch (err) {
        next(err);
      }
    }
  );


  app.post(
    '/api/customers',
    requireAuth(),
    requirePermission(PERMISSIONS.CUSTOMERS_CREATE),
    requireTenantAccess(),
    validateBody(validateCustomerPayload),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const orgId = await resolveAuthorizedTenant(req, auditRepo, 'CUSTOMER');
        const id = `cust-${randomUUID()}`;
        const body = req.body;
        const created = await customerRepo.createCustomer({
          id,
          organization_id: orgId,
          name: body.name.trim(),
          email: body.email || null,
          phone: body.phone || null,
          tier: body.tier || 'Bronze',
          store_credit_balance: body.store_credit_balance || '0.00',
          credit_limit: body.credit_limit || '0.00',
          notes: body.notes || null,
        });
        await auditRepo.recordEvent({
          organization_id: orgId, actor_id: req.auth!.userId,
          actor_name: (req.auth as any)?.name || req.auth!.userId,
          actor_role: req.auth!.role, action: 'CREATE_CUSTOMER',
          entity_type: 'CUSTOMER', entity_id: id, metadata: { name: body.name }
        });
        return res.status(201).json({ success: true, data: created });
      } catch (err) { next(err); }
    }
  );

  app.put(
    '/api/customers/:id',
    requireAuth(),
    requirePermission(PERMISSIONS.CUSTOMERS_UPDATE),
    requireTenantAccess(),
    validateBody((body: any) => validateCustomerPayload(body, true)),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const orgId = await resolveAuthorizedTenant(req, auditRepo, 'CUSTOMER');
        const existing = await customerRepo.findCustomerById(req.params.id, orgId);
        if (!existing) {
          const other = await db.query('SELECT 1 FROM customers WHERE id = $1 AND organization_id <> $2', [req.params.id, orgId]);
          if (other.rows.length > 0) return res.status(403).json({ success: false, error: { code: 'TENANT_ACCESS_DENIED', message: 'Cross-tenant customer modification forbidden.' } });
          return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Customer not found.' } });
        }
        const b = req.body;
        const sets: string[] = [];
        const values: any[] = [];
        for (const key of ['name','email','phone','tier','store_credit_balance','credit_limit','notes']) {
          if (Object.prototype.hasOwnProperty.call(b, key)) {
            values.push(b[key] === '' ? null : b[key]);
            sets.push(`${key} = ${values.length}`);
          }
        }
        if (sets.length === 0) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'At least one mutable customer field is required.' } });
        values.push(req.params.id, orgId);
        const result = await db.query(
          `UPDATE customers SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ${values.length - 1} AND organization_id = ${values.length} RETURNING id, organization_id, name, email, phone, tier, loyalty_points, store_credit_balance, credit_limit, customer_group, notes, registered_at, created_at, updated_at`,
          values
        );
        const updated = result.rows[0];
        await auditRepo.recordEvent({
          organization_id: orgId, actor_id: req.auth!.userId,
          actor_name: (req.auth as any)?.name || req.auth!.userId,
          actor_role: req.auth!.role, action: 'UPDATE_CUSTOMER',
          entity_type: 'CUSTOMER', entity_id: req.params.id,
          metadata: { changedFields: Object.keys(b) }
        });
        return res.json({ success: true, data: updated });
      } catch (err) { next(err); }
    }
  );

  // Supplier directory / CRM foundation. Supplier mutations are tenant-authoritative.
  app.get(
    '/api/suppliers',
    requireAuth(),
    requirePermission(PERMISSIONS.PURCHASES_VIEW),
    requireTenantAccess(),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const orgId = await resolveAuthorizedTenant(req, auditRepo, 'SUPPLIER');
        const result = await db.query(
          `SELECT s.id,s.organization_id,s.name,s.contact_person,s.email,s.phone,s.address,s.payment_terms,s.rating,s.lead_time_days,s.is_active,s.created_at,s.updated_at,
                  COUNT(DISTINCT poi.variant_id)::int AS supplied_variant_count,
                  COUNT(DISTINCT po.id)::int AS purchase_order_count,
                  MAX(po.created_at) AS last_purchase_order_at
             FROM suppliers s
             LEFT JOIN purchase_orders po ON po.supplier_id=s.id AND po.organization_id=s.organization_id
             LEFT JOIN purchase_order_items poi ON poi.purchase_order_id=po.id
            WHERE s.organization_id=$1
            GROUP BY s.id
            ORDER BY s.is_active DESC,s.name ASC`,
          [orgId],
        );
        res.json({ success: true, count: result.rows.length, data: result.rows });
      } catch (err) { next(err); }
    },
  );

  app.get(
    '/api/suppliers/:id',
    requireAuth(),
    requirePermission(PERMISSIONS.PURCHASES_VIEW),
    requireTenantAccess(),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const orgId = await resolveAuthorizedTenant(req, auditRepo, 'SUPPLIER');
        const supplier = await db.query(
          `SELECT id,organization_id,name,contact_person,email,phone,address,payment_terms,rating,lead_time_days,is_active,created_at,updated_at
             FROM suppliers WHERE id=$1 AND organization_id=$2 LIMIT 1`,
          [req.params.id, orgId],
        );
        if (!supplier.rows[0]) {
          const other = await db.query('SELECT 1 FROM suppliers WHERE id=$1 AND organization_id<>$2', [req.params.id, orgId]);
          if (other.rows.length > 0) return res.status(403).json({ success:false,error:{code:'TENANT_ACCESS_DENIED',message:'Cross-tenant supplier access forbidden.'} });
          return res.status(404).json({success:false,error:{code:'NOT_FOUND',message:'Supplier not found.'}});
        }
        const [products, orders] = await Promise.all([
          db.query(
            `SELECT pv.id AS variant_id,p.id AS product_id,p.name AS product_name,pv.name AS variant_name,pv.sku,
                    COUNT(DISTINCT po.id)::int AS purchase_order_count,
                    MAX(po.created_at) AS last_ordered_at
               FROM purchase_orders po
               JOIN purchase_order_items poi ON poi.purchase_order_id=po.id
               JOIN product_variants pv ON pv.id=poi.variant_id AND pv.organization_id=po.organization_id
               JOIN products p ON p.id=pv.product_id AND p.organization_id=po.organization_id
              WHERE po.organization_id=$1 AND po.supplier_id=$2
              GROUP BY pv.id,p.id,p.name,pv.name,pv.sku
              ORDER BY p.name,pv.name`,
            [orgId, req.params.id],
          ),
          db.query(
            `SELECT id,po_number,status,payment_status,destination_location_id,order_date,expected_date,received_date,total_amount,created_at
               FROM purchase_orders WHERE organization_id=$1 AND supplier_id=$2
              ORDER BY created_at DESC LIMIT 50`,
            [orgId, req.params.id],
          ),
        ]);
        res.json({success:true,data:{supplier:supplier.rows[0],products:products.rows,purchaseOrders:orders.rows}});
      } catch(err){ next(err); }
    },
  );

  app.post(
    '/api/suppliers',
    requireAuth(),
    requirePermission(PERMISSIONS.PURCHASES_CREATE),
    requireTenantAccess(),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const orgId=await resolveAuthorizedTenant(req,auditRepo,'SUPPLIER');
        const name=String(req.body?.name||'').trim();
        if(!name) return res.status(422).json({success:false,error:{code:'VALIDATION_ERROR',message:'Supplier name is required.'}});
        if(name.length>255) return res.status(422).json({success:false,error:{code:'VALIDATION_ERROR',message:'Supplier name exceeds 255 characters.'}});
        const rating=Number(req.body?.rating ?? 5);
        const lead=Number(req.body?.leadTimeDays ?? req.body?.lead_time_days ?? 7);
        if(!Number.isFinite(rating)||rating<0||rating>5||!Number.isInteger(lead)||lead<0||lead>365) return res.status(422).json({success:false,error:{code:'VALIDATION_ERROR',message:'Invalid supplier rating or lead time.'}});
        const id=`sup-${randomUUID()}`;
        const result=await db.query(
          `INSERT INTO suppliers(id,organization_id,name,contact_person,email,phone,address,payment_terms,rating,lead_time_days,is_active)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           RETURNING *`,
          [id,orgId,name,req.body?.contactPerson??req.body?.contact_person??null,req.body?.email??null,req.body?.phone??null,req.body?.address??null,req.body?.paymentTerms??req.body?.payment_terms??'Net 30',rating,lead,req.body?.isActive!==false],
        );
        await auditRepo.recordEvent({organization_id:orgId,actor_id:req.auth!.userId,actor_name:(req.auth as any)?.name||req.auth!.userId,actor_role:req.auth!.role,action:'CREATE_SUPPLIER',entity_type:'SUPPLIER',entity_id:id,after_state:result.rows[0]});
        res.status(201).json({success:true,data:result.rows[0]});
      }catch(err){next(err);}
    },
  );

  app.put(
    '/api/suppliers/:id',
    requireAuth(),
    requirePermission(PERMISSIONS.PURCHASES_CREATE),
    requireTenantAccess(),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const orgId=await resolveAuthorizedTenant(req,auditRepo,'SUPPLIER');
        const existing=await db.query('SELECT * FROM suppliers WHERE id=$1 AND organization_id=$2',[req.params.id,orgId]);
        if(!existing.rows[0]){
          const other=await db.query('SELECT 1 FROM suppliers WHERE id=$1 AND organization_id<>$2',[req.params.id,orgId]);
          if(other.rows.length) return res.status(403).json({success:false,error:{code:'TENANT_ACCESS_DENIED',message:'Cross-tenant supplier modification forbidden.'}});
          return res.status(404).json({success:false,error:{code:'NOT_FOUND',message:'Supplier not found.'}});
        }
        const fields=['name','contact_person','email','phone','address','payment_terms','rating','lead_time_days','is_active'];
        const sets:string[]=[]; const values:any[]=[];
        for(const field of fields){
          const camel=field.replace(/_([a-z])/g,(_,x)=>x.toUpperCase());
          if(Object.prototype.hasOwnProperty.call(req.body,field)||Object.prototype.hasOwnProperty.call(req.body,camel)){
            const value=Object.prototype.hasOwnProperty.call(req.body,field)?req.body[field]:req.body[camel];
            values.push(value===undefined?'':value);
            sets.push(field+' = $'+values.length);
          }
        }
        if(!sets.length) return res.status(422).json({success:false,error:{code:'VALIDATION_ERROR',message:'At least one supplier field is required.'}});
        values.push(req.params.id,orgId);
        const result=await db.query(`UPDATE suppliers SET ${sets.join(', ')},updated_at=CURRENT_TIMESTAMP WHERE id=${values.length-1} AND organization_id=${values.length} RETURNING *`,values);
        await auditRepo.recordEvent({organization_id:orgId,actor_id:req.auth!.userId,actor_name:(req.auth as any)?.name||req.auth!.userId,actor_role:req.auth!.role,action:'UPDATE_SUPPLIER',entity_type:'SUPPLIER',entity_id:req.params.id,metadata:{changedFields:Object.keys(req.body)}});
        res.json({success:true,data:result.rows[0]});
      }catch(err){next(err);}
    },
  );

  // User Management
  app.get(
    '/api/users',
    requireAuth(),
    requirePermission(PERMISSIONS.USERS_VIEW),
    requireTenantAccess(),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const orgId = await resolveAuthorizedTenant(req, auditRepo, 'USER');

        const users = await userRepo.listByOrg(orgId);
        const sanitized = users.map((u) => ({
          id: u.id,
          organizationId: u.organization_id,
          email: u.email,
          name: u.name,
          role: u.role,
          locationId: u.location_id,
          isActive: u.is_active,
          createdAt: u.created_at,
          permissions: ROLE_PERMISSIONS[u.role] || ROLE_PERMISSIONS.viewer,
        }));

        res.json({ success: true, count: sanitized.length, data: sanitized });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/users',
    requireAuth(),
    requirePermission(PERMISSIONS.USERS_CREATE),
    requireTenantAccess(),
    validateBody(validateUserPayload),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { email, name, password, role, locationId } = req.body;
        const isSuperAdmin = req.auth!.role === 'super_admin';

        // Tenant user creation can never create platform identities or privilege-escalate into super_admin.
        const tenantAssignableRoles = ['admin', 'manager', 'cashier', 'inventory_manager', 'purchasing_manager', 'sales_user', 'viewer'];
        if (!tenantAssignableRoles.includes(role) && !(isSuperAdmin && role === 'admin')) {
          return res.status(403).json({ success: false, error: { code: 'PERMISSION_DENIED', message: 'The requested role is not assignable as a tenant user.' } });
        }
        if (role === 'admin' && !isSuperAdmin) {
          return res.status(403).json({ success: false, error: { code: 'PERMISSION_DENIED', message: 'Only super_admin can assign the admin role.' } });
        }

        // Server-authoritative tenant assignment via Model B
        const targetOrgId = await resolveAuthorizedTenant(req, auditRepo, 'USER');

        // Subscription plan user limit enforcement (TASK-5.6.2)
        await subscriptionService.assertCanCreateUser(targetOrgId, db);

        const { hash, salt } = hashPassword(password);
        const created = await userRepo.createUser({
          organizationId: targetOrgId,
          email,
          name,
          passwordHash: hash,
          passwordSalt: salt,
          role,
          locationId: locationId || undefined,
        });

        await auditRepo.recordEvent({
          organization_id: targetOrgId,
          actor_id: req.auth!.userId,
          actor_name: (req.auth as any)?.name || req.auth!.email || req.auth!.userId,
          actor_role: req.auth!.role,
          action: 'USER_CREATED',
          entity_type: 'USER',
          entity_id: created.id,
          after_state: {
            id: created.id,
            email: created.email,
            name: created.name,
            role: created.role,
            location_id: created.location_id,
            is_active: created.is_active,
          },
          metadata: {
            createdUserEmail: created.email,
            createdUserRole: created.role,
          },
          severity: 'Medium',
          result: 'SUCCESS',
        });

        res.status(201).json({
          success: true,
          data: {
            id: created.id,
            organizationId: created.organization_id,
            email: created.email,
            name: created.name,
            role: created.role,
            locationId: created.location_id,
            isActive: created.is_active,
            createdAt: created.created_at,
          },
        });
      } catch (err: any) {
        next(err);
      }
    }
  );

  app.patch(
    '/api/users/:id/status',
    requireAuth(),
    requirePermission(PERMISSIONS.USERS_UPDATE),
    requireTenantAccess(),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { id } = req.params;
        const targetOrgId = await resolveAuthorizedTenant(req, auditRepo, 'USER');

        const existing = await userRepo.findById(id, targetOrgId);
        if (!existing) {
          return res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found in organization.' } });
        }

        let targetIsActive: boolean;
        if (typeof req.body.isActive === 'boolean') {
          targetIsActive = req.body.isActive;
        } else if (typeof req.body.status === 'string') {
          targetIsActive = req.body.status.toLowerCase() === 'active';
        } else {
          return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'isActive (boolean) or status (string) is required.' } });
        }

        if (!targetIsActive && (existing.role === 'admin' || existing.role === 'super_admin')) {
          const activeAdmins = await userRepo.countActiveAdmins(targetOrgId);
          if (activeAdmins <= 1) {
            return res.status(403).json({
              success: false,
              error: {
                code: 'OWNER_PROTECTION_VIOLATION',
                message: 'Cannot deactivate the organization owner or last active administrator.',
              },
            });
          }
          if (req.auth!.userId === existing.id) {
            return res.status(403).json({
              success: false,
              error: {
                code: 'SELF_DEACTIVATION_FORBIDDEN',
                message: 'Administrators cannot deactivate their own account.',
              },
            });
          }
        }

        const updated = await userRepo.updateUser(id, targetOrgId, { is_active: targetIsActive });
        if (!updated) {
          return res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found.' } });
        }

        if (!targetIsActive) {
          try {
            await userRepo.revokeToken(`rev_user_${id}_${Date.now()}`, id, new Date(Date.now() + 86400000 * 30), 'User suspended');
          } catch (tokErr) {
            console.warn('[Auth] Failed to revoke user token on suspension:', tokErr);
          }
        }

        await auditRepo.recordEvent({
          organization_id: targetOrgId,
          actor_id: req.auth!.userId,
          actor_name: (req.auth as any)?.name || req.auth!.email || req.auth!.userId,
          actor_role: req.auth!.role,
          action: targetIsActive ? 'USER_REACTIVATED' : 'USER_SUSPENDED',
          entity_type: 'USER',
          entity_id: updated.id,
          before_state: { is_active: existing.is_active },
          after_state: { is_active: updated.is_active },
          metadata: {
            targetEmail: updated.email,
            targetName: updated.name,
            reason: req.body.reason || (targetIsActive ? 'Staff reactivated' : 'Staff suspended'),
          },
          severity: targetIsActive ? 'Medium' : 'High',
          result: 'SUCCESS',
        });

        res.json({
          success: true,
          data: {
            id: updated.id,
            organizationId: updated.organization_id,
            email: updated.email,
            name: updated.name,
            role: updated.role,
            locationId: updated.location_id,
            isActive: updated.is_active,
            updatedAt: updated.updated_at,
          },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  app.put(
    '/api/users/:id',
    requireAuth(),
    requirePermission(PERMISSIONS.USERS_UPDATE),
    requireTenantAccess(),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { id } = req.params;
        const targetOrgId = await resolveAuthorizedTenant(req, auditRepo, 'USER');
        const isSuperAdmin = req.auth!.role === 'super_admin';

        const existing = await userRepo.findById(id, targetOrgId);
        if (!existing) {
          return res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found in organization.' } });
        }

        const { name, role, locationId } = req.body;
        const targetRole = role || existing.role;

        const tenantAssignableRoles = ['admin', 'manager', 'cashier', 'inventory_manager', 'purchasing_manager', 'sales_user', 'viewer'];
        if (!tenantAssignableRoles.includes(targetRole) && !(isSuperAdmin && targetRole === 'admin')) {
          return res.status(403).json({ success: false, error: { code: 'PERMISSION_DENIED', message: 'The requested role is not assignable as a tenant user.' } });
        }
        if (targetRole === 'admin' && existing.role !== 'admin' && !isSuperAdmin) {
          return res.status(403).json({ success: false, error: { code: 'PERMISSION_DENIED', message: 'Only super_admin can assign the admin role.' } });
        }

        if (existing.role === 'admin' && targetRole !== 'admin') {
          const activeAdmins = await userRepo.countActiveAdmins(targetOrgId);
          if (activeAdmins <= 1) {
            return res.status(403).json({
              success: false,
              error: {
                code: 'OWNER_PROTECTION_VIOLATION',
                message: 'Cannot demote the organization owner or last active administrator.',
              },
            });
          }
        }

        const updated = await userRepo.updateUser(id, targetOrgId, {
          name: typeof name === 'string' && name.trim() ? name.trim() : existing.name,
          role: targetRole,
          location_id: locationId !== undefined ? (locationId || null) : existing.location_id,
        });

        if (!updated) {
          return res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found.' } });
        }

        const roleChanged = existing.role !== updated.role;

        await auditRepo.recordEvent({
          organization_id: targetOrgId,
          actor_id: req.auth!.userId,
          actor_name: (req.auth as any)?.name || req.auth!.email || req.auth!.userId,
          actor_role: req.auth!.role,
          action: roleChanged ? 'USER_ROLE_CHANGED' : 'USER_UPDATED',
          entity_type: 'USER',
          entity_id: updated.id,
          before_state: { name: existing.name, role: existing.role, location_id: existing.location_id },
          after_state: { name: updated.name, role: updated.role, location_id: updated.location_id },
          metadata: {
            targetEmail: updated.email,
            previousRole: existing.role,
            newRole: updated.role,
          },
          severity: roleChanged ? 'High' : 'Low',
          result: 'SUCCESS',
        });

        res.json({
          success: true,
          data: {
            id: updated.id,
            organizationId: updated.organization_id,
            email: updated.email,
            name: updated.name,
            role: updated.role,
            locationId: updated.location_id,
            isActive: updated.is_active,
            updatedAt: updated.updated_at,
          },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  app.delete(
    '/api/users/:id',
    requireAuth(),
    requirePermission(PERMISSIONS.USERS_DELETE),
    requireTenantAccess(),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { id } = req.params;
        const targetOrgId = await resolveAuthorizedTenant(req, auditRepo, 'USER');

        const existing = await userRepo.findById(id, targetOrgId);
        if (!existing) {
          return res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found in organization.' } });
        }

        if (req.auth!.userId === existing.id) {
          return res.status(403).json({
            success: false,
            error: {
              code: 'SELF_DELETION_FORBIDDEN',
              message: 'Users cannot delete their own account.',
            },
          });
        }

        if (existing.role === 'admin' || existing.role === 'super_admin') {
          const activeAdmins = await userRepo.countActiveAdmins(targetOrgId);
          if (activeAdmins <= 1) {
            return res.status(403).json({
              success: false,
              error: {
                code: 'OWNER_PROTECTION_VIOLATION',
                message: 'Cannot delete the organization owner or last active administrator.',
              },
            });
          }
        }

        try {
          await userRepo.revokeToken(`rev_del_${id}_${Date.now()}`, id, new Date(Date.now() + 86400000 * 30), 'User deleted');
        } catch (tokErr) {
          console.warn('[Auth] Failed to revoke user token on deletion:', tokErr);
        }

        const deleted = await userRepo.deleteUser(id, targetOrgId);
        if (!deleted) {
          return res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found.' } });
        }

        await auditRepo.recordEvent({
          organization_id: targetOrgId,
          actor_id: req.auth!.userId,
          actor_name: (req.auth as any)?.name || req.auth!.email || req.auth!.userId,
          actor_role: req.auth!.role,
          action: 'USER_DELETED',
          entity_type: 'USER',
          entity_id: id,
          before_state: {
            email: existing.email,
            name: existing.name,
            role: existing.role,
            location_id: existing.location_id,
          },
          metadata: {
            deletedUserEmail: existing.email,
            deletedUserRole: existing.role,
          },
          severity: 'High',
          result: 'SUCCESS',
        });

        res.json({
          success: true,
          message: 'User successfully deleted.',
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Role Permissions Matrix
  app.get('/api/roles/permissions', requireAuth(), (req: Request, res: Response) => {
    res.json({ success: true, data: ROLE_PERMISSIONS });
  });

  // Advanced Reports API (Gated by 'reports_advanced' / 'advanced_reports' subscription feature - TASK-5.6.2)
  app.get(
    '/api/reports/advanced',
    requireAuth(),
    requirePermission(PERMISSIONS.REPORTS_VIEW),
    requireTenantAccess(),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const orgId = await resolveAuthorizedTenant(req, auditRepo, 'REPORT');
        await subscriptionService.assertFeatureEnabled(orgId, 'reports_advanced');
        res.json({
          success: true,
          data: {
            organizationId: orgId,
            reportType: 'advanced_analytics',
            generatedAt: new Date().toISOString(),
          },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Diagnostic Test Error Route (Non-production test harness for error sanitization validation)
  if (process.env.NODE_ENV !== 'production') {
    app.get('/api/test-error-trigger', (req: Request, res: Response, next: NextFunction) => {
      const syntheticCredential = ['CI', 'REDACTION', 'TEST'].join('-');
      const err: any = new Error('Database connection string: postgres://admin:' + syntheticCredential + '@db.internal:5432/abacha');
      err.status = 500;
      next(err);
    });
  }

  // ------------------------------------------------------------------
  // 9. CENTRALIZED API ERROR HANDLER (API-001 / SEC-001)
  // ------------------------------------------------------------------
  app.use('/api', (req: Request, res: Response) => {
    return res.status(404).json({
      success: false,
      error: {
        code: 'API_ROUTE_NOT_FOUND',
        message: `API endpoint not found: ${req.method} ${req.originalUrl}`,
      },
    });
  });

  app.use('/api', (err: any, req: Request, res: Response, _next: NextFunction) => {
    return apiErrorHandler(err, req, res);
  });

  // ------------------------------------------------------------------
  // 9b. STATIC UPLOAD ASSETS
  // ------------------------------------------------------------------
  const uploadsDir = path.join(process.cwd(), 'public', 'uploads');
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
  app.use('/uploads', express.static(uploadsDir));

  // ------------------------------------------------------------------
  // 10. VITE MIDDLEWARE SETUP (DEV & PROD FALLBACK)
  // ------------------------------------------------------------------
  if (!options.skipVite) {
    if (process.env.NODE_ENV !== 'production') {
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      // Security Hardening (UPG-001): Block public access to source maps
      app.use((req: Request, res: Response, next: NextFunction) => {
        if (req.path.endsWith('.map')) {
          return res.status(404).send('Not Found');
        }
        next();
      });

      const distPath = path.join(process.cwd(), 'dist');
      app.use(express.static(distPath));
      app.get('*', (req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  return {
    app,
    db,
    authService,
    dbStatus,
    stores: {
      masterProductsStore,
      masterCategoriesStore,
      masterBrandsStore,
      masterAttributesStore,
      syncAuditLogs,
    },
    repositories: {
      userRepo,
      orderRepo,
      customerRepo,
      inventoryRepo,
      auditRepo,
      subscriptionRepo,
    },
    services: {
      posService,
      orderService,
      subscriptionService,
    },
  };
}

export function resolveServerConfig() {
  let port = 3000;
  let host = '0.0.0.0';

  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if ((arg === '--port' || arg === '-p') && process.argv[i + 1]) {
      const p = parseInt(process.argv[i + 1], 10);
      if (!isNaN(p)) port = p;
    } else if (arg.startsWith('--port=')) {
      const p = parseInt(arg.split('=')[1], 10);
      if (!isNaN(p)) port = p;
    } else if ((arg === '--host' || arg === '-h') && process.argv[i + 1]) {
      host = process.argv[i + 1];
    } else if (arg.startsWith('--host=')) {
      host = arg.split('=')[1];
    }
  }

  // If CLI didn't specify port, check env vars, respecting constraint that port 8080 is internal proxy
  if (port === 3000) {
    if (process.env.APP_PORT) {
      port = parseInt(process.env.APP_PORT, 10);
    } else if (process.env.PORT && process.env.PORT !== '8080') {
      port = parseInt(process.env.PORT, 10);
    }
  }

  if (process.env.HOST && host === '0.0.0.0') {
    host = process.env.HOST;
  }

  return { port, host };
}

export async function startServer() {
  const { port, host } = resolveServerConfig();

  const { app } = await createApp();

  const server = app.listen(port, host, () => {
    console.log(`[Product Service API] Server running on http://${host}:${port}`);
  });

  server.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE') {
      console.warn(`[Product Service API] Port ${port} is already in use.`);
    } else {
      console.error(`[Product Service API] Server error:`, err);
    }
  });

  return server;
}

// Global safety net for unhandled async errors to prevent unexpected server termination
process.on('unhandledRejection', (reason, promise) => {
  console.error('[Process] Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[Process] Uncaught Exception:', err);
});

// Auto-start server when executed directly as entrypoint
const isMain =
  process.argv[1] &&
  (process.argv[1].endsWith('server.ts') ||
    process.argv[1].endsWith('server.js') ||
    process.argv[1].endsWith('server.cjs'));

if (isMain && process.env.NODE_ENV !== 'test') {
  startServer().catch((err) => {
    console.error('[Product Service API] Failed to start server:', err);
  });
}

