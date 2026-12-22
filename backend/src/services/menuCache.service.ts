import { prisma } from '../utils/prisma.js';
import { redisClient } from '../utils/redis.js';
import { getPublicUrl } from '../services/storage.service.js';
import { calculateDistanceKm } from '../utils/coordinates.js';
import { enqueueOutboxEvent } from '../utils/outbox.js';

const MENU_CACHE_TTL_SECONDS = 86400; // 24 hours (immutable per menu_version)

function versionKey(restaurantId: string): string {
  return `menu:ver:${restaurantId}`;
}

function blobKey(restaurantId: string, version: number): string {
  return `menu:${restaurantId}:v${version}`;
}

function stockKey(restaurantId: string): string {
  return `stock:${restaurantId}`;
}

export interface VersionedMenuPayload {
  restaurant: any;
  menu: any[];
  addons: any[];
  menu_version: number;
  cache_hit?: boolean;
}

/**
 * Builds and caches an immutable menu blob `menu:{restaurantId}:v{version}` +
 * live `stock:{restaurantId}` Redis hash from PostgreSQL.
 */
export async function buildAndCacheMenu(restaurantId: string): Promise<VersionedMenuPayload | null> {
  const restaurant = await prisma.restaurant.findUnique({
    where: {
      id: restaurantId,
      status: 'active',
      approval_status: 'approved',
      account_status: 'active',
      visibility_status: 'visible',
    },
    select: {
      id: true,
      name: true,
      type: true,
      address_line: true,
      city: true,
      pincode: true,
      latitude: true,
      longitude: true,
      is_pure_veg: true,
      cuisine_tags: true,
      avg_preparation_time_mins: true,
      cover_image_url: true,
      logo_url: true,
      is_open: true,
      menu_version: true,
      ratings: { select: { restaurant_rating: true } },
    },
  });

  if (!restaurant) return null;

  const categories = await prisma.menuCategory.findMany({
    where: { restaurant_id: restaurantId, is_active: true },
    orderBy: { display_order: 'asc' },
    include: {
      menu_items: {
        where: { is_available: true, is_deleted: false },
        orderBy: { name: 'asc' },
        include: {
          customizations: {
            include: {
              options: {
                where: { is_available: true },
                orderBy: { additional_price: 'asc' },
              },
            },
          },
        },
      },
    },
  });

  const stockHash: Record<string, string> = {};
  const filteredCategories = categories
    .filter((cat: any) => cat.menu_items && cat.menu_items.length > 0)
    .map((cat: any) => ({
      ...cat,
      menu_items: cat.menu_items.map((item: any) => {
        if (item.stock_quantity !== null && item.stock_quantity !== undefined) {
          stockHash[item.id] = String(item.stock_quantity);
        } else {
          stockHash[item.id] = item.is_available ? 'INF' : '0';
        }
        return {
          ...item,
          image_url: getPublicUrl(item.image_url),
          variants: (item.customizations || [])
            .filter((c: any) => c.variant_group)
            .flatMap((c: any) =>
              (c.options || []).map((o: any) => ({
                id: o.id,
                group_id: c.id,
                group_name: c.group_name,
                label: o.label,
                additional_price: Number(o.additional_price),
                is_available: o.is_available,
              }))
            ),
          customizations: (item.customizations || []).filter((c: any) => !c.variant_group && !c.is_addon),
          has_variants: (item.customizations || []).some((c: any) => c.variant_group),
        };
      }),
    }));

  const addonGroups = await prisma.menuItemCustomization.findMany({
    where: {
      is_addon: true,
      menu_item: { restaurant_id: restaurantId, is_deleted: false },
    },
    include: {
      options: { where: { is_available: true }, orderBy: { additional_price: 'asc' } },
      menu_item: { select: { restaurant_id: true } },
    },
    distinct: ['group_name'],
  });

  const addons = addonGroups.flatMap((g: any) =>
    (g.options || []).map((o: any) => ({
      group_id: g.id,
      group_name: g.group_name,
      option_id: o.id,
      label: o.label,
      price: Number(o.additional_price),
      is_available: o.is_available,
    }))
  );

  let rating = 0;
  if (restaurant.ratings && restaurant.ratings.length > 0) {
    const sum = restaurant.ratings.reduce((acc, curr) => acc + curr.restaurant_rating, 0);
    rating = Number((sum / restaurant.ratings.length).toFixed(1));
  }

  const { ratings: _ratings, ...restRestaurant } = restaurant as any;
  const rLat = restRestaurant.latitude !== null && restRestaurant.latitude !== undefined ? Number(restRestaurant.latitude) : null;
  const rLng = restRestaurant.longitude !== null && restRestaurant.longitude !== undefined ? Number(restRestaurant.longitude) : null;
  const menuVersion = Number(restRestaurant.menu_version || 1);

  const formattedRestaurant = {
    ...restRestaurant,
    latitude: rLat,
    longitude: rLng,
    distance_km: null as number | null,
    rating,
    reviews_count: (restaurant.ratings || []).length,
    logo_url: getPublicUrl(restaurant.logo_url),
    cover_image_url: getPublicUrl(restaurant.cover_image_url),
    menu_version: menuVersion,
  };

  const payload: VersionedMenuPayload = {
    restaurant: formattedRestaurant,
    menu: filteredCategories,
    addons,
    menu_version: menuVersion,
  };

  try {
    await redisClient.setex(blobKey(restaurantId, menuVersion), MENU_CACHE_TTL_SECONDS, JSON.stringify(payload));
    await redisClient.setex(versionKey(restaurantId), MENU_CACHE_TTL_SECONDS, String(menuVersion));
    if (Object.keys(stockHash).length > 0 && redisClient.hset) {
      await redisClient.hset(stockKey(restaurantId), stockHash);
    }
  } catch (err) {
    console.warn('[MenuCache] Failed to write Redis menu cache:', err);
  }

  return payload;
}

