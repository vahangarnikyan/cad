import { createPinia } from 'pinia';
import { createApp } from 'vue';
import { focusOn } from '@web/lib/focus';
import '@web/style.css';
import App from './App.vue';
import './admin.css';
import { router } from './router';

createApp(App)
  .use(createPinia())
  .use(router)
  .directive('focus', { mounted: focusOn })
  .mount('#app');
