/**
 * Server-authoritative roles and permissions.
 * Platform roles are intentionally separate from tenant/business roles.
 */
export type UserRole =
  | 'super_admin'
  | 'admin'
  | 'manager'
  | 'cashier'
  | 'inventory_manager'
  | 'purchasing_manager'
  | 'sales_user'
  | 'viewer'
  | 'customer'
  | 'system_owner'
  | 'platform_admin'
  | 'platform_support'
  | 'platform_finance'
  | 'business_owner';

export const VALID_ROLES: UserRole[] = [
  'super_admin','admin','manager','cashier','inventory_manager','purchasing_manager','sales_user','viewer',
  'system_owner','platform_admin','platform_support','platform_finance','business_owner','customer',
];

export const ROLES = {
  SUPER_ADMIN: 'super_admin' as UserRole,
  ADMIN: 'admin' as UserRole,
  STORE_MANAGER: 'manager' as UserRole,
  CASHIER: 'cashier' as UserRole,
  INVENTORY_MANAGER: 'inventory_manager' as UserRole,
  PURCHASING_MANAGER: 'purchasing_manager' as UserRole,
  SALES_USER: 'sales_user' as UserRole,
  VIEWER: 'viewer' as UserRole,
  SYSTEM_OWNER: 'system_owner' as UserRole,
  PLATFORM_ADMIN: 'platform_admin' as UserRole,
  PLATFORM_SUPPORT: 'platform_support' as UserRole,
  PLATFORM_FINANCE: 'platform_finance' as UserRole,
} as const;

export const PERMISSIONS = {
  PRODUCTS_VIEW:'products.view', PRODUCTS_CREATE:'products.create', PRODUCTS_UPDATE:'products.update', PRODUCTS_DELETE:'products.delete',
  INVENTORY_VIEW:'inventory.view', INVENTORY_ADJUST:'inventory.adjust', INVENTORY_TRANSFER:'inventory.transfer', INVENTORY_RECEIVE:'inventory.receive',
  ORDERS_VIEW:'orders.view', ORDERS_CREATE:'orders.create', ORDERS_CANCEL:'orders.cancel', ORDERS_FULFILL:'orders.fulfill', ORDERS_PAYMENT_CONFIRM:'orders.payment_confirm', ORDERS_PAYMENT_VOID:'orders.payment_void', ORDERS_REFUND:'orders.refund',
  PURCHASES_VIEW:'purchases.view', PURCHASES_CREATE:'purchases.create', PURCHASES_APPROVE:'purchases.approve',
  CUSTOMERS_VIEW:'customers.view', CUSTOMERS_CREATE:'customers.create', CUSTOMERS_UPDATE:'customers.update',
  REPORTS_VIEW:'reports.view', USERS_VIEW:'users.view', USERS_CREATE:'users.create', USERS_UPDATE:'users.update', USERS_DELETE:'users.delete',
  SETTINGS_VIEW:'settings.view', SETTINGS_UPDATE:'settings.update', AUDIT_VIEW:'audit.view', LOCATIONS_VIEW:'locations.view', LOCATIONS_MANAGE:'locations.manage',
  POS_VIEW:'pos.view', POS_SELL:'pos.sell', POS_SESSION_OPEN:'pos.session_open', POS_SESSION_CLOSE:'pos.session_close', POS_DISCOUNT:'pos.discount',
  POS_PRICE_OVERRIDE:'pos.price_override', POS_VOID:'pos.void', POS_RETURN:'pos.return', POS_REFUND:'pos.refund', POS_REPORT:'pos.report',
  ADMIN_DIAGNOSTICS:'admin.diagnostics',
  PLATFORM_VIEW:'platform.view', PLATFORM_TENANTS:'platform.tenants', PLATFORM_SUPPORT:'platform.support', PLATFORM_BILLING:'platform.billing', PLATFORM_DISCOVERY:'platform.discovery', PLATFORM_SETTINGS:'platform.settings', SUPPORT_VIEW:'support.view', SUPPORT_CREATE:'support.create', SUPPORT_REPLY:'support.reply',
} as const;
export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const tenantAdminPermissions = [
  PERMISSIONS.PRODUCTS_VIEW,
  PERMISSIONS.PRODUCTS_CREATE,
  PERMISSIONS.PRODUCTS_UPDATE,
  PERMISSIONS.PRODUCTS_DELETE,
  PERMISSIONS.INVENTORY_VIEW,
  PERMISSIONS.INVENTORY_ADJUST,
  PERMISSIONS.INVENTORY_TRANSFER,
  PERMISSIONS.INVENTORY_RECEIVE,
  PERMISSIONS.ORDERS_VIEW,
  PERMISSIONS.ORDERS_CREATE,
  PERMISSIONS.ORDERS_CANCEL,
  PERMISSIONS.ORDERS_FULFILL,
  PERMISSIONS.ORDERS_PAYMENT_CONFIRM, PERMISSIONS.ORDERS_PAYMENT_VOID,
  PERMISSIONS.ORDERS_REFUND,
  PERMISSIONS.PURCHASES_VIEW,
  PERMISSIONS.PURCHASES_CREATE,
  PERMISSIONS.PURCHASES_APPROVE,
  PERMISSIONS.CUSTOMERS_VIEW,
  PERMISSIONS.CUSTOMERS_CREATE,
  PERMISSIONS.CUSTOMERS_UPDATE,
  PERMISSIONS.REPORTS_VIEW,
  PERMISSIONS.USERS_VIEW,
  PERMISSIONS.USERS_CREATE,
  PERMISSIONS.USERS_UPDATE,
  PERMISSIONS.USERS_DELETE,
  PERMISSIONS.SETTINGS_VIEW,
  PERMISSIONS.SETTINGS_UPDATE,
  PERMISSIONS.AUDIT_VIEW,
  PERMISSIONS.LOCATIONS_VIEW,
  PERMISSIONS.LOCATIONS_MANAGE,
  PERMISSIONS.POS_VIEW,
  PERMISSIONS.POS_SELL,
  PERMISSIONS.POS_SESSION_OPEN,
  PERMISSIONS.POS_SESSION_CLOSE,
  PERMISSIONS.POS_DISCOUNT,
  PERMISSIONS.POS_PRICE_OVERRIDE,
  PERMISSIONS.POS_VOID,
  PERMISSIONS.POS_RETURN,
  PERMISSIONS.POS_REFUND,
  PERMISSIONS.POS_REPORT,
  PERMISSIONS.ADMIN_DIAGNOSTICS,
  PERMISSIONS.SUPPORT_VIEW,
  PERMISSIONS.SUPPORT_CREATE,
  PERMISSIONS.SUPPORT_REPLY,
];

