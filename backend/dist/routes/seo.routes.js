import { Router } from 'express';
import { getRestaurantsSitemapShard, getSitemap, getStaticSitemap, prerenderSeoHtml, } from '../controllers/seo.controller.js';
const router = Router();
router.get('/sitemap.xml', getSitemap);
router.get('/sitemaps/static.xml', getStaticSitemap);
router.get('/sitemaps/restaurants-:page.xml', getRestaurantsSitemapShard);
router.get('/prerender', prerenderSeoHtml);
export default router;
//# sourceMappingURL=seo.routes.js.map