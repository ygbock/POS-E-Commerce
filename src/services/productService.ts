import { Product, ProductVariant, CatalogAttribute, Category, Brand } from '../types';
import { authClient } from './authClient';

async function extractApiError(res: Response, fallback: string): Promise<string> {
  const err = await res.json().catch(() => null);
  if (!err) return fallback;
  if (typeof err.error === 'string' && err.error.trim()) return err.error;
  if (err.error && typeof err.error === 'object' && typeof err.error.message === 'string') {
    return err.error.message;
  }
  if (typeof err.message === 'string' && err.message.trim()) return err.message;
  return fallback;
}

export interface ProductApiVariant {
  id?: string;
  sku: string;
  barcode: string;
  qrCode?: string;
  name: string;
  attributes?: Record<string, string>;
  costPrice?: string;
  retailPrice: string;
  wholesalePrice?: string;
  memberPrice?: string;
  minSellingPrice?: string;
  weightKg?: number;
  dimensionsCm?: { length: number; width: number; height: number };
  lowStockThreshold?: number;
  image?: string;
  stockByLocation?: Record<string, number>;
  isActive?: boolean;
  trackInventory?: boolean;
}

export type ProductApiPayload = Omit<Partial<Product>, 'variants'> & {
  variants?: ProductApiVariant[];
};

export interface ProductListResponse {
  success: boolean;
  count: number;
  total: number;
  page: number;
  totalPages: number;
  data: Product[];
}

export interface SkuLookupResponse {
  success: boolean;
  found: boolean;
  product?: {
    id: string;
    name: string;
    brand: string;
    category: string;
    taxRate: number;
    channels?: { pos: boolean; ecommerce: boolean; wholesale: boolean };
  };
  variant?: ProductVariant;
  totalStock?: number;
  stockByLocation?: Record<string, number>;
  error?: string;
}

export interface SyncStatusResponse {
  success: boolean;
  serviceName: string;
  isSingleSourceOfTruth: boolean;
  catalogMetrics: {
    totalProducts: number;
    totalVariants: number;
    totalCategories: number;
    totalBrands: number;
    totalAttributes: number;
  };
  moduleIntegrations: Array<{
    name: string;
    status: string;
    lastPing: string;
    latencyMs: number;
  }>;
  recentAuditLogs: Array<{
    id: string;
    timestamp: string;
    action: string;
    target: string;
    affectedModules: string[];
    status: string;
  }>;
}

class ProductService {
  private baseUrl = '/api';

  /**
   * Fetch products with optional filtering parameters
   */
  async getProducts(params?: {
    category?: string;
    brand?: string;
    search?: string;
    channel?: string;
    status?: string;
    page?: number;
    limit?: number;
  }): Promise<ProductListResponse> {
    const query = new URLSearchParams();
    if (params?.category) query.append('category', params.category);
    if (params?.brand) query.append('brand', params.brand);
    if (params?.search) query.append('search', params.search);
    if (params?.channel) query.append('channel', params.channel);
    if (params?.status) query.append('status', params.status);
    if (params?.page) query.append('page', params.page.toString());
    if (params?.limit) query.append('limit', params.limit.toString());

    const res = await fetch(`${this.baseUrl}/products?${query.toString()}`, {
      headers: authClient.getAuthHeaders(),
      credentials: 'include',
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch products: ${res.statusText}`);
    }
    return res.json();
  }

  /**
   * Fetch single product by ID or slug
   */
  async getProductById(id: string): Promise<{ success: boolean; data: Product }> {
    const res = await fetch(`${this.baseUrl}/products/${encodeURIComponent(id)}`);
    if (!res.ok) {
      throw new Error(`Product ${id} not found`);
    }
    return res.json();
  }

  /**
   * Create new product in master catalog
   */
  async createProduct(product: ProductApiPayload): Promise<{ success: boolean; message: string; data: Product }> {
    const res = await fetch(`${this.baseUrl}/products`, {
      method: 'POST',
      headers: authClient.getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify(product),
    });
    if (!res.ok) {
      throw new Error(await extractApiError(res, 'Failed to create product'));
    }
    return res.json();
  }

  /**
   * Update existing product details
   */
  async updateProduct(id: string, product: ProductApiPayload): Promise<{ success: boolean; message: string; data: Product }> {
    const res = await fetch(`${this.baseUrl}/products/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: authClient.getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify(product),
    });
    if (!res.ok) {
      throw new Error(await extractApiError(res, 'Failed to update product'));
    }
    return res.json();
  }


