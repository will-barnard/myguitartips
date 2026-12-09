// Assumed permission model (confirm with Evan & Jake):
//   superadmin  everything, plus system settings and making admins
//   admin       every course, product, grant, page and teacher
//   teacher     only courses they're listed on (course_teachers): content,
//               media, prices of products that only unlock their courses,
//               and access grants for their courses
//   student     their own entitlements and progress
// Roles combine, so one person can be admin + teacher.
import { query } from '../db/pool.js';
import { forbidden, notFound } from '../lib/errors.js';
import { isAdmin } from '../middleware/session.js';

export async function teacherCourseIds(userId) {
  const { rows } = await query('SELECT course_id FROM course_teachers WHERE user_id = $1', [userId]);
  return rows.map((r) => r.course_id);
}

export async function canManageCourse(user, courseId) {
  if (isAdmin(user)) return true;
  if (!user?.roles.includes('teacher')) return false;
  const { rows } = await query('SELECT 1 FROM course_teachers WHERE course_id = $1 AND user_id = $2', [courseId, user.id]);
  return rows.length > 0;
}

export async function assertCourse(user, courseId) {
  const { rows } = await query('SELECT id FROM courses WHERE id = $1', [courseId]);
  if (!rows[0]) throw notFound('No such course');
  if (!(await canManageCourse(user, courseId))) throw forbidden('You can only manage courses you teach');
}

// For lists of course ids (products, grants): every one must be manageable.
export async function assertCourses(user, courseIds) {
  if (isAdmin(user)) return;
  const mine = new Set(await teacherCourseIds(user.id));
  const outside = courseIds.filter((id) => !mine.has(id));
  if (outside.length) throw forbidden('That includes a course you don’t teach — ask an admin');
}
