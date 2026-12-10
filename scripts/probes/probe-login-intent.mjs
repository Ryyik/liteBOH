/**
 * probe-login-intent.mjs — 登录后续意图的真实行为探针（2026-11-29）
 *
 * 在真实浏览器里挂载生产 useCampaigns（两个实例）与生产 Login：
 *   A. 游客报名 → 关闭登录清理意图；再次报名 → 登录只消费一次。
 *   B. 两个活动实例 + 两个额外广播监听器，同一 id 只执行一次。
 *   C. 登录先完成目标路由导航，事件到达时目的地已在 location.hash。
 *   D. 无消费者会清理并留下诊断；危险动作既不存储也不自动执行。
 *
 * Supabase 活动查询/报名插入全部 mock；不调用真实模型，不写线上数据。
 * 运行：BASE=http://[::1]:5196 node scripts/probes/probe-login-intent.mjs
 */
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://[::1]:5173';
const USER_ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const CAMPAIGN_ID = '11111111-1111-4111-8111-111111111111';
const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
};

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(String(error.message || error)));
let signupCount = 0;

const json = (body, status = 200) => ({
  status,
  headers: {
    'content-type': 'application/json',
    'content-range': '0-0/1',
    'access-control-expose-headers': 'Content-Range',
  },
  body: JSON.stringify(body),
});

await page.route('**/rest/v1/activity_campaigns*', (route) =>
  route.fulfill(
    json([
      {
        id: CAMPAIGN_ID,
        slug: 'login-intent-probe',
        title: '登录意图探针活动',
        description: 'mock campaign',
        stage: 'signup',
        config: {},
        created_at: '2026-11-29T00:00:00Z',
      },
    ]),
  ),
);
await page.route('**/rest/v1/activity_entries*', async (route) => {
  if (route.request().method() === 'POST') {
    signupCount += 1;
    await route.fulfill(
      json(
        [
          {
            id: `entry-${signupCount}`,
            campaign_id: CAMPAIGN_ID,
            user_id: USER_ID,
            kind: 'signup',
            status: 'registered',
            created_at: '2026-11-29T00:00:00Z',
          },
        ],
        201,
      ),
    );
    return;
  }
  await route.fulfill(json([]));
});

