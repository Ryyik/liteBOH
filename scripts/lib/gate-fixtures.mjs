/**
 * gate-fixtures.mjs — 门禁自检的**违规样本**声明
 *
 * 背景：本仓库出过两次「检查在跑、但永远绿」——
 *   ① check-project-structure 只过滤 .js，而路由全是 .ts → 53 条一条没查，却输出 clean；
 *   ② check:dark-tokens 跑在观察档（总量上升只打 ⚠️，exit 0）→ 永不阻断任何构建。
 * 两者都表现为「CI 全绿」。假绿是静默的，靠人盯是盯不住的。
 *
 * 所以每道门禁都要能回答一个问题：**「你凭什么证明自己会红？」**
 * 本文件就是那些证据。每条 fixture 声明「怎么造一个已知违规」，由
 * scripts/check-gates-self-test.mjs 注入 → 跑门禁 → 断言退出码非 0 → 撤销。
 *
 * 写 fixture 的三条纪律：
 *   1. **prepare() 必须返回 restore()**，且 restore 幂等 —— 崩溃时也要能还原干净；
 *   2. **注入必须真的改变内容**（editFile 会断言），否则 fixture 会静默失效，
 *      那种「样本没生效、门禁自然绿」的假阳性比没有自检更糟；
 *   3. 优先选**破坏面最小**的落点：能新建临时文件就别改已有文件，能改注释外的
 *      末行就别动文件中部。
 *
 * ⚠️ 第四条（2026-09-28 补，代价是一条 fixture 静默失效半天）：**落点名字要一眼看出是样本。**
 *    `SIGKILL` / 沙箱半跑会绕过所有信号与 exit 兜底，把样本文件留在工作区。此时：
 *   ① 若落点用的是真实名字（如 `src/views/Home.vue`），残留**看起来就是一个正常文件**，
 *      却让 `check:views` 在工作区里长期变红，没人能一眼看出源头；
 *   ② `createFile` 的存在性守卫会让该 fixture **永久失效**（每次自检都报「注入失败」）。
 *    所以：落点一律用 `__gates_probe*` 这类不可能被真实文件占用的名字，且 `createFile`
 *    对「内容与本样本逐字节相同」的残留**收编自愈**（见 createFile 注释）。
 */
