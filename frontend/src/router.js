import { createRouter, createWebHistory } from 'vue-router';

const v = (name) => () => import(`./views/${name}.vue`);
const a = (name) => () => import(`./admin/${name}.vue`);

const routes = [
  { path: '/', component: v('Home'), meta: { title: '' } },
  { path: '/lessons', component: v('Lessons'), meta: { title: 'Lessons' } },
  { path: '/lessons/:slug', component: v('CoursePage') },
  { path: '/lessons/:slug/learn', component: v('Learn'), meta: { auth: true } },
  { path: '/lessons/:slug/drill/:blockId', component: v('Drill'), meta: { auth: true } },
  { path: '/purchase', component: v('Purchase'), meta: { title: 'Purchase' } },
  { path: '/news', component: v('News'), meta: { title: 'News' } },
  { path: '/news/:slug', component: v('Page'), props: { kind: 'news' } },
  { path: '/about', component: v('Page'), props: { kind: 'page', fixedSlug: 'about' } },
  { path: '/help', component: v('Page'), props: { kind: 'page', fixedSlug: 'help' } },
  { path: '/terms', component: v('Page'), props: { kind: 'page', fixedSlug: 'terms' } },
  { path: '/privacy', component: v('Page'), props: { kind: 'page', fixedSlug: 'privacy' } },
  { path: '/refunds', component: v('Page'), props: { kind: 'page', fixedSlug: 'refunds' } },

  { path: '/login', component: v('Login'), meta: { title: 'Sign in', guest: true } },
  { path: '/register', component: v('Register'), meta: { title: 'Create account', guest: true } },
  { path: '/forgot', component: v('Forgot'), meta: { title: 'Forgot password' } },
  { path: '/reset/:token', component: v('Reset'), meta: { title: 'New password' } },
  { path: '/verify/:token', component: v('Verify'), meta: { title: 'Confirm email' } },
  { path: '/claim/:token', component: v('Claim'), meta: { title: 'Your lessons' } },
  { path: '/invite/:token', component: v('StaffInvite'), meta: { title: 'Accept invite' } },
  { path: '/setup', component: v('Setup'), meta: { title: 'Set up' } },
  { path: '/account', component: v('Account'), meta: { title: 'My lessons', auth: true } },

  {
    path: '/admin',
    component: a('AdminLayout'),
    meta: { staff: true },
    children: [
      { path: '', component: a('Dashboard'), meta: { title: 'Admin' } },
      { path: 'courses', component: a('Courses'), meta: { title: 'Courses' } },
      { path: 'courses/:id', component: a('CourseEdit'), meta: { title: 'Course' } },
      { path: 'courses/:id/chapters/:chapterId', component: a('ChapterEdit'), meta: { title: 'Chapter' } },
      { path: 'media', component: a('MediaLibrary'), meta: { title: 'Media' } },
      { path: 'products', component: a('Products'), meta: { title: 'Products & prices' } },
      { path: 'access', component: a('Access'), meta: { title: 'Give access' } },
      { path: 'pages', component: a('Pages'), meta: { title: 'Pages & news', admin: true } },
      { path: 'pages/:id', component: a('PageEdit'), meta: { title: 'Edit page', admin: true } },
      { path: 'users', component: a('Users'), meta: { title: 'People', admin: true } },
      { path: 'orders', component: a('Orders'), meta: { title: 'Orders', admin: true } },
    ],
  },
  { path: '/:pathMatch(.*)*', component: v('NotFound'), meta: { title: 'Not found' } },
];

export const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior: (to, _from, saved) => saved || (to.hash ? { el: to.hash, top: 80 } : { top: 0 }),
});

export function installGuards(r, auth) {
  r.beforeEach(async (to) => {
    if (!auth.loaded) await auth.load().catch(() => { auth.loaded = true; });
    if (auth.needsSetup && to.path !== '/setup') return '/setup';
    if (to.meta.guest && auth.user) return to.query.next || '/account';
    const needs = to.matched.some((m) => m.meta.auth || m.meta.staff);
    if (needs && !auth.user) return { path: '/login', query: { next: to.fullPath } };
    if (to.matched.some((m) => m.meta.staff) && !auth.isStaff) return '/account';
    if (to.matched.some((m) => m.meta.admin) && !auth.isAdmin) return '/admin';
    return true;
  });
  r.afterEach((to) => {
    if (to.meta.title !== undefined) document.title = to.meta.title ? `${to.meta.title} — My Guitar Tips` : 'My Guitar Tips';
  });
}