  /** Record an authoritative opening stock balance for a newly created SKU at a tenant location. */
  async recordOpeningBalance(input: {
    locationId: string;
    variantId: string;
    quantity: number;
    unitCost?: string;
    idempotencyKey: string;
    notes?: string;
  }): Promise<{ success: boolean; data: unknown }> {
    const res = await fetch(`${this.baseUrl}/inventory/opening-balance`, {
      method: 'POST',
      headers: authClient.getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({
        location_id: input.locationId,
        variant_id: input.variantId,
        quantity: String(input.quantity),
        unit_cost: input.unitCost,
        notes: input.notes,
        idempotency_key: input.idempotencyKey,
      }),
    });
    if (!res.ok) {
      throw new Error(await extractApiError(res, 'Failed to record opening inventory balance'));
    }
    return res.json();
  }

  /** Record an authoritative stock adjustment for a variant at a tenant location. */
  async recordInventoryAdjustment(input: {
    locationId: string;
    variantId: string;
    quantityChange: number;
    reason: string;
    unitCost?: string;
    notes?: string;
    idempotencyKey: string;
  }): Promise<{ success: boolean; data: unknown }> {
    const res = await fetch(`${this.baseUrl}/inventory/adjustments`, {
      method: 'POST',
      headers: authClient.getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({
        location_id: input.locationId,
        variant_id: input.variantId,
        quantity_change: String(input.quantityChange),
        reason: input.reason,
        unit_cost: input.unitCost,
        notes: input.notes,
        idempotency_key: input.idempotencyKey,
      }),
    });
    if (!res.ok) {
      throw new Error(await extractApiError(res, 'Failed to record inventory adjustment'));
    }
    return res.json();
  }

  /** Idempotently seed starter sample catalog data in PostgreSQL for an empty tenant. */
  async seedSampleCatalog(locationId?: string): Promise<{ success: boolean; seeded: boolean; count?: number }> {
    const res = await fetch(`${this.baseUrl}/pos/sample-catalog`, {
      method: 'POST',
      headers: authClient.getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify(locationId ? { locationId } : {}),
    });
    if (!res.ok) {
      throw new Error(await extractApiError(res, 'Failed to initialize sample catalog'));
    }
    return res.json();
  }

