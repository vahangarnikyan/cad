import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import { focusOn } from './lib/focus';
import { router } from './router';
import './style.css';

createApp(App)
  .use(createPinia())
  .use(router)
  .directive('focus', { mounted: focusOn })
  .mount('#app');
