// =====================================================================
// 探针：Cloud+ 双分区 —— 顶部 tab「帖子图片」（公开论坛图）与「手记」（私密）
//   + 多选固定顶栏/底部操作条 + 「完成」退出选择模式 + 手记发布面板
//
//   ⚠️ 主会话正在并行改 CloudPlusMain.vue；本探针按已约定的 DOM/交互契约写，
//   DOM 若与契约有差异，**只改顶部 SEL 常量**即可（其余断言全部引用 SEL）。
//
//   断言契约：
//     A. 默认「帖子图片」：`.album-tile-grid .gallery-tile` === 8（4 单图 + 2 双图摊平），
//        `.journal-card` === 0，纯文字手记不得进网格（`.tile-paper` 里不出现「手记」标题）
//     B. 「手记」tab：`.journal-feed .journal-card` === 4，每卡有日期、首卡有标题、
//        至少一卡含图，`.album-tile-grid` 不存在，页面无横向滚动
//     C. 多选：`.gallery-select-actions` / `.gallery-select-bar` fixed 且在视口内；
//        左上「完成」/ 右上「全选」；滚动后位置不变（容差 2px）；底部「下载/删除」初始
//        disabled，点第一张 tile 后出现「已选 1」或按钮启用；
//        点「完成」必须退出多选（actions/bar 消失、is-selectable=0、仍 8 格）
//     D. 手记发布面板：`.gallery-fab` 可点 → `.composer-panel` 出现，标题含「新手记」，
//        常驻 button（排除 .mood-chip）<= 4，四个关键控件存在，面板不超出视口，
//        无草稿点关闭不弹确认
//     E. 全流程零 pageerror
//
//   后端全 mock：boh_cloud_entries 返回 6 条 forum + 4 条 manual；
//   旧表（boh_note_entries / boh_cloud_share_channels）与 rpc 兜底空数组；
//   图片用 data:image/svg+xml，不依赖外网、不受 utils/db-image-url.js 改写影响。
//
//   ⚠️ 待主会话集成后运行；未集成时 A 起的断言会按契约报出具体缺失的 selector/值。
// =====================================================================
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.BASE || process.env.PROBE_BASE || 'http://localhost:5173';
const OUT = 'debug-screenshots';
fs.mkdirSync(OUT, { recursive: true });

// ── DOM / 交互契约选择器（集中在此，主会话集成后如有出入只改这一段）──
const SEL = {
  tabsRoot: '.cloud-segment-tabs',
  albumGrid: '.album-tile-grid',
  albumTile: '.album-tile-grid .gallery-tile',
  paper: '.album-tile-grid .tile-paper',
  selectableTile: '.gallery-tile.is-selectable',
  journalFeed: '.journal-feed',
  journalCard: '.journal-card',
  selectTrigger: '.album-select-trigger',
  selectActions: '.gallery-select-actions',
  selectAll: '.gallery-select-all',
  selectDone: '.gallery-select-done',
  selectBar: '.gallery-select-bar',
  selectDownload: '.gallery-select-download',
  selectDelete: '.gallery-select-delete',
  fab: '.gallery-fab',
  composerPanel: '.composer-panel',
  composerTitleInput: '.composer-title-input',
  composerTextInput: '.composer-text-input',
  composerSubmit: '.composer-submit',
  hiddenFileInput: '.hidden-file-input',
  composerClose: '.composer-close',
  moodChip: '.mood-chip',
};

const VIEWPORTS = [
  { n: '390x844', w: 390, h: 844 },
  { n: '1440x900', w: 1440, h: 900 },
  { n: '320x568', w: 320, h: 568 },
];

// ── Mock 数据 ────────────────────────────────────────────────────────
const USER_ID = '00ac36b4-6594-440f-a9c1-38b7bd47ee8b';
const COLORS = ['e5732f', '3f7fd4', '5aa86a', 'b4553f', '7a6bd6', 'c9a227', '2f8f8f', 'a34d8e'];
const svgUrl = (label, color) =>
  `data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'>` +
  `<rect width='240' height='240' fill='%23${color}'/>` +
  `<text x='120' y='152' font-size='92' font-family='sans-serif' text-anchor='middle' fill='white'>${label}</text>` +
  `</svg>`;

const imgBlock = (n) => ({
  type: 'image',
  url: svgUrl(n, COLORS[n % COLORS.length]),
  alt: `图 ${n}`,
  width: 240,
  height: 240,
  bytes: 2048,
});
const textBlock = (text) => ({ type: 'text', text });

const cloudRow = ({ id, date, title, blocks, source, mood = null, visibility = 'private' }) => {
  const textParts = blocks.filter((b) => b.type === 'text').map((b) => b.text);
  const firstImage = blocks.find((b) => b.type === 'image');
  const hasImage = Boolean(firstImage);
  const hasText = textParts.length > 0;
  return {
    id,
    user_id: USER_ID,
    entry_date: date,
    legacy_note_date: null,
    title,
    entry_type: hasImage && hasText ? 'mixed' : hasImage ? 'image' : 'text',
    visibility,
    content_text: textParts.join('\n\n'),
    content_blocks: blocks,
    cover_image_url: firstImage?.url || '',
    mood,
    source,
    created_at: `${date}T08:00:00Z`,
    updated_at: `${date}T08:00:00Z`,
  };
};