try {
  await page.goto(`${BASE}/#/`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(document.querySelector('#app')?.__vue_app__), null, {
    timeout: 30000,
  });

  const a1Loaded = await page.evaluate(
    async ({ campaignId }) => {
      const [
        { createApp, h, defineComponent, ref },
        { useCampaigns },
        { default: Login },
        { useAuthStore },
        intents,
        redirects,
        { default: router },
      ] = await Promise.all([
        import('/node_modules/.vite/deps/vue.js'),
        import('/src/composables/useCampaigns.js'),
        import('/src/views/Login/index.vue'),
        import('/src/stores/auth.js'),
        import('/src/utils/login-intent.js'),
        import('/src/utils/login-redirect.js'),
        import('/src/router/index.ts'),
      ]);

      // 卸掉页面壳，只保留真实 Pinia/router；避免首页请求和第三个活动宿主干扰计数。
      const shell = document.querySelector('#app').__vue_app__;
      const pinia = shell.config.globalProperties.$pinia;
      shell.unmount();
      const authStore = useAuthStore(pinia);
      authStore.isLoggedIn = false;
      authStore.isInitialized = true;
      authStore.showLoginModal = false;
      if (authStore.userInfo)
        Object.assign(authStore.userInfo, { id: '', username: 'probe_guest' });

      const campaignStates = [];
      const CampaignHost = defineComponent({
        setup() {
          const campaign = useCampaigns();
          campaignStates.push(campaign);
          return () => h('div', { class: 'intent-probe-campaign' });
        },
      });
      const loginRef = ref(null);
      const Harness = defineComponent({
        setup() {
          return () =>
            h('div', { id: 'intent-probe-host' }, [
              h(CampaignHost),
              h(CampaignHost),
              authStore.showLoginModal
                ? h(Login, {
                    /* 2026-12-10 登录唯一化：is-modal/show 两个 prop 已删，
                       组件挂载即弹窗形态，显隐由 showLoginModal 门控。 */
                    ref: loginRef,
                    onClose: () => {
                      authStore.showLoginModal = false;
                    },
                  })
                : null,
            ]);
        },
      });
      const probeApp = createApp(Harness);
      probeApp.use(pinia);
      probeApp.use(router);
      probeApp.mount('#app');

      window.__intentProbe = { campaignStates, loginRef, intents, redirects, authStore, router };
      await Promise.all(campaignStates.map((state) => state.loadOngoingCampaigns()));
      return campaignStates.map((state) => state.campaigns.value[0]?.id === campaignId);
    },
    { userId: USER_ID, campaignId: CAMPAIGN_ID },
  );

  check(
    'A1 两个生产活动实例均已加载 mock 活动',
    Array.isArray(a1Loaded) && a1Loaded.length === 2 && a1Loaded.every(Boolean),
    JSON.stringify(a1Loaded),
  );

  await page.evaluate(() => {
    const p = window.__intentProbe;
    p.campaignStates[0].signupCampaign(p.campaignStates[0].campaigns.value[0]);
  });
  await page.locator('.boh-login-modal-close').waitFor({ timeout: 10000 });
  const remembered = await page.evaluate(() => window.__intentProbe.intents.consumeLoginIntent());
  check(
    'A2 游客报名记住带唯一 id 的 campaign 意图',
    remembered?.type === 'campaign' && Boolean(remembered.id),
    JSON.stringify(remembered),
  );
  await page.locator('.boh-login-modal-close').click();
  await page.waitForFunction(() => !document.querySelector('.boh-login-modal-close'));
  check(
    'A3 点击关闭登录后意图已清除',
    await page.evaluate(() => window.__intentProbe.intents.consumeLoginIntent() === null),
  );

  await page.evaluate(() => {
    const p = window.__intentProbe;
    p.campaignStates[0].signupCampaign(p.campaignStates[0].campaigns.value[0]);
  });
  await page.locator('.boh-login-modal-close').waitFor({ timeout: 10000 });
  await page.evaluate((userId) => {
    const p = window.__intentProbe;
    p.authStore.isLoggedIn = true;
    Object.assign(p.authStore.userInfo, { id: userId, username: 'probe_user' });
    p.redirects.rememberLoginTarget('/newsroom?tab=activities');
    window.__intentArrivals = [];
    window.addEventListener(
      'boh:login-intent',
      (event) => {
        window.__intentArrivals.push({ id: event.detail.id, hash: location.hash });
      },
      { capture: true },
    );
  }, USER_ID);
  await page.evaluate(async () => {
    await window.__intentProbe.loginRef.value.$.setupState.finishLoginSuccess();
  });
  await page.waitForFunction(() => window.__intentArrivals?.length > 0, null, { timeout: 10000 });
  await page.waitForFunction(
    () => window.__intentProbe.campaignStates.some((state) => state.campaigns.value[0]?.signedUp),
    null,
    { timeout: 10000 },
  );

  const delivery = await page.evaluate(() => ({
    arrivals: window.__intentArrivals,
    hash: location.hash,
    signed: window.__intentProbe.campaignStates.map((state) =>
      Boolean(state.campaigns.value[0]?.signedUp),
    ),
  }));
  check(
    'C1 事件到达时已先导航到目标路由',
    delivery.arrivals.length === 1 &&
      delivery.arrivals.every((event) => event.hash.includes('/newsroom?tab=activities')),
    JSON.stringify(delivery),
  );
  check(
    'B1 两个活动实例只产生一次报名请求',
    signupCount === 1,
    `signupCount=${signupCount}, signed=${delivery.signed}`,
  );
  check(
    'B2 Login 已消费存储，消费者只使用 event.detail',
    await page.evaluate(() => window.__intentProbe.intents.consumeLoginIntent() === null),
  );

  const duplicate = await page.evaluate(() => {
    const p = window.__intentProbe;
    const intent = p.intents.rememberLoginIntent({
      type: 'campaign',
      campaignId: 'duplicate-campaign',
    });
    const consumed = p.intents.consumeLoginIntent();
    let executions = 0;
    // 两个**不同闭包**作为独立监听器：DOM 规范下同一函数引用二次注册是空操作，
    // 只有不同闭包才会都被触发，才能证明「claim 闸门」而非「只会挂一个监听器」。
    const makeListener = () => (event) => {
      if (p.intents.claimLoginIntent(event.detail.id)) executions += 1;
    };
    const listenerA = makeListener();
    const listenerB = makeListener();
    window.addEventListener('boh:login-intent', listenerA);
    window.addEventListener('boh:login-intent', listenerB);
    window.dispatchEvent(new CustomEvent('boh:login-intent', { detail: consumed }));
    window.removeEventListener('boh:login-intent', listenerA);
    window.removeEventListener('boh:login-intent', listenerB);
    return { intent, executions };
  });
  check(
    'B3 同一 id 的重复监听器只执行一次',
    duplicate.intent && duplicate.executions === 1,
    JSON.stringify(duplicate),
  );

  const missing = await page.evaluate(async () => {
    const p = window.__intentProbe;
    p.intents.rememberLoginIntent({ type: 'reply', postId: 'no-consumer-post' });
    const intent = p.intents.consumeLoginIntent();
    const result = await p.intents.deliverLoginIntent(intent, {
      navigate: async () => {},
      timeoutMs: 30,
      retryMs: 10,
    });
    return {
      result,
      diagnostic: JSON.parse(sessionStorage.getItem('boh_login_intent_delivery_v1')),
      remaining: p.intents.consumeLoginIntent(),
    };
  });
  check(
    'D1 无消费者明确诊断并清理，不静默丢失',
    missing.result.status === 'no-consumer' &&
      missing.diagnostic?.status === 'no-consumer' &&
      missing.remaining === null,
    JSON.stringify(missing),
  );

  const dangerous = await page.evaluate(() => {
    const p = window.__intentProbe;
    return [
      p.intents.rememberLoginIntent({ type: 'payment', amount: 100 }),
      p.intents.rememberLoginIntent({ type: 'delete', postId: 'post-1' }),
      p.intents.rememberLoginIntent({ type: 'report', postId: 'post-1' }),
      p.intents.consumeLoginIntent(),
    ];
  });
  check(
    'D2 支付/删除/举报不存储、不自动执行',
    dangerous.every((value) => value === false || value === null),
    JSON.stringify(dangerous),
  );
  check('E 浏览器无页面异常', pageErrors.length === 0, pageErrors.join(' | '));
} catch (error) {
  check('FATAL 探针执行', false, String(error?.stack || error));
} finally {
  await browser.close();
}

const failed = results.filter((result) => !result.pass).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