import { readFileSync, writeFileSync, rmSync, rmdirSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { scanDarkTokens } from './dark-token-counter.mjs';

/** 暗色裸色基线文件（相对仓库根）。与 check-dark-tokens.mjs 指向同一份，勿各写一份。 */
const BUDGET_FILE = 'scripts/dark-token-budget.json';

/** doc-truth 的落点：必读面主文件（module 顶部声明一次，别在 fixture 里写第二份路径）。 */
const AGENTS_DOC = 'AGENTS.md';

/**
 * 改写已有文件，返回还原函数。
 * 若 mutate 没改变任何内容 → 抛错（说明 fixture 已失效，例如上游把锚点改了）。
 */
const editFile = (file, mutate, label) => {
  if (!existsSync(file)) throw new Error(`落点不存在：${file}`);
  const original = readFileSync(file, 'utf8');
  const next = mutate(original);
  if (next === original) {
    throw new Error(`注入无效（fixture 已失效，锚点可能被上游改掉了）：${label} @ ${file}`);
  }
  writeFileSync(file, next);
  return () => writeFileSync(file, original);
};

/** 新建临时文件，返回删除函数。 */
const createFile = (file, content) => {
  if (existsSync(file)) {
    // 落点已存在：内容与本样本**逐字节相同** ⇒ 是上次被硬杀（SIGKILL / 沙箱半跑，
    // 信号与 exit 兜底都不会执行）留下的残留 → 收编它、还原时删掉。
    // 内容不同 ⇒ 是真实文件，拒绝覆盖。
    //
    // 为什么必须自愈而不是一律拒绝：一味拒绝会让这条 fixture **永久失效** ——
    // 每次自检都报「注入失败」，而残留还会让对应门禁在工作区里长期变红却看不出源头。
    // 2026-09-28 `check:views` 的 `src/views/Home.vue` 就是这么失效的。
    const current = readFileSync(file);
    const expected = Buffer.isBuffer(content) ? content : Buffer.from(content);
    if (!current.equals(expected)) {
      throw new Error(`落点已存在且内容与本样本不同，拒绝覆盖：${file}`);
    }
    process.stdout.write(`↺ 收编上次残留(${file})  `);
  } else {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  return () => rmSync(file, { force: true });
};

/**
 * 新建临时目录，返回删除函数。
 * 与 createFile 不同：这里**不借用**。落点必须是 `__gates_probe*` 这类不可能被真实内容
 * 占用的名字，所以无论本次是不是我们建的，还原时都要删 —— 否则一次硬杀残留会让它永久
 * 留在工作区（空目录 git 根本看不见，`git status` 干净也发现不了）。
 * 删除用**非递归** rmdirSync：目录为空才删得掉；万一里面真有东西就告警留着，不递归删。
 */
const createDir = (dir) => {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return () => {
    try {
      rmdirSync(dir);
    } catch (err) {
      console.warn(`   ⚠️ 临时目录未删除（非空？请人工确认）：${dir}（${err.code}）`);
    }
  };
};

/** 在文件末尾追加（比改中部安全） */
const appendTo = (file, snippet, label) =>
  editFile(file, (s) => (s.endsWith(snippet) ? s : `${s}\n${snippet}\n`), label);

/**
 * 每条：
 *   gate        package.json 里的 npm script 名（自检直接跑它，确保测的是真实入口）
 *   why         这条门禁防的是什么（写给人看，避免 fixture 被当成噪声删掉）
 *   prepare()   注入违规，返回还原函数
 */
export const FIXTURES = [
  {
    gate: 'check:views',
    why: 'src/views 下 .vue 与同名目录并存会让路由解析歧义',
    // 落点用 `__gates_probe` 一对（.vue 文件 + 同名空目录），**不**借用真实目录：
    // ① 不依赖仓库既有布局（原来借用 `src/views/Home/`，一旦仓库改名就静默失效）；
    // ② 真实文件永远不会占用这个名字 → 被硬杀留下的残留一眼可辨（见文件头第 4 条）。
    prepare: () => {
      const removeFile = createFile(
        'src/views/__gates_probe.vue',
        '<!-- gates-self-test 临时样本：与同名目录制造冲突（用完即删） -->\n',
      );
      const removeDir = createDir('src/views/__gates_probe');
      return () => {
        removeFile();
        removeDir();
      };
    },
  },
  {
    gate: 'check:structure',
    why: '运行时图片目录混入 png/jpg 原图会让打包体积失控（应归档到 docs/assets-source）',
    prepare: () =>
      createFile('src/assets/images/__gates_probe.png', Buffer.from([0x89, 0x50, 0x4e, 0x47])),
  },
  {
    gate: 'check:auth-validation',
    why: '前端与服务端的密码长度下限必须一致，否则前端校验形同虚设（2026-06 出过 8 vs 6 的漂移）',
    prepare: () =>
      editFile(
        'src/utils/auth-validation.js',
        (s) => s.replace(/(PASSWORD_MIN_LENGTH\s*=\s*)8\b/, '$19'),
        'PASSWORD_MIN_LENGTH 8 → 9',
      ),
  },
  {
    gate: 'check:liquid-glass',
    why: '毛玻璃材质只能有一处实现，别处手写 blur() 会与 tokens 分叉、改一处漏一处',
    prepare: () =>
      appendTo(
        'src/styles/components/buttons.css',
        '.__gates_probe { backdrop-filter: blur(20px); }',
        '手写 backdrop-filter blur(20px)',
      ),
  },
  {
    gate: 'check:liquid-glass',
    why: '折射级实例预算：每个实例一个 SVG filter，列表里批量上玻璃会把合成拖垮（§21.11）',
    prepare: () =>
      createFile(
        'src/components/__gates_probe_refract.vue',
        [
          '<template>',
          ...Array.from({ length: 7 }, (_, i) => `  <BohGlassRefract :radius="${i + 1}" />`),
          '</template>',
          '',
        ].join('\n'),
      ),
  },
  {
    gate: 'check:important-budget',
    why: '!important 是存量债棘轮，只许降不许升（靠它拦「用 !important 抢特异性」这种绕过）',
    prepare: () =>
      appendTo(
        'src/styles/common/glass-aliases.css',
        '.__gates_probe { color: red !important; }',
        '新增 1 处 !important（该文件基线为 0）',
      ),
  },
  {
    gate: 'check:dark-tokens:strict',
    why: '暗色裸色值棘轮：新增裸色值意味着以后调色要改 N 处，只许降不许升',
    /*
     * ⚠️ 为什么这条要比别的 fixture 多一步「压基线」（2026-11-16 修）：
     *
     * 该门禁 --strict 的判据是**总量 > 基线**，而基线是「只降不升」的棘轮 ——
     * 存量被清掉后 `budget.total` 会高于实测值，中间那段余量是刻意留的（不让正常
     * 迭代误红）。于是「注入 1 个裸色」在有余量时**根本越不了线**，这条 fixture
     * 就会长期静默失效，被 check:gates-self-test 报成「check:dark-tokens:strict
     * 假绿」—— 实测正是如此（total=2430，而实测已低于它）。
     *
     * 修法不是注更多裸色（余量大小会变，永远追不上），而是把基线临时压到
     * **当前实测值**：此时 +1 必然越线，样本与判据的因果关系重新成立。
     * 计数走 scripts/lib/dark-token-counter.mjs —— 与门禁同一份实现，不另写一份。
     */
    prepare: () => {
      const { darkLiterals } = scanDarkTokens({ root: process.cwd() });
      const budgetRaw = readFileSync(BUDGET_FILE, 'utf8');
      const budget = JSON.parse(budgetRaw);
      // 基线本来就等于实测时，+1 已经够用，不必动它（也别造一次「无改动」的注入）
      const restoreBudget =
        budget.total === darkLiterals
          ? () => {}
          : editFile(
              BUDGET_FILE,
              (s) => JSON.stringify({ ...JSON.parse(s), total: darkLiterals }, null, 2) + '\n',
              '把暗色裸色基线压到当前实测值（保证 +1 必然越线）',
            );
      const restoreCss = editFile(
        'src/styles/themes/dark-mode.css',
        (s) =>
          s.replace(
            '[data-theme="dark"] {',
            '[data-theme="dark"] {\n  --gates-probe-naked-color: #ff00ff;',
          ),
        '暗色块内注入裸色值',
      );
      return () => {
        restoreCss();
        restoreBudget();
      };
    },
  },
  {
    gate: 'check:loader-ratchet',
    why: '加载动效 keyframes 棘轮（plans/045 B1）：BohSpinner/skeleton.css 是全站唯一 spin/shimmer，新文件再定义即红',
    prepare: () =>
      createFile(
        'src/views/__gates_probe_loader.vue',
        [
          '<template>',
          '  <div class="__gates_probe_loader"></div>',
          '</template>',
          '',
          '<style scoped>',
          '.__gates_probe_loader {',
          '  animation: __gates-probe-spin 0.8s linear infinite;',
          '}',
          '@keyframes __gates-probe-spin {',
          '  to {',
          '    transform: rotate(360deg);',
          '  }',
          '}',
          '</style>',
          '',
        ].join('\n'),
      ),
  },
  {
    gate: 'check:css-hygiene',
    why: 'a) @keyframes 全局作用域撞名：同名 keyframes 会互相覆盖（scoped/module 会被编译器加 hash 才不算撞）',
    // 落点：全局 CSS（main.js 引入，作用域=global）追加一个与 animations.css 同名的 spin。
    prepare: () =>
      appendTo(
        'src/styles/common/glass-aliases.css',
        '@keyframes spin { to { transform: rotate(360deg); } }',
        '@keyframes 全局撞名 spin（glass-aliases.css 为 global，animations.css 已定义 spin）',
      ),
  },
  {
    gate: 'check:css-hygiene',
    why: 'b) 同文件重复选择器棘轮：同文件同一 at-rule 上下文内完全相同的选择器只许降不许升',
    // 落点：hero-surface.css 当前基线 0；追加两条同名规则即产生 1 处新重复。
    prepare: () =>
      appendTo(
        'src/styles/common/hero-surface.css',
        '.__gates_probe_dup { color: red; }\n.__gates_probe_dup { color: blue; }',
        '同文件重复选择器 .__gates_probe_dup ×2',
      ),
  },
  {
    gate: 'check:css-hygiene',
    why: 'c) 裸 z-index 数字棘轮：不得新增硬编码层级，只许降（新写应走 var(--boh-z-*) scale）',
    // 落点：nav-icon-soft.css 追加 1 处裸 z-index ⇒ 总量 +1 越线。
    prepare: () =>
      appendTo(
        'src/styles/common/nav-icon-soft.css',
        '.__gates_probe_z { z-index: 2147483000; }',
        '新增 1 处裸 z-index 数字',
      ),
  },
  {
    gate: 'check:css-hygiene',
    why: 'd) 新增文件无前缀通用类名：.card/.panel/.modal/.btn 这类裸通用名易与全局样式互踩，新文件必须带模块前缀',
    // 落点：一个名字一眼可辨的未跟踪新 SFC（不在 git HEAD ⇒ 判为新增文件），style 里含 .card / .panel。
    prepare: () =>
      createFile(
        'src/views/__gates_probe_css_generic.vue',
        [
          '<template>',
          '  <div class="card"><span class="panel">gates-self-test</span></div>',
          '</template>',
          '',
          '<style scoped>',
          '.card { color: red; }',
          '.panel { color: blue; }',
          '</style>',
          '',
        ].join('\n'),
      ),
  },
  {
    gate: 'check:css-hygiene',
    why: 'e) scoped @import 共享 partial：同一 partial 被多个 .vue 的 <style scoped> 各自编译一份会带不同 data-v 重复产出',
    // 落点：新建的 probe SFC scoped @import 已经被 ForumMain.vue 引入的 base.css ⇒ 该 partial 变为 2 个 .vue 共用。
    prepare: () =>
      createFile(
        'src/views/__gates_probe_shared_import.vue',
        [
          '<template>',
          '  <div class="__gates_probe_shared_import"></div>',
          '</template>',
          '',
          '<style scoped>',
          "@import '@/views/Forum/styles/base.css';",
          '</style>',
          '',
        ].join('\n'),
      ),
  },
  {
    gate: 'check:overlay-ratchet',
    why: '手写弹层棘轮（plans/045 铁律 A 的牙齿）：BohModal/BohDropdown 已覆盖全站浮层形态，新文件出现 Teleport 浮层即红',
    prepare: () =>
      createFile(
        'src/views/__gates_probe_overlay.vue',
        [
          '<template>',
          '  <Teleport to="body">',
          '    <div class="__gates_probe_overlay"></div>',
          '  </Teleport>',
          '</template>',
          '',
        ].join('\n'),
      ),
  },
  {
    gate: 'check:layering',
    why: 'UI/视图层直连数据层出口（from/rpc/functions.invoke）会让「表结构改名」要改 N 处；新代码必须走 utils/api 或 stores',
    prepare: () =>
      appendTo(
        'src/composables/useNews.js',
        "export const __gatesProbe = () => supabase.from('gates_probe').select();",
        '在 UI 层新增 1 处 supabase.from()',
      ),
  },
  {
    gate: 'check:async-component-fallback',
    why: '异步组件没有失败兜底 = chunk 拉不到就无声空白（存量棘轮只许降，新增一处即红）',
    // 落点用 __gates_probe 前缀：真实文件永不占用该名，被硬杀留下的残留一眼可辨
    prepare: () =>
      createFile(
        'src/views/__gates_probe_async.vue',
        [
          '<script setup>',
          "import { defineAsyncComponent } from 'vue';",
          "const __GatesProbe = defineAsyncComponent(() => import('./Home/index.vue'));",
          '</script>',
          '',
          '<template>',
          '  <component :is="__GatesProbe" />',
          '</template>',
          '',
        ].join('\n'),
      ),
  },
  {
    gate: 'check:first-paint',
    why: '首屏骨架色值必须与 token 同步，否则会白屏闪烁或主题错色',
    prepare: () =>
      editFile(
        'src/styles/common/tokens.css',
        (s) => s.replace(/(--boh-page-bg:\s*)#[0-9a-fA-F]{3,8}/, '$1#123456'),
        '--boh-page-bg 改成与骨架不一致的值',
      ),
  },
  {
    gate: 'check:first-paint-closure',
    why: '空闲预取 / 静态 import 把重量级依赖塞回首屏闭包（/ai-chat 曾让每个首次访客多下 225.8 KiB、LCP +1.21 s）',
    prepare: () =>
      editFile(
        'src/composables/useRoutePrefetch.js',
        (s) => s.replace(/(const IDLE_PREFETCH_PATHS = \['\/user-space')\]/, "$1, '/ai-chat']"),
        "IDLE_PREFETCH_PATHS 加回 '/ai-chat'",
      ),
  },
  {
    gate: 'check:bolek-params',
    why: 'BOH AI 生成参数只许在真源表里出现（generation-params.js / chat-engine-config.js），内联字面量会让调参改一处漏一处',
    prepare: () =>
      appendTo(
        'src/views/Bolek/composables/useMessageManager.js',
        'export const __gatesProbeParams = { temperature: 0.9, max_tokens: 99 };',
        '内联生成参数字面量 temperature: 0.9 / max_tokens: 99',
      ),
  },
  {
    gate: 'check:shell-grep',
    why: '本环境 PATH 的 grep 是 toybox shim，缺 `\\|`/BRE 量词与 `\\s` 等 GNU 扩展且**静默 0 命中**；咬在 CI workflow/构建脚本里就是一条永远绿的检查（2026-10-15 一天被咬 3 次）',
    // 落点：workflows 目录下名字一眼可辨的样本 —— 被本门禁的 glob 扫到即违规。
    // 不借用真实 workflow：被硬杀留下的残留会看起来像正常 CI 文件（见文件头第 4 条）。
    prepare: () =>
      createFile(
        '.github/workflows/__gates_probe.yml',
        [
          '# gates-self-test 临时样本：toybox shim 上静默失败的 grep（用完即删）',
          'name: __gates_probe',
          'on: push',
          'jobs:',
          '  probe:',
          '    runs-on: ubuntu-latest',
          '    steps:',
          "      - run: grep -c 'foo\\|bar' some-file.txt",
          '',
        ].join('\n'),
      ),
  },
  {
    gate: 'check:doc-links',
    why: '文档全部靠相对路径互链，搬目录/改名/删旧报告都不会报错，只在读者点下去时 404 —— 2026-11-21 要按主题归拢 docs/ 前，必须先有一条能证明"失链会红"的门禁，否则搬迁就是一次静默的批量失链',
    // 落点：根目录下一个名字一眼可辨的临时 md（本门禁扫文件系统，未跟踪也能扫到，
    // 所以用临时文件即可，不必改真实文档）。
    prepare: () =>
      createFile(
        '__gates_probe-doc-links.md',
        '# gates-self-test 临时样本\n\n[故意指向不存在的文件](./__gates_probe_missing_target__.md)\n',
      ),
  },
  {
    gate: 'check:root-clean',
    why: 'AGENTS.md §6「不要往根目录新增 demo」在 2026-10-15 审计时被实测为**没有牙的规则**（写了 14 个存量，实际 24 个，且新增还在发生）；这道门禁把"别再放"变成机器可执行',
    // 落点：根目录下名字一眼可辨的样本文件。
    // 之所以不用真实 demo 名（如 `xxx-demo.html`）当落点：被 SIGKILL 留下的残留
    // 会看起来像一个正常沙盒，让本门禁长期变红却查不到源头（见文件头第 4 条）。
    prepare: () =>
      createFile(
        '__gates_probe-demo.html',
        '<!-- gates-self-test 临时样本：根目录沙盒棘轮（用完即删） -->\n',
      ),
  },
  {
    gate: 'check:doc-truth',
    why: 'AGENTS.md 里的关键数字（测试/脚本/棘轮基线…）若与实测漂移，AI 会按错误事实做决定 —— 2026-10-15 审计一口气抓到 5 处；这条门禁让漂移当场红',
    // 数字对账：把文档里"211 个单元测试文件"改成 999 ⇒ 与实测不一致 ⇒ 红。
    prepare: () =>
      editFile(
        AGENTS_DOC,
        (s) => s.replace(/(\d+) 个单元测试文件/, '999 个单元测试文件'),
        '文档数字 211 → 999',
      ),
  },
  {
    gate: 'check:doc-truth',
    why: '必读面（AGENTS.md / docs/guides/AI-ENV.md）每个会话都要读进上下文，字节棘轮只许降不许涨 —— 否则上下文预算被悄悄吃掉',
    // 字节预算：往 AGENTS.md 追加一大段注释 ⇒ 超基线 ⇒ 红。
    // 追加量必须明显大于基线（当前约 47KB），用 8KB 保证任何合理基线下都越线。
    prepare: () =>
      appendTo(
        AGENTS_DOC,
        `<!-- ${'doc-truth 注入样本 '.repeat(400)} -->`,
        'AGENTS.md 追加 8KB ⇒ 超必读面字节预算',
      ),
  },
  {
    gate: 'check:db-lint',
    why: '线上 DB 函数体引用了不存在的列/表/函数 ⇒ **每次调用都抛运行期异常**，而 200+ 前端探针与 10 道构建门禁一个都看不到（2026-10-04 首跑实测：一次抓出 6 个坏函数，含 reserve_ai_points 让 AI 积分预扣从未成功、execute_lottery_draw 让抽奖开奖不可用）',
    // 本门禁的正常路径要连线上库（`supabase db lint --linked`），离线造不出违规。
    // 但它支持 `--report <path>` / 环境变量 `BOH_DB_LINT_REPORT` 回放一份已保存的报告，
    // 于是这里用**合成报告**证明「有 error 时确实 exit 1」。
    // ⚠️ 若将来上游改了环境变量名或 --report 语义，本条会以「❌ 没红（exit 0）—— 假绿嫌疑」
    //    **大声失败**，不会静默失效（这是选 env 注入而非静默文件的原因）。
    prepare: () => {
      const report = JSON.stringify([
        {
          function: 'public.__gates_probe_fn',
          issues: [
            {
              level: 'error',
              message: 'column "nope" does not exist',
              sqlState: '42703',
              query: { text: 'select nope from public.__gates_probe_table' },
            },
          ],
        },
      ]);
      const removeFile = createFile('scripts/__gates_probe_db_lint_report.json', report);
      process.env.BOH_DB_LINT_REPORT = 'scripts/__gates_probe_db_lint_report.json';
      return () => {
        delete process.env.BOH_DB_LINT_REPORT;
        removeFile();
      };
    },
  },
  {
    gate: 'security:audit',
    why: '依赖漏洞新增（如 dompurify 的 XSS、image-size 的 DoS）不会让任何既有门禁变红 —— `npm install` 只打提示不报错，CI 一路绿；实测 2026-10-04 首跑就有 15 个漏洞',
    // 与 check:db-lint 同套路：正常路径要联网跑 `npm audit`，离线造不出违规；
    // 但脚本支持 `--from-json` / 环境变量 `BOH_NPM_AUDIT_REPORT` 回放报告，
    // 于是用一份**含 critical 的合成报告**证明「有新增时确实 exit 1」。
    // ⚠️ 若上游改了环境变量名，本条会以「❌ 没红（exit 0）」**大声失败**，不会静默失效。
    prepare: () => {
      // ⚠️ 2026-10-06：**不能写死数字**。基线会随「注册表漂移」上移
      // （那天 critical 0→2 / moderate 2→6），写死的 `critical: 1` 就落到了新基线之下
      // ⇒ 不再算「新增」⇒ 本门禁自证从 ✅ 变 ❌（报「假绿嫌疑」）。
      // 改为从**当前基线推导**：各档 = 基线 + 1，保证**永远越线**，基线再变也不会失效。
      let base = { critical: 0, high: 0, moderate: 0, low: 0 };
      try {
        base = JSON.parse(readFileSync('scripts/npm-audit-baseline.json', 'utf-8'));
      } catch {
        // 基线缺失：退回全 0，注入的样本仍会越线（当前 > 基线）
      }
      const bump = (k) => Number(base[k] || 0) + 1;
      const levels = {
        info: 0,
        low: bump('low'),
        moderate: bump('moderate'),
        high: bump('high'),
        critical: bump('critical'),
      };
      levels.total = levels.low + levels.moderate + levels.high + levels.critical;
      const report = JSON.stringify({
        metadata: { vulnerabilities: levels },
        vulnerabilities: {
          __gates_probe_pkg: {
            name: '__gates_probe_pkg',
            severity: 'critical',
            isDirect: true,
            via: ['合成样本'],
          },
        },
      });
      const removeFile = createFile('scripts/__gates_probe_npm_audit.json', report);
      process.env.BOH_NPM_AUDIT_REPORT = 'scripts/__gates_probe_npm_audit.json';
      return () => {
        delete process.env.BOH_NPM_AUDIT_REPORT;
        removeFile();
      };
    },
  },
  {
    gate: 'check:untracked-imports',
    why: '被已提交代码引用的源文件若停留在未跟踪状态，推送后 CI vite build 必红（2026-10-17 resolveInitialAdminTab 三连红、10-18 useDialogFocusTrap 补交，同型两犯）',
    // 落点一对：createFile 未跟踪样本 + editFile 已提交文件 import 它。
    // restore 先撤 import 再删文件（顺序不能反，否则引用悬空）。
    prepare: () => {
      const removeFile = createFile(
        'src/composables/__gates_probe_untracked__.js',
        'export const __gatesProbeUntracked = 1;\n',
      );
      const restoreEdit = editFile(
        'src/composables/useNews.js',
        (s) => "import './__gates_probe_untracked__.js';\n" + s,
        'useNews.js 顶部加未跟踪 import',
      );
      return () => {
        restoreEdit();
        removeFile();
      };
    },
  },
];

/**
 * 已知**无法**自证的门禁及原因 —— 列出来是为了让「未覆盖」变成明账，
 * 而不是留一块没人知道的盲区。
 */
export const UNTESTABLE = [
  {
    gate: 'check:ratchets',
    why: '信息性汇总（棘轮总账），永远 exit 0、不做判定 —— 没有「违规」可造',
  },
  {
    gate: 'security:anon-check',
    why: '需要 Supabase Management API token 读 pg_catalog，离线无法造违规',
  },
  {
    gate: 'check:db-advisors',
    why: '同上：要 Management API token 读 pg_catalog 比对基线，离线造不出「新增违规」（与 security:anon-check 同策略）',
  },
  { gate: 'check:shell-precache', why: '读 dist/ 产物，需先构建' },
  {
    gate: 'compress-images',
    why: '构建转换步骤而非门禁：没有「违规」可注入，sharp 抛错会自然非零退出；幂等性由「连跑两次第二次全跳过、产物字节不变」自证（2026-09-29 实测）',
  },
  { gate: 'check:bundle-size', why: '读 dist/ 产物，需先构建' },
  {
    gate: 'check:first-paint-budget',
    why: '读 dist/ 产物，需先构建（同 check:bundle-size）。会红已人工反向证明 3 条：总量基线调低 10KB ⇒ exit 1；index.html 引用不存在的产物 ⇒ exit 1（不静默跳过）；dist 缺失 ⇒ exit 1 并提示先构建。⚠️ **单文件基线调低不会变红**——该门禁刻意只卡总字节（分块组合跨平台不可复现，见脚本 230-244 行），别再把这句当反证写回来',
  },
  {
    gate: 'nsfw:assets',
    why: '构建生成步骤而非判定门禁：从 node_modules 里的 base64 权重切出 .bin/.json，没有「违规」可注入；产物正确性由 tests/unit/nsfw-model-asset.test.js 的字节一致断言锁住（2026-10-29）',
  },
  { gate: 'check:route-css-runtime', why: '要起 preview 服务 + 浏览器，属手工专项' },
  { gate: 'check:sw-upgrade', why: '要 dist 与 dist-check 双产物对比，属手工专项' },
  { gate: 'lint / type-check / test', why: '本身即测试套件，红不红由用例决定，无需造样本' },
  { gate: '各类 probe:*', why: '要浏览器环境（Playwright），样本即测试用例本身' },
];