// 手记 4 条（source: 'manual'）：纯文字 / 文字+1 图 / 文字+3 图 / 纯图
// 帖子图片 6 条（source: 'forum'，公开）：4 单图 + 2 双图 ⇒ 期望网格 8 格
// 按 entry_date 降序返回（模拟服务端列表顺序）
const CLOUD_ROWS = [
  cloudRow({
    id: '33333304-3333-4333-8333-333333333304',
    date: '2026-12-15',
    title: '手记 D',
    blocks: [imgBlock(5)],
    mood: '开心',
    source: 'manual',
  }),
  cloudRow({
    id: '33333303-3333-4333-8333-333333333303',
    date: '2026-12-14',
    title: '手记 C',
    blocks: [textBlock('手记 C 的正文：今天的三个瞬间。'), imgBlock(2), imgBlock(3), imgBlock(4)],
    mood: '期待',
    source: 'manual',
  }),
  cloudRow({
    id: '33333302-3333-4333-8333-333333333302',
    date: '2026-12-13',
    title: '手记 B',
    blocks: [textBlock('手记 B 的正文：写了一段，配了一张图。'), imgBlock(1)],
    mood: '平静',
    source: 'manual',
  }),
  cloudRow({
    id: '33333301-3333-4333-8333-333333333301',
    date: '2026-12-12',
    title: '手记 A',
    blocks: [textBlock('手记 A 的正文：今天只写了几句话。')],
    mood: '开心',
    source: 'manual',
  }),
  cloudRow({
    id: '22222206-2222-4222-8222-222222222206',
    date: '2026-12-06',
    title: '论坛图 6',
    blocks: [imgBlock(12)],
    source: 'forum',
    visibility: 'public',
  }),
  cloudRow({
    id: '22222205-2222-4222-8222-222222222205',
    date: '2026-12-05',
    title: '论坛图 5',
    blocks: [imgBlock(10), imgBlock(11)],
    source: 'forum',
    visibility: 'public',
  }),
  cloudRow({
    id: '22222204-2222-4222-8222-222222222204',
    date: '2026-12-04',
    title: '论坛图 4',
    blocks: [imgBlock(9)],
    source: 'forum',
    visibility: 'public',
  }),
  cloudRow({
    id: '22222203-2222-4222-8222-222222222203',
    date: '2026-12-03',
    title: '论坛图 3',
    blocks: [imgBlock(7), imgBlock(8)],
    source: 'forum',
    visibility: 'public',
  }),
  cloudRow({
    id: '22222202-2222-4222-8222-222222222202',
    date: '2026-12-02',
    title: '论坛图 2',
    blocks: [imgBlock(6)],
    source: 'forum',
    visibility: 'public',
  }),
  cloudRow({
    id: '22222201-2222-4222-8222-222222222201',
    date: '2026-12-01',
    title: '论坛图 1',
    blocks: [imgBlock(13)],
    source: 'forum',
    visibility: 'public',
  }),
];

const EXPECTED_POST_TILES = 8; // 4 单图 + 2 双图摊平
const EXPECTED_JOURNAL_CARDS = 4;

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass: Boolean(pass) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
};

const jsonHeaders = (count) => ({
  'content-type': 'application/json',
  'content-range': `0-${Math.max(count - 1, 0)}/${count}`,
});

const waitFor = async (page, fn, arg, timeout = 8000) => {
  try {
    await page.waitForFunction(fn, arg, { timeout });
    return true;
  } catch {
    return false;
  }
};

const inViewport = (rect, vw, vh) =>
  Boolean(rect) && rect.top >= 0 && rect.left >= 0 && rect.bottom <= vh && rect.right <= vw;

// ── 页面读取工具（选择器全部来自 SEL）────────────────────────────────
const readTabs = (page) =>
  page.evaluate((sel) => {
    const root = document.querySelector(sel.tabsRoot);
    if (!root) return { exists: false, labels: [] };
    const nodes = [...root.querySelectorAll('button, [role="radio"], [role="tab"]')];
    const labels = nodes
      .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    return { exists: true, labels };
  }, SEL);

const clickTab = (page, label) =>
  page.evaluate(
    ({ sel, label }) => {
      const root = document.querySelector(sel.tabsRoot);
      if (!root) return { ok: false, why: `missing ${sel.tabsRoot}` };
      const nodes = [...root.querySelectorAll('button, [role="radio"], [role="tab"]')];
      const target = nodes.find((el) => (el.textContent || '').replace(/\s+/g, '').includes(label));
      if (!target) {
        return {
          ok: false,
          why: `tab "${label}" not found among ${JSON.stringify(
            nodes.map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim()),
          )}`,
        };
      }
      target.click();
      return { ok: true };
    },
    { sel: SEL, label },
  );

