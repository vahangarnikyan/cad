import { createRouter, createWebHistory } from 'vue-router';
import { onLoggedOut } from './api';
import { useSession } from './stores/session';

declare module 'vue-router' {
  interface RouteMeta {
    /** guest: only without a login. open: for everybody. Else a login is needed. */
    access?: 'guest' | 'open';
  }
}

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: () => import('./pages/ProjectsPage.vue') },
    { path: '/p/:id', component: () => import('./pages/ProjectPage.vue'), props: true },
    { path: '/subscription', component: () => import('./pages/SubscriptionPage.vue') },
    { path: '/account', component: () => import('./pages/AccountPage.vue') },
    { path: '/login', component: () => import('./pages/LoginPage.vue'), meta: { access: 'guest' } },
    { path: '/register', component: () => import('./pages/RegisterPage.vue'), meta: { access: 'guest' } },
    { path: '/forgot', component: () => import('./pages/ForgotPage.vue'), meta: { access: 'open' } },
    { path: '/reset', component: () => import('./pages/ResetPage.vue'), meta: { access: 'open' } },
    { path: '/verify', component: () => import('./pages/ConfirmPage.vue'), props: { what: 'registration' }, meta: { access: 'open' } },
    { path: '/confirm-email', component: () => import('./pages/ConfirmPage.vue'), props: { what: 'change' }, meta: { access: 'open' } },
    { path: '/:any(.*)*', redirect: '/' },
  ],
});

/** Where to go after logging in: only within this app. */
export const nextPath = (next: unknown) => (typeof next === 'string' && /^\/(?![/\\])/.test(next) ? next : '/');

router.beforeEach(async (to) => {
  if (to.meta.access === 'open') return;
  const session = useSession();
  // When the server is down, the page itself says so.
  if (!session.known) await session.load().catch(() => {});
  if (!session.known) return;
  if (to.meta.access === 'guest') return session.me ? nextPath(to.query.next) : true;
  return session.me ? true : { path: '/login', query: to.fullPath === '/' ? {} : { next: to.fullPath } };
});

onLoggedOut(() => {
  const session = useSession();
  const wasIn = !!session.me;
  session.clear();
  const at = router.currentRoute.value;
  if (wasIn && !at.meta.access) void router.push({ path: '/login', query: at.fullPath === '/' ? {} : { next: at.fullPath } });
});
