import { prisma } from '../utils/prisma.js';
import { buildRestaurantsSitemapXml, buildSitemapIndexXml, buildSitemapXml, buildStaticSitemapXml, escapeHtml, restaurantSeoPath, SITEMAP_SHARD_SIZE, } from '../utils/seo.js';
const SITE_URL = 'https://tastifyy.in';
async function fetchEligibleSitemapRestaurants(skip, take = 49995) {
    return prisma.restaurant.findMany({
        where: {
            status: 'active',
            approval_status: 'approved',
            account_status: 'active',
            visibility_status: 'visible',
            name: { not: '' },
            city: { not: '' },
            menu_items: {
                some: {
                    is_available: true,
                    is_deleted: false,
                    category: { is_active: true },
                },
            },
        },
        select: { id: true, name: true, city: true, updated_at: true },
        orderBy: { updated_at: 'desc' },
        ...(skip !== undefined ? { skip } : {}),
        take,
    });
}
export const getSitemap = async (req, res) => {
    try {
        const forceIndex = req.query.index === '1';
        const restaurants = await fetchEligibleSitemapRestaurants(undefined, 49995);
        if (forceIndex || restaurants.length > SITEMAP_SHARD_SIZE) {
            const shardCount = Math.ceil(restaurants.length / SITEMAP_SHARD_SIZE);
            res
                .status(200)
                .set('Cache-Control', 'public, max-age=300, s-maxage=300')
                .type('application/xml')
                .send(buildSitemapIndexXml(shardCount));
            return;
        }
        res
            .status(200)
            .set('Cache-Control', 'public, max-age=300, s-maxage=300')
            .type('application/xml')
            .send(buildSitemapXml(restaurants));
    }
    catch (error) {
        console.error('Sitemap generation failed:', error);
        res.status(500).type('text/plain').send('Unable to generate sitemap');
    }
};
export const getStaticSitemap = async (_req, res) => {
    try {
        const sakoliMatch = await prisma.restaurant.findFirst({
            where: {
                status: 'active',
                approval_status: 'approved',
                account_status: 'active',
                visibility_status: 'visible',
                city: { equals: 'Sakoli', mode: 'insensitive' },
            },
            select: { id: true },
        });
        res
            .status(200)
            .set('Cache-Control', 'public, max-age=300, s-maxage=300')
            .type('application/xml')
            .send(buildStaticSitemapXml(Boolean(sakoliMatch)));
    }
    catch {
        res.status(500).type('text/plain').send('Unable to generate static sitemap');
    }
};
export const getRestaurantsSitemapShard = async (req, res) => {
    const page = Math.max(1, parseInt(String(req.params.page || '1'), 10) || 1);
    try {
        const skip = (page - 1) * SITEMAP_SHARD_SIZE;
        const restaurants = await fetchEligibleSitemapRestaurants(skip, SITEMAP_SHARD_SIZE);
        res
            .status(200)
            .set('Cache-Control', 'public, max-age=300, s-maxage=300')
            .type('application/xml')
            .send(buildRestaurantsSitemapXml(restaurants));
    }
    catch {
        res.status(500).type('text/plain').send('Unable to generate restaurant sitemap shard');
    }
};
/**
 * GET /api/seo/prerender?path=/restaurant/<slug--id>
 * Serves crawler-friendly HTML with populated title, description, canonical link, and JSON-LD
 * without requiring client-side JavaScript execution.
 */
