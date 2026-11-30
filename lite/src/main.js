import { createApp } from 'vue';
import { createPinia } from 'pinia';
import piniaPluginPersistedstate from 'pinia-plugin-persistedstate';
import App from './App.vue';
import router from './router';

/* 只引英雄区/玻璃面所需的公共 token，不引主站整条全局样式链
   （否则主站导航、论坛等全局类会盖掉 Lite 自己的极简样式）。 */
import '@/styles/common/tokens.css';
import '@/styles/common/glass-aliases.css';
import '@/styles/common/hero-surface.css';
import '@/styles/common/liquid-glass.css';
import './styles/lite.css';

import { useAuthStore } from '@/stores/auth';

/* 跟随系统亮暗 */
const colorScheme = window.matchMedia('(prefers-color-scheme: dark)');
const applyTheme = () => {
  document.documentElement.dataset.theme = colorScheme.matches ? 'dark' : 'light';
};
applyTheme();
colorScheme.addEventListener?.('change', applyTheme);

const pinia = createPinia();
pinia.use(piniaPluginPersistedstate);

const app = createApp(App);
app.use(pinia);
app.use(router);

/* 复用主站同一份 auth store：账号、封禁检查、边缘网关登录全部走原来的真源 */
const authStore = useAuthStore();
void authStore.initLoginState();

app.mount('#app');