/**
 * Reads versioned menu from Redis (`menu:ver:{id}` -> `menu:{id}:v{ver}`), overlays
 * real-time `stock:{id}` hash, and falls back to PostgreSQL on cache miss.
 */
export async function getVersionedMenu(
  restaurantId: string,
  targetLat?: number,
  targetLng?: number
): Promise<VersionedMenuPayload | null> {
  let payload: VersionedMenuPayload | null = null;
  let cacheHit = false;

  try {
    const verRaw = await redisClient.get(versionKey(restaurantId));
    if (verRaw) {
      const ver = Number(verRaw);
      const blobRaw = Number.isFinite(ver) ? await redisClient.get(blobKey(restaurantId, ver)) : null;
      if (blobRaw) {
        payload = JSON.parse(blobRaw) as VersionedMenuPayload;
        cacheHit = true;
      }
    }
  } catch {
    payload = null;
  }

  if (!payload) {
    payload = await buildAndCacheMenu(restaurantId);
  }

  if (!payload) return null;

  // Overlay live stock hash
  try {
    const liveStock = redisClient.hgetall ? await redisClient.hgetall(stockKey(restaurantId)) : {};
    if (liveStock && Object.keys(liveStock).length > 0) {
      payload = {
        ...payload,
        menu: payload.menu.map((cat: any) => ({
          ...cat,
          menu_items: (cat.menu_items || []).map((item: any) => {
            const rawQty = liveStock[item.id];
            if (rawQty === undefined || rawQty === 'INF') return item;
            const numericQty = Math.max(0, Number(rawQty));
            if (!Number.isFinite(numericQty)) return item;
            return {
              ...item,
              stock_quantity: numericQty,
              is_available: numericQty > 0 ? item.is_available : false,
            };
          }),
        })),
      };
    }
  } catch {
    // Non-fatal: serve cached stock
  }

  const distance_km = calculateDistanceKm(
    targetLat,
    targetLng,
    payload.restaurant?.latitude ?? null,
    payload.restaurant?.longitude ?? null
  );

  return {
    ...payload,
    restaurant: {
      ...payload.restaurant,
      distance_km,
    },
    cache_hit: cacheHit,
  };
}

/**
 * Increments `restaurant.menu_version`, emits `menu.updated` outbox event,
 * and refreshes the immutable Redis menu blob + stock hash.
 */
export async function bumpMenuVersionAndRefresh(restaurantId: string, reason = 'menu_mutation'): Promise<number | null> {
  try {
    const updated = await prisma.restaurant.update({
      where: { id: restaurantId },
      data: { menu_version: { increment: 1 } },
      select: { menu_version: true },
    });

    await enqueueOutboxEvent(prisma, {
      aggregateType: 'Restaurant',
      aggregateId: restaurantId,
      topic: 'menu.updated',
      payload: { restaurantId, menuVersion: updated.menu_version, reason },
    }).catch(() => undefined);

    await buildAndCacheMenu(restaurantId);
    return updated.menu_version;
  } catch (err) {
    console.warn('[MenuCache] bumpMenuVersionAndRefresh failed:', err);
    return null;
  }
}

