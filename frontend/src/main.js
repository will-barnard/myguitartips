import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import { router, installGuards } from './router.js';
import { useAuth } from './stores/auth.js';
import './styles.css';

const app = createApp(App);
const pinia = createPinia();
app.use(pinia);
// The guard must exist before app.use(router): that call starts the first
// navigation, and a guard added afterwards misses it.
installGuards(router, useAuth(pinia));
app.use(router);
app.mount('#app');