const readPostGrid = (page) =>
  page.evaluate((sel) => {
    const grid = document.querySelector(sel.albumGrid);
    const tiles = grid ? [...grid.querySelectorAll('.gallery-tile')] : [];
    const papers = grid ? [...grid.querySelectorAll('.tile-paper')] : [];
    const paperTexts = papers.map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim());
    const journalTitleInPapers = paperTexts.filter((text) => /手记/.test(text));
    return {
      gridExists: Boolean(grid),
      tiles: tiles.length,
      papers: papers.length,
      paperTexts: paperTexts.slice(0, 5),
      journalTitleInPapers: journalTitleInPapers.length,
      journalCards: document.querySelectorAll(sel.journalCard).length,
    };
  }, SEL);

const readJournal = (page) =>
  page.evaluate((sel) => {
    const cards = [...document.querySelectorAll(sel.journalCard)];
    const cardsInfo = cards.map((card) => {
      const text = (card.innerText || '').replace(/\s+/g, ' ').trim();
      const dateEl = card.querySelector('[class*="date" i]');
      const dateText = (dateEl?.textContent || '').replace(/\s+/g, ' ').trim();
      const titleEl = card.querySelector('[class*="title" i], h1, h2, h3, h4, h5');
      const titleText = (titleEl?.textContent || '').replace(/\s+/g, ' ').trim();
      const imgs = [...card.querySelectorAll('img')];
      const hasDateText =
        dateText.length > 0 ||
        /\d{4}\s*年|\d{1,2}\s*月\s*\d{1,2}\s*日|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}/.test(
          text,
        );
      return {
        dateText,
        hasDateText,
        titleText,
        text: text.slice(0, 80),
        imgs: imgs.length,
      };
    });
    return {
      feedExists: Boolean(document.querySelector(sel.journalFeed)),
      cards: cards.length,
      cardsInfo,
      imgTotal: document.querySelectorAll(`${sel.journalCard} img`).length,
      albumGridExists: Boolean(document.querySelector(sel.albumGrid)),
      albumGridTiles: document.querySelectorAll(sel.albumTile).length,
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  }, SEL);

const readSelectState = (page) =>
  page.evaluate((sel) => {
    const rectOf = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        top: +r.top.toFixed(2),
        left: +r.left.toFixed(2),
        right: +r.right.toFixed(2),
        bottom: +r.bottom.toFixed(2),
        width: +r.width.toFixed(2),
        height: +r.height.toFixed(2),
      };
    };
    const centerXOf = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return +((r.left + r.right) / 2).toFixed(2);
    };
    const posOf = (el) => (el ? getComputedStyle(el).position : null);
    const textOf = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
    const isDisabled = (el) => Boolean(el && (el.disabled || el.hasAttribute('disabled')));
    const actions = document.querySelector(sel.selectActions);
    const done = document.querySelector(sel.selectDone);
    const selectAll = document.querySelector(sel.selectAll);
    const bar = document.querySelector(sel.selectBar);
    const download = document.querySelector(sel.selectDownload);
    const del = document.querySelector(sel.selectDelete);
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      scrollY: window.scrollY,
      maxScroll: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
      actions: { exists: Boolean(actions), position: posOf(actions), rect: rectOf(actions) },
      done: {
        exists: Boolean(done),
        text: textOf(done),
        position: posOf(done),
        rect: rectOf(done),
        centerX: centerXOf(done),
      },
      selectAll: {
        exists: Boolean(selectAll),
        text: textOf(selectAll),
        position: posOf(selectAll),
        rect: rectOf(selectAll),
        centerX: centerXOf(selectAll),
      },
      bar: { exists: Boolean(bar), position: posOf(bar), rect: rectOf(bar) },
      download: {
        exists: Boolean(download),
        disabled: download ? isDisabled(download) : null,
        text: textOf(download),
        rect: rectOf(download),
      },
      delete: {
        exists: Boolean(del),
        disabled: del ? isDisabled(del) : null,
        text: textOf(del),
        rect: rectOf(del),
      },
      selectableTiles: document.querySelectorAll(sel.selectableTile).length,
      hasSelectedOneText: /已选\s*1(?!\d)/.test(document.body.innerText || ''),
    };
  }, SEL);

const readFab = (page) =>
  page.evaluate((sel) => {
    const fab = document.querySelector(sel.fab);
    if (!fab) return { exists: false, clickable: false, detail: `missing ${sel.fab}` };
    const cs = getComputedStyle(fab);
    const r = fab.getBoundingClientRect();
    const visible =
      cs.display !== 'none' &&
      cs.visibility !== 'hidden' &&
      Number(cs.opacity) > 0 &&
      r.width > 0 &&
      r.height > 0;
    const clickable = visible && cs.pointerEvents !== 'none' && !fab.disabled;
    return {
      exists: true,
      clickable,
      detail:
        `visible=${visible} pointerEvents=${cs.pointerEvents} disabled=${Boolean(fab.disabled)} ` +
        `text="${(fab.textContent || '').replace(/\s+/g, ' ').trim()}" ` +
        `rect=${JSON.stringify({
          top: +r.top.toFixed(1),
          left: +r.left.toFixed(1),
          bottom: +r.bottom.toFixed(1),
          right: +r.right.toFixed(1),
        })}`,
    };
  }, SEL);