/**
 * Syncs stock delta into `stock:{restaurantId}` Redis hash after order checkout or cancellation.
 */
export async function adjustStockHash(
  restaurantId: string,
  deltas: Array<{ menu_item_id: string; delta: number }>
): Promise<void> {
  if (!redisClient.hincrby || deltas.length === 0) return;
  try {
    const current = redisClient.hgetall ? await redisClient.hgetall(stockKey(restaurantId)) : {};
    for (const entry of deltas) {
      const existing = current[entry.menu_item_id];
      if (existing === undefined || existing === 'INF') continue;
      await redisClient.hincrby(stockKey(restaurantId), entry.menu_item_id, entry.delta);
    }
  } catch {
    // Non-fatal: PostgreSQL remains source of truth
  }
}

/**
 * Parses CSV lines and imports menu items for a restaurant, updating BulkImportJob progress.
 */
export async function processBulkImportCsv(params: {
  restaurantId: string;
  csvContent: string;
  jobId?: string;
}): Promise<{ totalRows: number; created: any[]; failed: { row: number; reason: string }[] }> {
  const { restaurantId, csvContent, jobId } = params;

  if (jobId) {
    await Promise.resolve(
      prisma.bulkImportJob.update({
        where: { id: jobId },
        data: { status: 'processing' },
      })
    ).catch(() => undefined);
  }

  const lines = csvContent.split(/\r?\n/).filter((l) => l.trim());
  const dataLines = lines.length > 1 ? lines.slice(1) : [];
  const created: any[] = [];
  const failed: { row: number; reason: string }[] = [];
  const categoryCache: Record<string, string> = {};

  for (let i = 0; i < dataLines.length; i++) {
    const line = dataLines[i]!.trim();
    if (!line) continue;

    const fields = line.match(/(".*?"|[^,]+)(?=,|$)/g) || line.split(',');
    const [nameRaw, descRaw, priceRaw, categoryRaw, isVegRaw, prepTimeRaw] = fields.map((f) =>
      f.replace(/^"|"$/g, '').trim()
    );

    const name = nameRaw || '';
    const description = descRaw || '';
    const price = parseFloat(priceRaw || '0');
    const categoryName = categoryRaw || 'General';
    const isVeg = ['true', '1', 'yes', 'veg', 'vegetarian'].includes((isVegRaw || '').toLowerCase());
    const prepTime = parseInt(prepTimeRaw || '0', 10) || null;

    if (!name) {
      failed.push({ row: i + 2, reason: 'Name is required' });
      continue;
    }
    if (Number.isNaN(price) || price < 0) {
      failed.push({ row: i + 2, reason: `Invalid price: "${priceRaw}"` });
      continue;
    }

    try {
      let categoryId = categoryCache[categoryName.toLowerCase()];
      if (!categoryId) {
        const existingCat = await prisma.menuCategory.findFirst({
          where: { restaurant_id: restaurantId, name: { equals: categoryName, mode: 'insensitive' } },
        });
        if (existingCat) {
          categoryId = existingCat.id;
        } else {
          const newCat = await prisma.menuCategory.create({
            data: { restaurant_id: restaurantId, name: categoryName, display_order: 0 },
          });
          categoryId = newCat.id;
        }
        categoryCache[categoryName.toLowerCase()] = categoryId;
      }

      const item = await prisma.menuItem.create({
        data: {
          restaurant_id: restaurantId,
          category_id: categoryId,
          name,
          description: description || null,
          price,
          is_veg: isVeg,
          preparation_time_mins: prepTime,
          is_available: true,
        },
      });
      created.push(item);
    } catch (rowErr: any) {
      failed.push({ row: i + 2, reason: rowErr?.message || 'Database error' });
    }
  }

  if (created.length > 0) {
    await bumpMenuVersionAndRefresh(restaurantId, 'bulk_import');
  }

  if (jobId) {
    await Promise.resolve(
      prisma.bulkImportJob.update({
        where: { id: jobId },
        data: {
          status: created.length === 0 && failed.length > 0 ? 'failed' : 'completed',
          total_rows: dataLines.length,
          created_count: created.length,
          failed_count: failed.length,
          errors: failed as any,
          completed_at: new Date(),
        },
      })
    ).catch(() => undefined);
  }

  return { totalRows: dataLines.length, created, failed };
}