const managerPermissions = [
  PERMISSIONS.PRODUCTS_VIEW,
  PERMISSIONS.PRODUCTS_CREATE,
  PERMISSIONS.PRODUCTS_UPDATE,
  PERMISSIONS.INVENTORY_VIEW,
  PERMISSIONS.INVENTORY_ADJUST,
  PERMISSIONS.INVENTORY_TRANSFER,
  PERMISSIONS.INVENTORY_RECEIVE,
  PERMISSIONS.ORDERS_VIEW,
  PERMISSIONS.ORDERS_CREATE,
  PERMISSIONS.ORDERS_CANCEL,
  PERMISSIONS.ORDERS_FULFILL,
  PERMISSIONS.ORDERS_PAYMENT_CONFIRM,
  PERMISSIONS.ORDERS_REFUND,
  PERMISSIONS.PURCHASES_VIEW,
  PERMISSIONS.PURCHASES_CREATE,
  PERMISSIONS.PURCHASES_APPROVE,
  PERMISSIONS.CUSTOMERS_VIEW,
  PERMISSIONS.CUSTOMERS_CREATE,
  PERMISSIONS.CUSTOMERS_UPDATE,
  PERMISSIONS.REPORTS_VIEW,
  PERMISSIONS.AUDIT_VIEW,
  PERMISSIONS.LOCATIONS_VIEW,
  PERMISSIONS.LOCATIONS_MANAGE,
  PERMISSIONS.POS_VIEW,
  PERMISSIONS.POS_SELL,
  PERMISSIONS.POS_SESSION_OPEN,
  PERMISSIONS.POS_SESSION_CLOSE,
  PERMISSIONS.POS_DISCOUNT,
  PERMISSIONS.POS_PRICE_OVERRIDE,
  PERMISSIONS.POS_VOID,
  PERMISSIONS.POS_RETURN,
  PERMISSIONS.POS_REFUND,
  PERMISSIONS.POS_REPORT,
];

