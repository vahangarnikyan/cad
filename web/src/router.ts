import { createRouter, createWebHistory } from 'vue-router';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: () => import('./pages/ProjectsPage.vue') },
    { path: '/p/:id', component: () => import('./pages/ProjectPage.vue'), props: true },
  ],
});
