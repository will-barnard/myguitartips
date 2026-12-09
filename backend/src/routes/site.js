// Public, no sign-in needed (but personalised when signed in: "owned").
import { Router } from 'express';
import { ah } from '../lib/http.js';
import * as learn from '../services/learn.js';

const r = Router();
r.get('/catalog', ah(async (_req, res) => res.json({ courses: await learn.catalog() })));
r.get('/courses/:slug', ah(async (req, res) => res.json(await learn.coursePage(req.params.slug, req.user))));
r.get('/pages', ah(async (_req, res) => res.json({ pages: await learn.publishedPages() })));
r.get('/pages/:slug', ah(async (req, res) => res.json(await learn.page('page', req.params.slug))));
r.get('/news', ah(async (_req, res) => res.json({ posts: await learn.news() })));
r.get('/news/:slug', ah(async (req, res) => res.json(await learn.page('news', req.params.slug))));
export default r;