export const prerenderSeoHtml = async (req, res) => {
    const rawPath = String(req.query.path || '/').trim();
    const cleanPath = rawPath.split('?')[0] || '/';
    try {
        const restaurantMatch = cleanPath.match(/^\/restaurant\/(?:[^/]+--)?([0-9a-f-]{36})$/i);
        if (restaurantMatch) {
            const restaurantId = restaurantMatch[1];
            const restaurant = await prisma.restaurant.findFirst({
                where: {
                    id: restaurantId,
                    status: 'active',
                    approval_status: 'approved',
                    account_status: 'active',
                    visibility_status: 'visible',
                },
                include: {
                    menu_items: {
                        where: { is_available: true, is_deleted: false },
                        take: 25,
                    },
                    ratings: { select: { restaurant_rating: true } },
                },
            });
            if (!restaurant) {
                res.status(404).type('text/html').send('<!doctype html><html><head><meta name="robots" content="noindex,follow"><title>Restaurant Not Found | Tastifyy</title></head><body><h1>Restaurant Not Found</h1></body></html>');
                return;
            }
            const canonicalPath = restaurantSeoPath(restaurant.name, restaurant.id);
            const canonicalUrl = `${SITE_URL}${canonicalPath}`;
            const cuisines = (restaurant.cuisine_tags || []).join(', ') || 'Indian Food';
            const title = `${restaurant.name} Menu & Delivery in ${restaurant.city} | Tastifyy`;
            const description = `Order fresh ${cuisines} online from ${restaurant.name} in ${restaurant.city}. Fast doorstep delivery via Tastifyy.`;
            const ratingsArr = restaurant.ratings || [];
            const avgRating = ratingsArr.length > 0
                ? Number((ratingsArr.reduce((acc, r) => acc + r.restaurant_rating, 0) / ratingsArr.length).toFixed(1))
                : undefined;
            const jsonLd = {
                '@context': 'https://schema.org',
                '@graph': [
                    {
                        '@type': 'Restaurant',
                        name: restaurant.name,
                        servesCuisine: restaurant.cuisine_tags,
                        url: canonicalUrl,
                        address: {
                            '@type': 'PostalAddress',
                            streetAddress: restaurant.address_line,
                            addressLocality: restaurant.city,
                            addressRegion: restaurant.state,
                            postalCode: restaurant.pincode,
                            addressCountry: 'IN',
                        },
                        ...(avgRating
                            ? {
                                aggregateRating: {
                                    '@type': 'AggregateRating',
                                    ratingValue: avgRating,
                                    reviewCount: ratingsArr.length,
                                },
                            }
                            : {}),
                        hasMenu: {
                            '@type': 'Menu',
                            hasMenuSection: [
                                {
                                    '@type': 'MenuSection',
                                    name: 'Popular Items',
                                    hasMenuItem: (restaurant.menu_items || []).map((item) => ({
                                        '@type': 'MenuItem',
                                        name: item.name,
                                        offers: {
                                            '@type': 'Offer',
                                            price: Number(item.price),
                                            priceCurrency: 'INR',
                                        },
                                    })),
                                },
                            ],
                        },
                    },
                    {
                        '@type': 'BreadcrumbList',
                        itemListElement: [
                            { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
                            { '@type': 'ListItem', position: 2, name: restaurant.name, item: canonicalUrl },
                        ],
                    },
                ],
            };
            const menuListHtml = (restaurant.menu_items || [])
                .map((m) => `<li>${escapeHtml(m.name)} — ₹${Number(m.price).toFixed(2)}</li>`)
                .join('');
            res
                .status(200)
                .set('Cache-Control', 'public, max-age=300, s-maxage=300')
                .type('text/html; charset=utf-8')
                .send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <meta name="robots" content="${(restaurant.menu_items || []).length > 0 ? 'index,follow' : 'noindex,follow'}" />
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
</head>
<body>
  <main>
    <h1>${escapeHtml(restaurant.name)}</h1>
    <p>${escapeHtml(description)}</p>
    <ul>${menuListHtml}</ul>
  </main>
</body>
</html>`);
            return;
        }
        const isSakoli = cleanPath === '/food-delivery-in-sakoli';
        const title = isSakoli
            ? 'Food Delivery in Sakoli — Order Online | Tastifyy'
            : 'Tastifyy — Fresh Food Delivered Fast';
        const description = isSakoli
            ? 'Discover top local restaurants, pure veg meals, biryani, and fast delivery in Sakoli (441802) with Tastifyy.'
            : 'Order food online from top local restaurants near you with live tracking on Tastifyy.';
        const canonicalUrl = `${SITE_URL}${cleanPath === '/' ? '' : cleanPath}`;
        const faqJsonLd = isSakoli
            ? {
                '@context': 'https://schema.org',
                '@type': 'FAQPage',
                mainEntity: [
                    {
                        '@type': 'Question',
                        name: 'Does Tastifyy deliver across Sakoli 441802?',
                        acceptedAnswer: {
                            '@type': 'Answer',
                            text: 'Yes, Tastifyy delivers across all major Sakoli wards and zones with live order tracking.',
                        },
                    },
                ],
            }
            : {
                '@context': 'https://schema.org',
                '@type': 'WebSite',
                name: 'Tastifyy',
                url: SITE_URL,
            };
        res
            .status(200)
            .set('Cache-Control', 'public, max-age=300, s-maxage=300')
            .type('text/html; charset=utf-8')
            .send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <meta name="robots" content="index,follow" />
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
  <script type="application/ld+json">${JSON.stringify(faqJsonLd)}</script>
</head>
<body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></main></body>
</html>`);
    }
    catch (error) {
        console.error('SEO prerender failed:', error);
        res.status(500).type('text/plain').send('Prerender error');
    }
};
//# sourceMappingURL=seo.controller.js.map