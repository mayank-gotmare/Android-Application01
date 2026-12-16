import { Router } from 'express';
import { searchAutocomplete, searchDiscovery } from '../controllers/search.controller.js';
const router = Router();
router.get('/autocomplete', searchAutocomplete);
router.get('/', searchDiscovery);
export default router;
//# sourceMappingURL=search.routes.js.map