export const ROLE_PERMISSIONS: Record<UserRole, string[]> = {
  super_admin: ['*', ...tenantAdminPermissions],
  admin: tenantAdminPermissions,
  manager: managerPermissions,
  inventory_manager: [PERMISSIONS.PRODUCTS_VIEW,PERMISSIONS.PRODUCTS_CREATE,PERMISSIONS.PRODUCTS_UPDATE,PERMISSIONS.INVENTORY_VIEW,PERMISSIONS.INVENTORY_ADJUST,PERMISSIONS.INVENTORY_TRANSFER,PERMISSIONS.INVENTORY_RECEIVE,PERMISSIONS.PURCHASES_VIEW,PERMISSIONS.PURCHASES_CREATE,PERMISSIONS.REPORTS_VIEW,PERMISSIONS.LOCATIONS_VIEW],
  purchasing_manager: [PERMISSIONS.PRODUCTS_VIEW,PERMISSIONS.INVENTORY_VIEW,PERMISSIONS.INVENTORY_RECEIVE,PERMISSIONS.PURCHASES_VIEW,PERMISSIONS.PURCHASES_CREATE,PERMISSIONS.PURCHASES_APPROVE],
  cashier: [PERMISSIONS.PRODUCTS_VIEW,PERMISSIONS.ORDERS_VIEW,PERMISSIONS.ORDERS_CREATE,PERMISSIONS.CUSTOMERS_VIEW,PERMISSIONS.CUSTOMERS_CREATE,PERMISSIONS.POS_VIEW,PERMISSIONS.POS_SELL,PERMISSIONS.POS_SESSION_OPEN,PERMISSIONS.POS_SESSION_CLOSE,PERMISSIONS.POS_DISCOUNT,PERMISSIONS.POS_RETURN],
  sales_user: [PERMISSIONS.PRODUCTS_VIEW,PERMISSIONS.ORDERS_VIEW,PERMISSIONS.ORDERS_CREATE,PERMISSIONS.CUSTOMERS_VIEW,PERMISSIONS.CUSTOMERS_CREATE,PERMISSIONS.CUSTOMERS_UPDATE,PERMISSIONS.POS_VIEW,PERMISSIONS.POS_SELL,PERMISSIONS.POS_SESSION_OPEN,PERMISSIONS.POS_SESSION_CLOSE,PERMISSIONS.POS_DISCOUNT],
  viewer: [PERMISSIONS.PRODUCTS_VIEW,PERMISSIONS.INVENTORY_VIEW,PERMISSIONS.ORDERS_VIEW,PERMISSIONS.REPORTS_VIEW,PERMISSIONS.LOCATIONS_VIEW],
  // Customer identities are not tenant operators. Customer-facing storefront and Discovery routes
  // authorize directly from req.auth.userId/identity type; granting tenant CRM/order permissions here
  // would expose generic back-office endpoints to global customers.
  customer: [],
  system_owner: [PERMISSIONS.PLATFORM_VIEW,PERMISSIONS.PLATFORM_TENANTS,PERMISSIONS.PLATFORM_SUPPORT,PERMISSIONS.PLATFORM_BILLING,PERMISSIONS.PLATFORM_DISCOVERY,PERMISSIONS.PLATFORM_SETTINGS],
  platform_admin: [PERMISSIONS.PLATFORM_VIEW,PERMISSIONS.PLATFORM_TENANTS,PERMISSIONS.PLATFORM_SUPPORT,PERMISSIONS.PLATFORM_BILLING,PERMISSIONS.PLATFORM_DISCOVERY,PERMISSIONS.PLATFORM_SETTINGS],
  platform_support: [PERMISSIONS.PLATFORM_VIEW,PERMISSIONS.PLATFORM_SUPPORT],
  platform_finance: [PERMISSIONS.PLATFORM_VIEW,PERMISSIONS.PLATFORM_BILLING],
  business_owner: [
    'business.view','business.manage','business.listing.manage','business.listing.submit',
    'business.verification.manage','business.location.manage','business.service.manage',
    'business.review.respond','business.analytics.view','business.team.manage',
    PERMISSIONS.PRODUCTS_VIEW,PERMISSIONS.PRODUCTS_CREATE,PERMISSIONS.PRODUCTS_UPDATE,PERMISSIONS.PRODUCTS_DELETE,
    PERMISSIONS.INVENTORY_VIEW,PERMISSIONS.INVENTORY_ADJUST,PERMISSIONS.INVENTORY_TRANSFER,PERMISSIONS.INVENTORY_RECEIVE,
    PERMISSIONS.ORDERS_VIEW,PERMISSIONS.ORDERS_CREATE,PERMISSIONS.ORDERS_CANCEL,PERMISSIONS.ORDERS_FULFILL,PERMISSIONS.ORDERS_PAYMENT_CONFIRM,PERMISSIONS.ORDERS_PAYMENT_VOID,PERMISSIONS.ORDERS_REFUND,
    PERMISSIONS.CUSTOMERS_VIEW,PERMISSIONS.CUSTOMERS_CREATE,PERMISSIONS.CUSTOMERS_UPDATE,
    PERMISSIONS.PURCHASES_VIEW,PERMISSIONS.PURCHASES_CREATE,PERMISSIONS.PURCHASES_APPROVE,
    PERMISSIONS.USERS_VIEW,PERMISSIONS.USERS_CREATE,PERMISSIONS.USERS_UPDATE,PERMISSIONS.USERS_DELETE,
    PERMISSIONS.REPORTS_VIEW,PERMISSIONS.AUDIT_VIEW,
    PERMISSIONS.LOCATIONS_VIEW,PERMISSIONS.LOCATIONS_MANAGE,
    PERMISSIONS.SETTINGS_VIEW,PERMISSIONS.SETTINGS_UPDATE,
    PERMISSIONS.POS_VIEW,PERMISSIONS.POS_SELL,PERMISSIONS.POS_SESSION_OPEN,PERMISSIONS.POS_SESSION_CLOSE,
    PERMISSIONS.POS_DISCOUNT,PERMISSIONS.POS_PRICE_OVERRIDE,PERMISSIONS.POS_VOID,PERMISSIONS.POS_RETURN,PERMISSIONS.POS_REFUND,PERMISSIONS.POS_REPORT,
  ],
};

