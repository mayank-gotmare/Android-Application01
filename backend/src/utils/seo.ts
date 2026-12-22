export interface SitemapRestaurant {
  id: string;
  name: string;
  city: string;
  updated_at: Date;
}

const SITE_URL = 'https://tastifyy.in';
export const SITEMAP_SHARD_SIZE = 10000;

interface SitemapUrl {
  loc: string;
  lastmod?: string;
}

export function restaurantSeoPath(name: string, id: string): string {
  const slug =
    name
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'restaurant';

  return `/restaurant/${slug}--${id}`;
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getStaticSitemapPaths(includeSakoli: boolean): string[] {
  const paths = ['/', '/landing', '/customer/about', '/contact'];
  if (includeSakoli) {
    paths.push('/food-delivery-in-sakoli');
  }
  return paths;
}

function renderUrlset(urls: SitemapUrl[]): string {
  const entries = urls.map(
    ({ loc, lastmod }) =>
      `  <url><loc>${escapeXml(loc)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`
  );

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries,
    '</urlset>',
    '',
  ].join('\n');
}

export function buildSitemapXml(restaurants: readonly SitemapRestaurant[]): string {
  const eligibleRestaurants = restaurants.filter(
    (restaurant) => restaurant.name.trim() && restaurant.city.trim()
  );
  const includeSakoli = eligibleRestaurants.some((restaurant) =>
    /^sakoli(?:\s*,|$)/i.test(restaurant.city.trim())
  );
  const staticPaths = getStaticSitemapPaths(includeSakoli);
  const urls: SitemapUrl[] = [
    ...staticPaths.map((path) => ({ loc: `${SITE_URL}${path}` })),
    ...eligibleRestaurants.map((restaurant) => ({
      loc: `${SITE_URL}${restaurantSeoPath(restaurant.name, restaurant.id)}`,
      lastmod: restaurant.updated_at.toISOString().slice(0, 10),
    })),
  ];

  return renderUrlset(urls);
}

export function buildStaticSitemapXml(includeSakoli: boolean): string {
  const urls = getStaticSitemapPaths(includeSakoli).map((path) => ({
    loc: `${SITE_URL}${path}`,
  }));
  return renderUrlset(urls);
}

export function buildRestaurantsSitemapXml(restaurants: readonly SitemapRestaurant[]): string {
  const eligible = restaurants.filter((r) => r.name.trim() && r.city.trim());
  const urls: SitemapUrl[] = eligible.map((restaurant) => ({
    loc: `${SITE_URL}${restaurantSeoPath(restaurant.name, restaurant.id)}`,
    lastmod: restaurant.updated_at.toISOString().slice(0, 10),
  }));
  return renderUrlset(urls);
}

export function buildSitemapIndexXml(restaurantShardCount: number): string {
  const shards = Math.max(1, restaurantShardCount);
  const locs = [
    `${SITE_URL}/sitemaps/static.xml`,
    ...Array.from({ length: shards }, (_, idx) => `${SITE_URL}/sitemaps/restaurants-${idx + 1}.xml`),
  ];

  const entries = locs.map((loc) => `  <sitemap><loc>${escapeXml(loc)}</loc></sitemap>`);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries,
    '</sitemapindex>',
    '',
  ].join('\n');
}
