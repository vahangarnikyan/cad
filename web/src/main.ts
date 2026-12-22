import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import { router } from './router';
import './style.css';

createApp(App)
  .use(createPinia())
  .use(router)
  .directive('focus', { mounted: (el: HTMLElement) => void setTimeout(() => el.focus()) })
  .mount('#app');