export function normalizeRole(roleInput: string): UserRole {
  const clean = roleInput.toLowerCase().trim().replace(/[\s-]+/g, '_');
  const aliases: Record<string, UserRole> = {
    super_admin:'super_admin', business_owner:'business_owner', admin:'admin', manager:'manager', store_manager:'manager',
    cashier:'cashier', inventory_manager:'inventory_manager', warehouse_manager:'inventory_manager',
    purchasing_manager:'purchasing_manager', sales_user:'sales_user', accountant:'sales_user', viewer:'viewer',
    e_commerce_customer:'customer',
    customer:'customer', system_owner:'system_owner', platform_admin:'platform_admin',
    platform_support:'platform_support', platform_finance:'platform_finance',
  };
  return aliases[clean] || (VALID_ROLES.includes(clean as UserRole) ? clean as UserRole : 'viewer');
}
export function getPermissionsForRole(role: string): string[] { return ROLE_PERMISSIONS[normalizeRole(role)] || ROLE_PERMISSIONS.viewer; }
export const getRolePermissions = getPermissionsForRole;
export function hasPermission(roleOrPermissions: string | string[], requiredPermission: string): boolean {
  const perms = typeof roleOrPermissions === 'string' ? getPermissionsForRole(roleOrPermissions) : roleOrPermissions;
  return Array.isArray(perms) && (perms.includes('*') || perms.includes(requiredPermission));
}
export function isPlatformRole(role: string): boolean {
  return ['system_owner','platform_admin','platform_support','platform_finance'].includes(normalizeRole(role));
}

export function canAccessPlatform(role: string, permission: string): boolean {
  if (!isPlatformRole(role)) return false;
  return hasPermission(role, permission);
}

export type AuthIdentityType = 'platform' | 'business_owner' | 'staff' | 'customer';

export function getIdentityTypeForRole(roleInput: string): AuthIdentityType {
  const role = normalizeRole(roleInput);
  if (isPlatformRole(role)) return 'platform';
  if (role === 'business_owner') return 'business_owner';
  if (role === 'customer') return 'customer';
  return 'staff';
}
