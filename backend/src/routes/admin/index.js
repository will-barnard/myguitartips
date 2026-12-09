import { Router } from 'express';
import { requireRole } from '../../middleware/session.js';
import courses from './courses.js';
import media from './media.js';
import products from './products.js';
import grants from './grants.js';
import pages from './pages.js';
import users from './users.js';
import orders from './orders.js';
import system from './system.js';

const r = Router();
// Staff only. Teachers reach courses/media/products/grants and are scoped
// per course inside each route; the rest is admin-level.
r.use(requireRole('admin', 'teacher'));
r.use('/', courses);
r.use('/media', media);
r.use('/products', products);
r.use('/grants', grants);
r.use('/system', system);
r.use('/pages', requireRole('admin'), pages);
r.use('/users', requireRole('admin'), users);
r.use('/orders', requireRole('admin'), orders);
export default r;
