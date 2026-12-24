import { createRouter, createWebHistory } from 'vue-router';
import { onLoggedOut } from './api';
import { useSession } from './session';

declare module 'vue-router' {
  interface RouteMeta {
    /** Can be opened without a login. */
    open?: boolean;
  }
}

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: () => import('./pages/UsersPage.vue') },
    { path: '/users/:id', component: () => import('./pages/UserPage.vue'), props: true },
    { path: '/orders', component: () => import('./pages/OrdersPage.vue') },
    { path: '/textures', component: () => import('./pages/TexturesPage.vue') },
    { path: '/log', component: () => import('./pages/LogPage.vue') },
    { path: '/settings', component: () => import('./pages/SettingsPage.vue') },
    { path: '/admins', component: () => import('./pages/AdminsPage.vue') },
    { path: '/account', component: () => import('./pages/AccountPage.vue') },
    { path: '/login', component: () => import('./pages/LoginPage.vue'), meta: { open: true } },
    { path: '/forgot', component: () => import('./pages/ForgotPage.vue'), meta: { open: true } },
    { path: '/reset', component: () => import('./pages/ResetPage.vue'), meta: { open: true } },
    { path: '/:any(.*)*', redirect: '/' },
  ],
});

router.beforeEach(async (to) => {
  if (to.meta.open) return;
  const session = useSession();
  if (!session.known) await session.load().catch(() => {});
  if (session.known && !session.me) return '/login';
});
onLoggedOut(() => {
  useSession().clear();
  if (!router.currentRoute.value.meta.open) void router.push('/login');
});
