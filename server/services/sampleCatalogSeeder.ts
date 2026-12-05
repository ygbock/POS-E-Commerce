import { createHash, randomUUID } from 'node:crypto';
import { DatabaseClient } from '../db/client';
import {
  INITIAL_PRODUCTS,
  INITIAL_CATEGORIES,
  INITIAL_BRANDS,
  INITIAL_LOCATIONS,
} from '../../src/data/initialData';

export interface SampleSeedResult {
  seeded: boolean;
  count: number;
}

export async function seedSampleCatalogForOrg(
  db: DatabaseClient,
  orgId: string,
  actor = 'system',
  requestedLocationId?: string,
): Promise<SampleSeedResult> {
  const existingCountRes = await db.query<{ cnt: number }>(
    'SELECT COUNT(*)::int AS cnt FROM products WHERE organization_id = $1',
    [orgId]
  );
  if (Number(existingCountRes.rows[0]?.cnt || 0) > 0) {
    return { seeded: false, count: 0 };
  }

  const orgHash = createHash('sha1').update(orgId).digest('hex').slice(0, 8);
  const makeTenantId = (baseId: string) =>
    orgId === 'org_default' ? baseId : `${baseId}-${orgHash}`;

  let seeded = false;

  await db.withTransaction(async (tx) => {
    // Verify organization row exists before seeding
    const orgExists = await tx.query<{ id: string }>(
      'SELECT id FROM organizations WHERE id = $1 LIMIT 1',
      [orgId]
    );
    if (orgExists.rows.length === 0) {
      return;
    }

    // Re-check inside transaction for idempotency
    const lockedCountRes = await tx.query<{ cnt: number }>(
      'SELECT COUNT(*)::int AS cnt FROM products WHERE organization_id = $1',
      [orgId]
    );
    if (Number(lockedCountRes.rows[0]?.cnt || 0) > 0) {
      return;
    }

    let locRes = await tx.query<{ id: string }>(
      `SELECT id FROM locations
        WHERE organization_id = $1 AND is_active = TRUE
        ORDER BY is_primary DESC, is_pos_enabled DESC, name ASC`,
      [orgId]
    );

    if (locRes.rows.length === 0) {
      if (orgId === 'org_default') {
        for (const loc of INITIAL_LOCATIONS) {
          const code = loc.id
            .replace(/^loc-/, '')
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, '-');
          await tx.query(
            `INSERT INTO locations (id, organization_id, code, name, type, address, phone, manager_name, is_pos_enabled, is_active, is_primary)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE, $10)
             ON CONFLICT (organization_id, code) DO NOTHING`,
            [
              loc.id,
              orgId,
              code,
              loc.name,
              loc.type,
              loc.address || '',
              loc.phone || '',
              loc.manager || actor,
              Boolean(loc.isPosEnabled),
              loc.id === 'loc-store-downtown',
            ]
          );
        }
      } else {
        const defaultLocId = makeTenantId('loc-store-main');
        await tx.query(
          `INSERT INTO locations (id, organization_id, code, name, type, address, phone, manager_name, is_pos_enabled, is_active, is_primary)
           VALUES ($1, $2, $3, $4, 'Retail Store', 'Main Commercial District', '', $5, TRUE, TRUE, TRUE)
           ON CONFLICT (organization_id, code) DO NOTHING`,
          [defaultLocId, orgId, `MAIN-${orgHash.toUpperCase()}`, 'Main Retail Store & POS', actor]
        );
      }

      locRes = await tx.query<{ id: string }>(
        'SELECT id FROM locations WHERE organization_id = $1 AND is_active = TRUE ORDER BY is_primary DESC, is_pos_enabled DESC, name ASC',
        [orgId]
      );
    }

    const activeLocationIds = locRes.rows.map((r) => r.id);
    const primaryLocationId =
      requestedLocationId && activeLocationIds.includes(requestedLocationId)
        ? requestedLocationId
        : activeLocationIds[0];

    // Seed categories
    const categoryIdByName = new Map<string, string>();
    for (const cat of INITIAL_CATEGORIES) {
      const catId = makeTenantId(cat.id);
      const catSlug = cat.slug || cat.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      await tx.query(
        `INSERT INTO categories (id, organization_id, name, slug, description, icon_name, accent_color, subcategories, display_order, is_pos_quick_access)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)
         ON CONFLICT (organization_id, slug) DO NOTHING`,
        [
          catId,
          orgId,
          cat.name,
          catSlug,
          cat.description || null,
          cat.iconName || null,
          cat.accentColor || null,
          JSON.stringify(cat.subcategories || []),
          cat.displayOrder ?? 0,
          Boolean(cat.isPosQuickAccess),
        ]
      );
      const foundCat = await tx.query<{ id: string }>(
        'SELECT id FROM categories WHERE organization_id = $1 AND slug = $2 LIMIT 1',
        [orgId, catSlug]
      );
      if (foundCat.rows[0]?.id) {
        categoryIdByName.set(cat.name.toLowerCase(), foundCat.rows[0].id);
      }
    }

    // Seed brands
    const brandIdByName = new Map<string, string>();
    for (const br of INITIAL_BRANDS) {
      const brId = makeTenantId(br.id);
      const brSlug = br.slug || br.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      await tx.query(
        `INSERT INTO brands (id, organization_id, name, slug, country_of_origin, description, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (organization_id, slug) DO NOTHING`,
        [
          brId,
          orgId,
          br.name,
          brSlug,
          br.countryOfOrigin || null,
          br.description || null,
          br.isActive !== false,
        ]
      );
      const foundBr = await tx.query<{ id: string }>(
        'SELECT id FROM brands WHERE organization_id = $1 AND slug = $2 LIMIT 1',
        [orgId, brSlug]
      );
      if (foundBr.rows[0]?.id) {
        brandIdByName.set(br.name.toLowerCase(), foundBr.rows[0].id);
      }
    }

    // Seed products, variants, and opening balances
    for (const prod of INITIAL_PRODUCTS) {
      const prodId = makeTenantId(prod.id);
      const prodSlug = prod.slug || prod.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const categoryId = categoryIdByName.get((prod.category || '').toLowerCase()) || null;
      const brandId = brandIdByName.get((prod.brand || '').toLowerCase()) || null;

      await tx.query(
        `INSERT INTO products (
          id, organization_id, category_id, brand_id, name, slug, description, short_description,
          unit_code, product_type, status, channels_pos, channels_ecommerce, channels_wholesale,
          is_bundle, bundle_items, is_composite, bom_items, assembly_labor_cost,
          is_track_serial, is_track_batch, tax_rate, rating, review_count,
          tags, images, featured, compare_at_price, sales_count, specifications
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8,
          $9, $10, $11, $12, $13, $14,
          $15, $16::jsonb, $17, $18::jsonb, $19,
          $20, $21, $22, $23, $24,
          $25::jsonb, $26::jsonb, $27, $28, $29, $30::jsonb
        ) ON CONFLICT (organization_id, slug) DO NOTHING`,
        [
          prodId,
          orgId,
          categoryId,
          brandId,
          prod.name,
          prodSlug,
          prod.description || null,
          prod.shortDescription || prod.name,
          prod.unit || 'pcs',
          prod.productType || 'standard',
          prod.status || 'active',
          prod.channels?.pos ?? true,
          prod.channels?.ecommerce ?? true,
          prod.channels?.wholesale ?? true,
          Boolean(prod.isBundle),
          JSON.stringify(prod.bundleItems || []),
          Boolean(prod.isComposite),
          JSON.stringify(prod.bomItems || []),
          prod.assemblyLaborCost ?? 0,
          Boolean(prod.isTrackSerial),
          Boolean(prod.isTrackBatch),
          prod.taxRate ?? 10,
          prod.rating ?? 4.8,
          prod.reviewCount ?? 0,
          JSON.stringify(prod.tags || []),
          JSON.stringify(prod.images || []),
          Boolean(prod.featured),
          prod.compareAtPrice ?? null,
          prod.salesCount ?? 0,
          JSON.stringify(prod.specifications || []),
        ]
      );

      for (const variant of prod.variants || []) {
        const varId = makeTenantId(variant.id);
        const sku = variant.sku;
        const barcode = variant.barcode;

        await tx.query(
          `INSERT INTO product_variants (
            id, organization_id, product_id, sku, barcode, name, attributes,
            cost_price, retail_price, wholesale_price, member_price, min_selling_price,
            weight_kg, low_stock_threshold, image_url
          ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,$13,$14,$15)
          ON CONFLICT (organization_id, sku) DO NOTHING`,
          [
            varId,
            orgId,
            prodId,
            sku,
            barcode,
            variant.name,
            JSON.stringify(variant.attributes || {}),
            Number(variant.costPrice || 0).toFixed(2),
            Number(variant.retailPrice || 0).toFixed(2),
            Number(variant.wholesalePrice || variant.retailPrice || 0).toFixed(2),
            Number(variant.memberPrice || variant.retailPrice || 0).toFixed(2),
            Number(variant.minSellingPrice || variant.costPrice || 0).toFixed(2),
            variant.weightKg ?? null,
            variant.lowStockThreshold ?? 10,
            variant.image || null,
          ]
        );

        if (primaryLocationId) {
          const stockValues = Object.values(variant.stockByLocation || {}).map((n) => Number(n || 0));
          const defaultQty = Math.max(
            10,
            variant.stockByLocation?.[primaryLocationId] ??
              variant.stockByLocation?.['loc-store-downtown'] ??
              stockValues[0] ??
              25
          );
          for (const locId of activeLocationIds) {
            const qty =
              variant.stockByLocation?.[locId] ??
              (locId === primaryLocationId ? defaultQty : Math.max(10, Math.round(defaultQty / 2)));
            const qtyStr = Number(qty).toFixed(4);
            const balId = `bal_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
            await tx.query(
              `INSERT INTO inventory_balances (id, organization_id, location_id, variant_id, on_hand, reserved)
               VALUES ($1, $2, $3, $4, $5, 0)
               ON CONFLICT (location_id, variant_id) DO NOTHING`,
              [balId, orgId, locId, varId, qtyStr]
            );
            const movId = `mov_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
            await tx.query(
              `INSERT INTO inventory_movements (
                id, organization_id, location_id, variant_id, movement_type,
                quantity_change, previous_balance, new_balance, unit_cost,
                reference_type, reference_id, reason, performed_by, notes
              ) VALUES ($1, $2, $3, $4, 'OPENING_BALANCE', $5, 0, $5, $6, 'SAMPLE_SEED', $7, 'Sample Catalog Opening Balance', $8, 'Auto-seeded starter catalog')`,
              [
                movId,
                orgId,
                locId,
                varId,
                qtyStr,
                Number(variant.costPrice || 0).toFixed(2),
                `SEED-${orgHash}`,
                actor,
              ]
            );
          }
        }
      }
    }

    seeded = true;
  });

  return {
    seeded,
    count: seeded ? INITIAL_PRODUCTS.length : 0,
  };
}