  /**
   * Delete product from master catalog
   */
  async deleteProduct(id: string): Promise<{ success: boolean; message: string; deletedId: string }> {
    const res = await fetch(`${this.baseUrl}/products/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: authClient.getAuthHeaders(),
      credentials: 'include',
    });
    if (!res.ok) {
      throw new Error(await extractApiError(res, 'Failed to delete product'));
    }
    return res.json();
  }

  /**
   * Create new variant SKU for product
   */
  async createVariant(productId: string, variant: Partial<ProductVariant>): Promise<{ success: boolean; message: string; data: ProductVariant }> {
    const res = await fetch(`${this.baseUrl}/products/${encodeURIComponent(productId)}/variants`, {
      method: 'POST',
      headers: authClient.getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify(variant),
    });
    if (!res.ok) {
      throw new Error(await extractApiError(res, 'Failed to create variant'));
    }
    return res.json();
  }

  /**
   * Update variant SKU details
   */
  async updateVariant(productId: string, variantId: string, variant: Partial<ProductVariant>): Promise<{ success: boolean; message: string; data: ProductVariant }> {
    const res = await fetch(`${this.baseUrl}/products/${encodeURIComponent(productId)}/variants/${encodeURIComponent(variantId)}`, {
      method: 'PUT',
      headers: authClient.getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify(variant),
    });
    if (!res.ok) {
      throw new Error(await extractApiError(res, 'Failed to update variant'));
    }
    return res.json();
  }

  /**
   * Delete variant SKU
   */
  async deleteVariant(productId: string, variantId: string): Promise<{ success: boolean; message: string; deletedVariantId: string }> {
    const res = await fetch(`${this.baseUrl}/products/${encodeURIComponent(productId)}/variants/${encodeURIComponent(variantId)}`, {
      method: 'DELETE',
      headers: authClient.getAuthHeaders(),
      credentials: 'include',
    });
    if (!res.ok) {
      throw new Error(await extractApiError(res, 'Failed to delete variant'));
    }
    return res.json();
  }

  /**
   * SKU and Barcode lookup for POS & Inventory scanners
   */
  async lookupSkuOrBarcode(skuOrBarcode: string): Promise<SkuLookupResponse> {
    const res = await fetch(`${this.baseUrl}/skus/lookup/${encodeURIComponent(skuOrBarcode)}`, {
      headers: authClient.getAuthHeaders(),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'SKU not found' }));
      return { success: false, found: false, error: err.error || 'SKU not found' };
    }
    return res.json();
  }

  /**
   * Fetch catalog attributes master list
   */
  async getAttributes(): Promise<{ success: boolean; count: number; data: CatalogAttribute[] }> {
    const res = await fetch(`${this.baseUrl}/attributes`, {
      headers: authClient.getAuthHeaders(),
    });
    if (!res.ok) {
      throw new Error('Failed to fetch attributes');
    }
    return res.json();
  }

  /** Fetch tenant-scoped catalog categories. */
  async getCategories(): Promise<{ success: boolean; count: number; data: Category[] }> {
    const res = await fetch(`${this.baseUrl}/categories`, {
      headers: authClient.getAuthHeaders(),
      credentials: 'include',
    });
    if (!res.ok) throw new Error('Failed to fetch categories');
    return res.json();
  }

  /** Create a tenant-scoped catalog category. */
  async createCategory(category: {
    name: string;
    slug?: string;
    description?: string;
    subcategories?: string[];
    displayOrder?: number;
    isPosQuickAccess?: boolean;
  }): Promise<{ success: boolean; data: Category }> {
    const res = await fetch(`${this.baseUrl}/categories`, {
      method: 'POST',
      headers: authClient.getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify(category),
    });
    if (!res.ok) {
      throw new Error(await extractApiError(res, 'Failed to create category'));
    }
    return res.json();
  }

  /** Fetch tenant-scoped catalog brands. */
  async getBrands(): Promise<{ success: boolean; count: number; data: Brand[] }> {
    const res = await fetch(`${this.baseUrl}/brands`, {
      headers: authClient.getAuthHeaders(),
      credentials: 'include',
    });
    if (!res.ok) throw new Error('Failed to fetch brands');
    return res.json();
  }

  /** Create a tenant-scoped catalog brand. */
  async createBrand(brand: {
    name: string;
    slug?: string;
    logoUrl?: string;
    countryOfOrigin?: string;
    website?: string;
    description?: string;
    isActive?: boolean;
  }): Promise<{ success: boolean; data: Brand }> {
    const res = await fetch(`${this.baseUrl}/brands`, {
      method: 'POST',
      headers: authClient.getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify(brand),
    });
    if (!res.ok) {
      throw new Error(await extractApiError(res, 'Failed to create brand'));
    }
    return res.json();
  }

  /**
   * Create new catalog attribute
   */
  async createAttribute(attribute: Partial<CatalogAttribute>): Promise<{ success: boolean; message: string; data: CatalogAttribute }> {
    const res = await fetch(`${this.baseUrl}/attributes`, {
      method: 'POST',
      headers: authClient.getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify(attribute),
    });
    if (!res.ok) {
      throw new Error(await extractApiError(res, 'Failed to create attribute'));
    }
    return res.json();
  }

  /**
   * Update catalog attribute
   */
  async updateAttribute(id: string, attribute: Partial<CatalogAttribute>): Promise<{ success: boolean; message: string; data: CatalogAttribute }> {
    const res = await fetch(`${this.baseUrl}/attributes/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: authClient.getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify(attribute),
    });
    if (!res.ok) {
      throw new Error(await extractApiError(res, 'Failed to update attribute'));
    }
    return res.json();
  }

  /**
   * Delete catalog attribute
   */
  async deleteAttribute(id: string): Promise<{ success: boolean; message: string; deletedId: string }> {
    const res = await fetch(`${this.baseUrl}/attributes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: authClient.getAuthHeaders(),
      credentials: 'include',
    });
    if (!res.ok) {
      throw new Error(await extractApiError(res, 'Failed to delete attribute'));
    }
    return res.json();
  }

  /**
   * Get single source of truth sync status
   */
  async getSyncStatus(): Promise<SyncStatusResponse> {
    const res = await fetch(`${this.baseUrl}/catalog/sync-status`, {
      headers: authClient.getAuthHeaders(),
    });
    if (!res.ok) {
      throw new Error('Failed to fetch sync status');
    }
    return res.json();
  }

  /**
   * Trigger catalog force sync across POS, E-Commerce, and Inventory
   */
  async forceSync(action?: string, target?: string): Promise<{ success: boolean; message: string }> {
    const res = await fetch(`${this.baseUrl}/catalog/sync`, {
      method: 'POST',
      headers: authClient.getAuthHeaders(),
      body: JSON.stringify({ action, target }),
    });
    if (!res.ok) {
      throw new Error('Sync failed');
    }
    return res.json();
  }
}

export const productService = new ProductService();
