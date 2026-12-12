import { Router } from 'express';
import { ah, json, int, uuid } from '../../lib/http.js';
import { requireRole } from '../../middleware/session.js';
import { assertCourse } from '../../services/permissions.js';
import * as courses from '../../services/courses.js';
import { blockTypeList } from '../../services/blocks.js';

const r = Router();

// Every :courseId / :chapterId route checks the caller may manage that course.
const courseParam = ah(async (req, _res, next) => {
  req.courseId = int(req.params.courseId, 'courseId', { min: 1 });
  await assertCourse(req.user, req.courseId);
  next();
});
const chapterParam = ah(async (req, _res, next) => {
  req.chapter = await courses.getChapter(uuid(req.params.chapterId, 'chapterId'));
  await assertCourse(req.user, req.chapter.course_id);
  next();
});

r.get('/block-types', (_req, res) => res.json({ types: blockTypeList() }));

r.get('/courses', ah(async (req, res) => res.json({ courses: await courses.listForStaff(req.user) })));
r.post('/courses', json, ah(async (req, res) => res.status(201).json(await courses.create(req.user, req.body))));
r.put('/courses/order', requireRole('admin'), json, ah(async (req, res) => {
  await courses.reorderCourses(Array.isArray(req.body.ids) ? req.body.ids : []);
  res.json({ ok: true });
}));

r.get('/courses/:courseId', courseParam, ah(async (req, res) => res.json(await courses.getForStaff(req.courseId))));
r.put('/courses/:courseId', courseParam, json, ah(async (req, res) => res.json(await courses.update(req.user, req.courseId, req.body))));
r.get('/courses/:courseId/publish-check', courseParam, ah(async (req, res) => {
  const { problems } = await courses.publishCheck(req.courseId);
  res.json({ problems });
}));
r.post('/courses/:courseId/publish', courseParam, ah(async (req, res) => res.json(await courses.publish(req.user, req.courseId))));
r.post('/courses/:courseId/status', courseParam, json, ah(async (req, res) => res.json(await courses.setStatus(req.user, req.courseId, req.body.status))));
r.get('/courses/:courseId/delete-check', courseParam, ah(async (req, res) => res.json({ blockers: await courses.deleteBlockers(req.courseId) })));
r.delete('/courses/:courseId', courseParam, json, ah(async (req, res) => res.json(await courses.remove(req.user, req.courseId, req.body))));

r.post('/courses/:courseId/chapters', courseParam, json, ah(async (req, res) => res.status(201).json(await courses.addChapter(req.courseId, req.body))));
r.put('/courses/:courseId/chapters/order', courseParam, json, ah(async (req, res) => {
  await courses.reorderChapters(req.courseId, Array.isArray(req.body.ids) ? req.body.ids : []);
  res.json({ ok: true });
}));

r.get('/chapters/:chapterId', chapterParam, (req, res) => res.json(req.chapter));
r.put('/chapters/:chapterId', chapterParam, json, ah(async (req, res) => res.json(await courses.saveChapter(req.chapter.id, req.body))));
r.delete('/chapters/:chapterId', chapterParam, ah(async (req, res) => {
  await courses.deleteChapter(req.chapter.id);
  res.json({ ok: true });
}));

export default r;
