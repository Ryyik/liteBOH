import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';

const args = process.argv.slice(2);
const distFlag = args.indexOf('--dist');
const distDir = distFlag >= 0 ? path.resolve(args[distFlag + 1]) : null;
const baseUrl = process.env.APUS_BASE_URL || 'http://[::1]:5174';
let failures = 0;

function check(condition, message) {
  if (condition) {
    console.log(`PASS ${message}`);
    return;
  }
  failures += 1;
  console.error(`FAIL ${message}`);
}

if (distDir) {
  const html = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(distDir, 'manifest.webmanifest'), 'utf8'));
  const headers = fs.readFileSync(path.join(distDir, '_headers'), 'utf8');
  const assetsDir = path.join(distDir, 'assets');
  const files = fs.readdirSync(assetsDir).map((file) => ({
    file,
    size: fs.statSync(path.join(assetsDir, file)).size,
  }));
  const webp = files.filter((item) => item.file.endsWith('.webp'));

  check(html.includes('<title>方块之家 Apus</title>'), 'build title uses BOH Apus');
  check(html.includes('property="og:image"'), 'build includes social image metadata');
  check(!html.includes('{{APUS_'), 'build has no unresolved brand placeholders');
  check(manifest.name === 'BOH Apus', 'manifest uses BOH Apus');
  check(manifest.icons?.length === 2, 'manifest includes 192/512 icons');
  check(
    /\/assets\/\*[\s\S]*max-age=31536000,\s*immutable/i.test(headers),
    'hashed assets are immutable',
  );
  check(webp.length <= 30, `WebP count stays lightweight (${webp.length})`);
  check(
    webp.reduce((sum, item) => sum + item.size, 0) <= 900_000,
    `WebP bytes stay lightweight (${webp.reduce((sum, item) => sum + item.size, 0)})`,
  );
}

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  serviceWorkers: 'block',
});
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(String(error)));

await page.addInitScript(() => {
  window.__apusLcp = [];
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      window.__apusLcp.push({
        time: Math.round(entry.startTime),
        tag: entry.element?.tagName,
        className: entry.element?.className,
      });
    }
  }).observe({ type: 'largest-contentful-paint', buffered: true });
});

await page.goto(baseUrl, { waitUntil: 'networkidle' });
check((await page.title()) === '方块之家 Apus', 'runtime title uses BOH Apus');
check(
  (await page.locator('meta[name="description"]').getAttribute('content'))?.includes('Apus'),
  'runtime description uses BOH Apus',
);

const axe = await new AxeBuilder({ page }).analyze();
check(axe.violations.length === 0, `axe has no violations (${axe.violations.length})`);

const menuButton = page.getByRole('button', { name: '打开菜单' });
await menuButton.click();
check(
  (await page.getByRole('button', { name: '关闭菜单' }).getAttribute('aria-expanded')) === 'true',
  'mobile menu exposes expanded state',
);
check(
  await page.evaluate(() => Boolean(document.activeElement?.closest('#apus-mobile-menu'))),
  'mobile menu moves focus into the menu',
);
await page.keyboard.press('Escape');
check(
  (await page.getByRole('button', { name: '打开菜单' }).getAttribute('aria-expanded')) === 'false',
  'Escape closes the mobile menu',
);
check(
  (await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))) === '打开菜单',
  'Escape returns focus to the menu button',
);

await page.getByRole('button', { name: '打开菜单' }).click();
await page.getByRole('button', { name: '登录', exact: true }).last().click();
const dialog = page.getByRole('dialog', { name: '登录方块之家' });
await dialog.waitFor();
check(
  await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))),
  'login dialog receives focus',
);
for (let index = 0; index < 8; index += 1) await page.keyboard.press('Tab');
check(
  await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))),
  'login dialog traps Tab focus',
);
await page.keyboard.press('Escape');
await page.waitForTimeout(350);
check((await dialog.count()) === 0, 'Escape closes the login dialog');

const lotteryRequests = [];
page.on('request', (request) => {
  if (request.resourceType() === 'fetch' && request.url().includes('get_community_lotteries')) {
    lotteryRequests.push(request.url());
  }
});
await page.getByRole('button', { name: '打开菜单' }).click();
await page.getByRole('button', { name: '抽奖', exact: true }).last().click();
await page.waitForLoadState('networkidle');
await page.waitForTimeout(300);
check(page.url().endsWith('#/lotteries'), 'lottery route opens inside Apus');
check(lotteryRequests.length === 1, `lottery route issues one RPC (${lotteryRequests.length})`);

const metrics = await page.evaluate(() => ({
  lcp: window.__apusLcp,
  resources: performance
    .getEntriesByType('resource')
    .map((entry) => ({ name: entry.name, transfer: entry.transferSize }))
    .sort((a, b) => b.transfer - a.transfer)
    .slice(0, 8),
}));
console.log('METRICS', JSON.stringify(metrics, null, 2));
check(pageErrors.length === 0, `no page errors (${pageErrors.length})`);

await browser.close();
console.log(`\nApus probe: ${failures === 0 ? 'PASS' : 'FAIL'} (${failures} failures)`);
process.exit(failures === 0 ? 0 : 1);