const readComposer = (page) =>
  page.evaluate((sel) => {
    const panel = document.querySelector(sel.composerPanel);
    if (!panel) return { exists: false };
    const r = panel.getBoundingClientRect();
    const heading = panel.querySelector('h1, h2, h3, h4');
    const panelText = (panel.innerText || '').replace(/\s+/g, ' ').trim();
    const residentButtons = [...panel.querySelectorAll('button')].filter(
      (b) => !b.classList.contains('mood-chip'),
    ).length;
    return {
      exists: true,
      headingText: (heading?.textContent || '').replace(/\s+/g, ' ').trim(),
      textHasNewJournal: /新手记/.test(panelText),
      textSnippet: panelText.slice(0, 80),
      residentButtons,
      moodChips: panel.querySelectorAll(sel.moodChip).length,
      hasTitleInput: Boolean(document.querySelector(sel.composerTitleInput)),
      hasTextInput: Boolean(document.querySelector(sel.composerTextInput)),
      hasSubmit: Boolean(document.querySelector(sel.composerSubmit)),
      hasFileInput: Boolean(document.querySelector(sel.hiddenFileInput)),
      rect: {
        top: +r.top.toFixed(1),
        left: +r.left.toFixed(1),
        right: +r.right.toFixed(1),
        bottom: +r.bottom.toFixed(1),
        width: +r.width.toFixed(1),
        height: +r.height.toFixed(1),
      },
      vw: window.innerWidth,
      vh: window.innerHeight,
    };
  }, SEL);

const openCloudJournalPage = async (page) => {
  await page.goto(`${BASE}/#/user-space?tab=settings`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, {
    timeout: 30000,
  });
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    pinia.state.value.auth.isLoggedIn = true;
    Object.assign(pinia.state.value.auth.userInfo, {
      id: '00ac36b4-6594-440f-a9c1-38b7bd47ee8b',
      username: 'probe_user',
      role: 'user',
    });
  });
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    document
      .querySelector('#app')
      .__vue_app__.config.globalProperties.$router.push('/user-space/note');
  });
};

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});

try {
  for (const vp of VIEWPORTS) {
    const ctx = await browser.newContext({
      viewport: { width: vp.w, height: vp.h },
      hasTouch: vp.w < 700,
      deviceScaleFactor: 2,
    });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    const p = (s) => `[${vp.n}] ${s}`;

    try {
      // ── 后端全 mock ──────────────────────────────────────────────
      await page.route('**/rest/v1/boh_cloud_entries*', (route) =>
        route.fulfill({
          status: 200,
          headers: jsonHeaders(CLOUD_ROWS.length),
          body: JSON.stringify(CLOUD_ROWS),
        }),
      );
      for (const table of ['boh_note_entries', 'boh_cloud_share_channels']) {
        await page.route(`**/rest/v1/${table}*`, (route) =>
          route.fulfill({ status: 200, headers: jsonHeaders(0), body: '[]' }),
        );
      }
      // rpc 兜底空数组，避免真实网络
      await page.route('**/rest/v1/rpc/**', (route) =>
        route.fulfill({ status: 200, headers: jsonHeaders(0), body: '[]' }),
      );

      // 干净起点：清掉列数记忆与本地内容缓存
      await page.addInitScript(() => {
        try {
          localStorage.removeItem('boh-cloud-album-columns');
          Object.keys(localStorage)
            .filter((key) => key.startsWith('boh_cloud_entries_cache'))
            .forEach((key) => localStorage.removeItem(key));
        } catch {
          /* ignore */
        }
      });

      await openCloudJournalPage(page);

      // ── A. 默认「帖子图片」zone ──────────────────────────────────
      const tabsReady = await waitFor(
        page,
        (sel) => {
          const root = document.querySelector(sel.tabsRoot);
          if (!root) return false;
          const text = root.textContent || '';
          return text.includes('帖子图片') && text.includes('手记');
        },
        SEL,
        15000,
      );
      const tabsInfo = await readTabs(page);
      const hasPostTab = tabsInfo.labels.some((label) => label.includes('帖子图片'));
      const hasJournalTab = tabsInfo.labels.some((label) => label.includes('手记'));
      check(
        p('A 顶部 tabs 存在且含「帖子图片」「手记」'),
        tabsReady && tabsInfo.exists && hasPostTab && hasJournalTab,
        `root=${SEL.tabsRoot} exists=${tabsInfo.exists} labels=${JSON.stringify(tabsInfo.labels)}`,
      );
      if (!tabsInfo.exists) {
        await page
          .screenshot({ path: `${OUT}/probe-cloud-journal-${vp.n}-fail-tabs.png` })
          .catch(() => {});
        continue;
      }

      await waitFor(page, (sel) => document.querySelectorAll(sel.albumTile).length > 0, SEL, 15000);
      await page.waitForTimeout(300);
      const postDefault = await readPostGrid(page);

      check(
        p(`A 默认内容为帖子图片（.album-tile-grid .gallery-tile === ${EXPECTED_POST_TILES}）`),
        postDefault.tiles === EXPECTED_POST_TILES,
        `selector="${SEL.albumTile}" tiles=${postDefault.tiles} 期望=${EXPECTED_POST_TILES} gridExists=${postDefault.gridExists}`,
      );
      check(
        p('A 帖子图片默认视图中 .journal-card 数量为 0'),
        postDefault.journalCards === 0,
        `selector="${SEL.journalCard}" count=${postDefault.journalCards}`,
      );
      check(
        p('A 纯文字手记不进帖子图片网格（.tile-paper 无「手记」标题）'),
        postDefault.papers === 0 && postDefault.journalTitleInPapers === 0,
        `selector="${SEL.paper}" papers=${postDefault.papers} journalTitlesInPapers=${postDefault.journalTitleInPapers} sample=${JSON.stringify(postDefault.paperTexts)}`,
      );
      await page
        .screenshot({ path: `${OUT}/probe-cloud-journal-${vp.n}-posts.png` })
        .catch(() => {});

      // ── B. 「手记」tab ───────────────────────────────────────────
      const journalTabClick = await clickTab(page, '手记');
      check(
        p('B 点击「手记」tab'),
        journalTabClick.ok,
        journalTabClick.ok ? '' : journalTabClick.why,
      );
      let journalReady = false;
      if (journalTabClick.ok) {
        journalReady = await waitFor(
          page,
          (sel) => document.querySelectorAll(`${sel.journalFeed} ${sel.journalCard}`).length > 0,
          SEL,
          10000,
        );
        await page.waitForTimeout(400);
      }
      const journal = await readJournal(page);

      check(
        p(`B 手记卡片数量 === ${EXPECTED_JOURNAL_CARDS}`),
        journal.cards === EXPECTED_JOURNAL_CARDS,
        `ready=${journalReady} feed=${journal.feedExists} selector="${SEL.journalCard}" cards=${journal.cards} 期望=${EXPECTED_JOURNAL_CARDS}`,
      );
      check(
        p('B 每张手记卡都有非空日期文案'),
        journal.cards > 0 && journal.cardsInfo.every((card) => card.hasDateText),
        `dates=${JSON.stringify(journal.cardsInfo.map((card) => card.dateText || card.text.slice(0, 24)))}`,
      );
      const firstJournalCard = journal.cardsInfo[0] || null;
      check(
        p('B 首张手记卡有标题文本'),
        Boolean(firstJournalCard) &&
          (firstJournalCard.titleText.length > 0 || /手记/.test(firstJournalCard.text)),
        firstJournalCard
          ? `title="${firstJournalCard.titleText}" text="${firstJournalCard.text}"`
          : '没有找到任何 .journal-card',
      );
      check(
        p(`B 至少一张手记卡含图片（.journal-card img > 0）`),
        journal.imgTotal > 0,
        `selector="${SEL.journalCard} img" imgTotal=${journal.imgTotal}`,
      );
      check(
        p('B 手记视图下 .album-tile-grid 不存在'),
        journal.albumGridExists === false,
        `selector="${SEL.albumGrid}" exists=${journal.albumGridExists} tiles=${journal.albumGridTiles}`,
      );
      check(
        p('B 手记视图页面无横向滚动'),
        journal.overflowX === false,
        `scrollWidth=${journal.scrollWidth} innerWidth=${journal.innerWidth} overflowX=${journal.overflowX}`,
      );
      await page
        .screenshot({ path: `${OUT}/probe-cloud-journal-${vp.n}-journal.png` })
        .catch(() => {});

      // ── C. 切回「帖子图片」→ 多选固定控件 + 完成回归 ─────────────
      const postsTabClick = await clickTab(page, '帖子图片');
      if (postsTabClick.ok) {
        await waitFor(
          page,
          (sel) => document.querySelectorAll(sel.albumTile).length === sel.expected,
          { ...SEL, expected: EXPECTED_POST_TILES },
          8000,
        );
        await page.waitForTimeout(250);
      }
      const backPosts = await readPostGrid(page);
      check(
        p('C 切回「帖子图片」（仍 8 格、无 journal 卡）'),
        postsTabClick.ok && backPosts.tiles === EXPECTED_POST_TILES && backPosts.journalCards === 0,
        postsTabClick.ok
          ? `tiles=${backPosts.tiles} journalCards=${backPosts.journalCards}`
          : postsTabClick.why,
      );

      await page.evaluate(() => window.scrollTo(0, 600));
      await page.waitForTimeout(200);
      const preSelectScroll = await page.evaluate(() => ({
        scrollY: window.scrollY,
        scrollHeight: document.documentElement.scrollHeight,
        innerHeight: window.innerHeight,
      }));

      const trigger = await page.evaluate((sel) => {
        const btn = document.querySelector(sel.selectTrigger);
        if (!btn) return { ok: false, why: `missing ${sel.selectTrigger}` };
        btn.click();
        return { ok: true };
      }, SEL);
      if (trigger.ok) {
        await waitFor(
          page,
          (sel) =>
            Boolean(document.querySelector(sel.selectActions)) ||
            Boolean(document.querySelector(sel.selectBar)),
          SEL,
          3000,
        );
        await page.waitForTimeout(250);
      }
      const selectBefore = await readSelectState(page);
      check(
        p('C 滚到 600 后点击 .album-select-trigger 进入多选'),
        trigger.ok && (selectBefore.actions.exists || selectBefore.bar.exists),
        trigger.ok
          ? `actions=${selectBefore.actions.exists} bar=${selectBefore.bar.exists} scrollY=${selectBefore.scrollY} preScrollY=${preSelectScroll.scrollY}`
          : `${trigger.why} scrollY=${preSelectScroll.scrollY} scrollHeight=${preSelectScroll.scrollHeight} vh=${preSelectScroll.innerHeight}`,
      );

      check(
        p('C .gallery-select-actions 存在且 position: fixed'),
        selectBefore.actions.exists && selectBefore.actions.position === 'fixed',
        `selector="${SEL.selectActions}" exists=${selectBefore.actions.exists} position=${selectBefore.actions.position} rect=${JSON.stringify(selectBefore.actions.rect)}`,
      );

      const doneInView = inViewport(selectBefore.done.rect, selectBefore.vw, selectBefore.vh);
      check(
        p('C 「完成」按钮存在、文案含「完成」且在视口内'),
        selectBefore.done.exists && /完成/.test(selectBefore.done.text) && doneInView,
        `selector="${SEL.selectDone}" exists=${selectBefore.done.exists} text="${selectBefore.done.text}" rect=${JSON.stringify(selectBefore.done.rect)} vw=${selectBefore.vw} vh=${selectBefore.vh}`,
      );

      const allInView = inViewport(selectBefore.selectAll.rect, selectBefore.vw, selectBefore.vh);
      check(
        p('C 「全选」按钮存在、文案含「全选」且在视口内'),
        selectBefore.selectAll.exists && /全选/.test(selectBefore.selectAll.text) && allInView,
        `selector="${SEL.selectAll}" exists=${selectBefore.selectAll.exists} text="${selectBefore.selectAll.text}" rect=${JSON.stringify(selectBefore.selectAll.rect)} vw=${selectBefore.vw} vh=${selectBefore.vh}`,
      );

      check(
        p('C 左上/右上几何（完成在左半区、全选在右半区、同一顶栏）'),
        selectBefore.done.exists &&
          selectBefore.selectAll.exists &&
          selectBefore.done.centerX < selectBefore.vw / 2 &&
          selectBefore.selectAll.centerX > selectBefore.vw / 2 &&
          Math.abs(selectBefore.done.rect.top - selectBefore.selectAll.rect.top) < 40,
        `done.centerX=${selectBefore.done.centerX} selectAll.centerX=${selectBefore.selectAll.centerX} vw=${selectBefore.vw} done.top=${selectBefore.done.rect?.top} selectAll.top=${selectBefore.selectAll.rect?.top}`,
      );

      // 滚动不变性：若当前已经滚下去了，先回顶抓一次真实位移，再滚回 600
      let selectMid = null;
      if (selectBefore.scrollY > 0) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(180);
        selectMid = await readSelectState(page);
      }
      await page.evaluate(() => window.scrollTo(0, 600));
      await page.waitForTimeout(180);
      const selectAfter = await readSelectState(page);

      const rectClose = (a, b) =>
        Boolean(a && b) && ['top', 'left', 'right'].every((k) => Math.abs(a[k] - b[k]) <= 2);
      const midStable =
        !selectMid ||
        (rectClose(selectMid.done.rect, selectBefore.done.rect) &&
          rectClose(selectMid.selectAll.rect, selectBefore.selectAll.rect));
      const afterStable =
        rectClose(selectAfter.done.rect, selectBefore.done.rect) &&
        rectClose(selectAfter.selectAll.rect, selectBefore.selectAll.rect);
      const afterVisible =
        inViewport(selectAfter.done.rect, selectAfter.vw, selectAfter.vh) &&
        inViewport(selectAfter.selectAll.rect, selectAfter.vw, selectAfter.vh);
      check(
        p('C 滚动后「完成」「全选」位置保持（fixed 不随文档滚走，容差 2px）'),
        selectBefore.done.exists &&
          selectBefore.selectAll.exists &&
          midStable &&
          afterStable &&
          afterVisible,
        `scrollY: before=${selectBefore.scrollY}${selectMid ? ` → mid=${selectMid.scrollY}` : ''} → after=${selectAfter.scrollY} (max=${selectAfter.maxScroll}); ` +
          `done before=${JSON.stringify(selectBefore.done.rect)} after=${JSON.stringify(selectAfter.done.rect)}; ` +
          `selectAll before=${JSON.stringify(selectBefore.selectAll.rect)} after=${JSON.stringify(selectAfter.selectAll.rect)}`,
      );

      check(
        p('C .gallery-select-bar 存在且 position: fixed'),
        selectAfter.bar.exists && selectAfter.bar.position === 'fixed',
        `selector="${SEL.selectBar}" exists=${selectAfter.bar.exists} position=${selectAfter.bar.position} rect=${JSON.stringify(selectAfter.bar.rect)}`,
      );

      const barInView = inViewport(selectAfter.bar.rect, selectAfter.vw, selectAfter.vh);
      const barButtonsInView =
        inViewport(selectAfter.download.rect, selectAfter.vw, selectAfter.vh) &&
        inViewport(selectAfter.delete.rect, selectAfter.vw, selectAfter.vh);
      check(
        p('C 底部操作条含「下载」「删除」且在视口内'),
        selectAfter.download.exists && selectAfter.delete.exists && barInView && barButtonsInView,
        `download.exists=${selectAfter.download.exists} delete.exists=${selectAfter.delete.exists} bar=${JSON.stringify(selectAfter.bar.rect)} download=${JSON.stringify(selectAfter.download.rect)} delete=${JSON.stringify(selectAfter.delete.rect)} vw=${selectAfter.vw} vh=${selectAfter.vh}`,
      );

      check(
        p('C 未选图时「下载」「删除」初始 disabled'),
        selectAfter.download.exists &&
          selectAfter.delete.exists &&
          selectAfter.download.disabled === true &&
          selectAfter.delete.disabled === true,
        `download.disabled=${selectAfter.download.disabled} delete.disabled=${selectAfter.delete.disabled}`,
      );

      await page
        .screenshot({ path: `${OUT}/probe-cloud-journal-${vp.n}-select.png` })
        .catch(() => {});

      const pick = await page.evaluate((sel) => {
        const tile =
          document.querySelector(sel.selectableTile) || document.querySelector(sel.albumTile);
        if (!tile) return { ok: false, why: `missing ${sel.selectableTile} / ${sel.albumTile}` };
        tile.click();
        return { ok: true };
      }, SEL);
      await page.waitForTimeout(200);
      const picked = await readSelectState(page);
      const buttonsEnabled =
        picked.download.exists &&
        picked.delete.exists &&
        picked.download.disabled === false &&
        picked.delete.disabled === false;
      check(
        p('C 点第一张图后出现「已选 1」或下载/删除按钮启用'),
        pick.ok && (picked.hasSelectedOneText || buttonsEnabled),
        pick.ok
          ? `已选1=${picked.hasSelectedOneText} download.disabled=${picked.download.disabled} delete.disabled=${picked.delete.disabled}`
          : pick.why,
      );

      // ── 关键回归：点「完成」必须退出多选 ────────────────────────
      const doneClick = await page.evaluate((sel) => {
        const btn = document.querySelector(sel.selectDone);
        if (!btn) return { ok: false, why: `missing ${sel.selectDone}` };
        btn.click();
        return { ok: true };
      }, SEL);
      if (doneClick.ok) {
        await waitFor(
          page,
          (sel) =>
            !document.querySelector(sel.selectActions) && !document.querySelector(sel.selectBar),
          SEL,
          3000,
        );
        await page.waitForTimeout(200);
      }
      const exited = await page.evaluate(
        (sel) => ({
          actions: document.querySelectorAll(sel.selectActions).length,
          bar: document.querySelectorAll(sel.selectBar).length,
          selectable: document.querySelectorAll(sel.selectableTile).length,
          tiles: document.querySelectorAll(sel.albumTile).length,
          journalCards: document.querySelectorAll(sel.journalCard).length,
        }),
        SEL,
      );

      check(
        p('C 点「完成」后 .gallery-select-actions 与 .gallery-select-bar 都消失'),
        doneClick.ok && exited.actions === 0 && exited.bar === 0,
        doneClick.ok ? `selectActions=${exited.actions} selectBar=${exited.bar}` : doneClick.why,
      );
      check(
        p('C 点「完成」后 .gallery-tile.is-selectable 数量为 0'),
        doneClick.ok && exited.selectable === 0,
        `selector="${SEL.selectableTile}" count=${exited.selectable}`,
      );
      check(
        p(`C 点「完成」后仍停留在帖子图片网格（${EXPECTED_POST_TILES} 格）`),
        doneClick.ok && exited.tiles === EXPECTED_POST_TILES && exited.journalCards === 0,
        `selector="${SEL.albumTile}" tiles=${exited.tiles} journalCards=${exited.journalCards}`,
      );

      // ── D. 手记发布面板 / 上传 UI ────────────────────────────────
      const journalTabAgain = await clickTab(page, '手记');
      let journalAgainReady = false;
      if (journalTabAgain.ok) {
        journalAgainReady = await waitFor(
          page,
          (sel) => document.querySelectorAll(sel.journalCard).length > 0,
          SEL,
          8000,
        );
        await page.waitForTimeout(250);
      }
      const fab = await readFab(page);
      check(
        p('D 手记 tab 有可点的 .gallery-fab（新建手记入口）'),
        journalTabAgain.ok && journalAgainReady && fab.clickable,
        journalTabAgain.ok
          ? `journalCardsReady=${journalAgainReady} ${fab.detail}`
          : journalTabAgain.why,
      );

      const fabClick = await page.evaluate((sel) => {
        const btn = document.querySelector(sel.fab);
        if (!btn) return { ok: false, why: `missing ${sel.fab}` };
        btn.click();
        return { ok: true };
      }, SEL);
      let panelOpened = false;
      if (fabClick.ok) {
        panelOpened = await waitFor(
          page,
          (sel) => Boolean(document.querySelector(sel.composerPanel)),
          SEL,
          4000,
        );
        if (panelOpened) await page.waitForTimeout(400);
      }
      const composer = await readComposer(page);
      check(
        p('D 点击 .gallery-fab 后出现 .composer-panel'),
        fabClick.ok && panelOpened && composer.exists,
        fabClick.ok ? `panelOpened=${panelOpened} exists=${composer.exists}` : fabClick.why,
      );

      if (composer.exists) {
        check(
          p('D 发布面板标题含「新手记」'),
          composer.textHasNewJournal || /新手记/.test(composer.headingText),
          `heading="${composer.headingText}" textHasNewJournal=${composer.textHasNewJournal} text="${composer.textSnippet}"`,
        );
        check(
          p('D 常驻 button 数（排除 .mood-chip）<= 4'),
          composer.residentButtons <= 4,
          `resident=${composer.residentButtons} moodChips=${composer.moodChips}`,
        );
        const missingControls = [
          composer.hasTitleInput ? null : SEL.composerTitleInput,
          composer.hasTextInput ? null : SEL.composerTextInput,
          composer.hasSubmit ? null : SEL.composerSubmit,
          composer.hasFileInput ? null : SEL.hiddenFileInput,
        ].filter(Boolean);
        check(
          p(
            'D .composer-title-input / .composer-text-input / .composer-submit / .hidden-file-input 存在',
          ),
          missingControls.length === 0,
          missingControls.length ? `missing=${missingControls.join(', ')}` : '四个控件均存在',
        );
        check(
          p('D .composer-panel 不超出视口'),
          composer.rect.top >= 0 &&
            composer.rect.left >= 0 &&
            composer.rect.bottom <= composer.vh &&
            composer.rect.right <= composer.vw,
          `rect=${JSON.stringify(composer.rect)} vw=${composer.vw} vh=${composer.vh}`,
        );
        await page
          .screenshot({ path: `${OUT}/probe-cloud-journal-${vp.n}-composer.png` })
          .catch(() => {});
      } else {
        check(p('D 发布面板标题含「新手记」'), false, `missing ${SEL.composerPanel}`);
        check(p('D 常驻 button 数（排除 .mood-chip）<= 4'), false, `missing ${SEL.composerPanel}`);
        check(
          p(
            'D .composer-title-input / .composer-text-input / .composer-submit / .hidden-file-input 存在',
          ),
          false,
          `missing ${SEL.composerPanel}`,
        );
        check(p('D .composer-panel 不超出视口'), false, `missing ${SEL.composerPanel}`);
      }

      const closeClick = await page.evaluate((sel) => {
        const btn = document.querySelector(sel.composerClose);
        if (!btn) return { ok: false, why: `missing ${sel.composerClose}` };
        btn.click();
        return { ok: true };
      }, SEL);
      let panelClosed = false;
      if (closeClick.ok) {
        panelClosed = await waitFor(
          page,
          (sel) => !document.querySelector(sel.composerPanel),
          SEL,
          2500,
        );
        await page.waitForTimeout(250);
      }
      const closeState = await page.evaluate(
        (sel) => ({
          panelGone: !document.querySelector(sel.composerPanel),
          confirmModal: Boolean(document.querySelector('.confirm-modal')),
        }),
        SEL,
      );
      check(
        p('D 无草稿点 .composer-close 不弹确认且面板关闭'),
        closeClick.ok && panelClosed && closeState.panelGone && !closeState.confirmModal,
        closeClick.ok
          ? `panelGone=${closeState.panelGone} confirmModal=${closeState.confirmModal}`
          : closeClick.why,
      );
    } catch (error) {
      check(p('探针流程未中断'), false, String(error?.message || error));
    } finally {
      check(p('E 全流程零页面错误'), errs.length === 0, errs.slice(0, 2).join(' | ') || '无');
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.pass).length;
console.log(`\nCloud+ 帖子图片/手记：${results.length - failed}/${results.length} PASS`);
process.exit(failed > 0 ? 1 : 0);
