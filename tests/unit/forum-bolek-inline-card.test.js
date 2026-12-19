/**
 * 论坛「问博莱克」内联回答卡片的接线守卫（2026-11-22）。
 *
 * 这是一次「入口换通道」的重构：旧链路 = 检索拼长 prompt → showIsland.ai 弹悬浮岛；
 * 新链路 = 检索 → BohForumAnswerCard 内联流式 → 点卡片经 boh-ai-session-handoff 跳
 * /ai-chat 自动打开这条对话。源码级断言锁三件事：
 *   ① 旧链路不许回来（弹岛 / 「悬浮岛为你解答」文案 / 长 prompt 拼装）；
 *   ② 新链路的两个关键口径真的接上（换词收卡；卡片停流 → flush → 登记 → 跳页）；
 *   ③ 交接的消费侧在 useBohShell（onMounted + onActivated 都要消费，keepAlive 两条路都通）。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scriptSection, squeezeSource, stripComments } from '../helpers/source.js';

const root = resolve(import.meta.dirname, '../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

/** .vue 的 <template> 区（scriptSection 的对称面；ForumMain 是 script 在前的 SFC）：
    模板断言（:key / :question）从这里读 */
const templateSection = (source) => {
  const start = source.indexOf('<template>');
  const end = source.lastIndexOf('</template>');
  return start >= 0 && end > start ? source.slice(start, end) : '';
};

const hostCode = () =>
  squeezeSource(stripComments(scriptSection(read('src/views/Forum/ForumMain.vue'))));
const hostTemplateCode = () =>
  squeezeSource(stripComments(templateSection(read('src/views/Forum/ForumMain.vue'))));
const cardCode = () =>
  squeezeSource(
    stripComments(scriptSection(read('src/views/Forum/components/BohForumAnswerCard.vue'))),
  );
/* plans/052：问博莱克的**宿主**从 ForumMain 迁到全屏搜索页 —— 检索 / 交付 inlineAsk
   的接线断言面跟着搬（卡片本身与交接链路不变）。 */
const searchPageCode = () =>
  squeezeSource(stripComments(scriptSection(read('src/views/Search/SearchPage.vue'))));
const searchPageTemplate = () =>
  squeezeSource(stripComments(templateSection(read('src/views/Search/SearchPage.vue'))));
const shellCode = () =>
  squeezeSource(stripComments(read('src/views/Bolek/composables/useBohShell.js')));

describe('ForumMain：问博莱克走内联卡片，旧弹岛链路退场', () => {
  it('宿主不得再调 showIsland.ai（岛是下拉 / ⌘K 的对话入口，不再接论坛搜索）', () => {
    expect(hostCode()).not.toContain('showIsland.ai(');
  });

  it('宿主不得再拼长 prompt / 留「悬浮岛为你解答」文案', () => {
    const code = hostCode();
    expect(code).not.toContain('正在悬浮岛');
    expect(code).not.toContain('当前无法唤起悬浮岛');
    expect(code).not.toContain('用户刚在社区论坛的搜索框里提问');
  });

  /* ── plans/052（2026-11-26）：检索与交付已迁到全屏搜索页 ──────────────
     旧契约（inlineAsk 在 ForumMain、watch(searchKeyword) 收卡）随搜索框一起退场：
     搜索页用的是「换了词就重新检索」的自然语义（runSearch），不需要「收过期卡」这一层。
     卡片本身的接线契约（下一条 describe）原样保留。 */
  it('检索成功必须交付博莱克卡（原句 + 相关帖），nonce 进 :key —— 宿主是搜索页', () => {
    const code = searchPageCode();
    expect(code).toContain('bolekEvidence.value =');
    expect(code).toContain('bolekQuestion.value =');
    expect(code).toContain('bolekNonce.value += 1');
    expect(searchPageTemplate()).toContain(':key="bolekNonce"');
    expect(searchPageTemplate()).toContain(':question="bolekQuestion"');
    expect(searchPageTemplate()).toContain(':posts="bolekEvidence"');
  });

  it('搜索页不再引用 ForumMain 的 inlineAsk 通道（职责已迁干净）', () => {
    expect(searchPageCode()).not.toContain('dismissInlineAsk');
    expect(searchPageCode()).not.toContain('aiSearchHint');
  });

  it('卡片由 ForumMain 经 createPanelAsync 懒加载（markdown chunk 不进首屏图）', () => {
    /* 2026-11-26 19:22 修正：上一轮把搜索框迁去全屏页时，这条被改成
       「ForumMain 不再持有卡片声明」—— 但搜索框随后**回到论坛页**（用户口径 18:08），
       问博莱克的内联卡片也随之回到宿主。旧断言反向钉住了一个已不存在的迁移，
       属于把 bug 当契约（当时 askBolek 与懒加载声明都被连带删掉，点击完全无反应）。
       现在钉真正的不变量：卡片声明必须在宿主里、且必须是懒加载形态。 */
    const code = hostCode();
    expect(code).toContain('BohForumAnswerCard');
    expect(code).toMatch(
      /const BohForumAnswerCard = createPanelAsync\( ?\(\) => import\('\.\/components\/BohForumAnswerCard\.vue'\)/,
    );
  });

  it('模板按 nonce 渲染卡片（再次提问 = 新实例 = 新会话）', () => {
    const tpl = hostTemplateCode();
    expect(tpl).toContain(':key="inlineAsk.nonce"');
    expect(tpl).toContain(':question="inlineAsk.question"');
    expect(tpl).toContain(':posts="inlineAsk.posts"');
  });
});

describe('BohForumAnswerCard：原句进引擎、证据进 system prompt、点卡片交接', () => {
  it('新会话 origin 必须是 quick-ask（侧栏「在搜索里问过」分组零改动继承）', () => {
    expect(cardCode()).toContain("engine.startNewChat('quick-ask')");
  });

  it('档位契约：卡片恒走 balance（模式表缺 balance 时交给引擎兜底）', () => {
    const code = cardCode();
    expect(code).toContain('BOH_DEFAULT_MODE_ID');
    expect(code).toMatch(/modeIds\.includes\(BOH_DEFAULT_MODE_ID\)/);
  });

  it('检索证据走 evidenceBlock（不拼进用户消息）', () => {
    expect(cardCode()).toContain('engine.setAttachedContext({ evidenceBlock: buildEvidenceBlock');
  });

  it('发送的是原句（inputMessage = props.question）', () => {
    expect(cardCode()).toContain('engine.inputMessage.value = String(props.question');
  });

  it('点卡片四步链：停流 → 落 V2 会话 → 登记 sessionId 交接 → push 全页', () => {
    const code = cardCode();
    expect(code).toMatch(/if \(streaming\.value\) engine\.stopGeneration\(\)/);
    expect(code).toContain('persistEphemeralSession(');
    expect(code).toContain('requestBolekSessionOpen(sessionId)');
    expect(code).toContain("router.push('/ai-chat')");
  });

  it('引擎走 V2 ephemeral 适配层（不再直接用 V1 useChatEngine）', () => {
    const code = cardCode();
    expect(code).toMatch(/useBolekEphemeralEngine\(\{\s*surface:\s*'forum'\s*\}\)/);
    expect(code).not.toContain('useChatEngine.js');
  });

  it('点卡片必须豁免链接与选中文本（复制答案不等于要跳页）', () => {
    const code = cardCode();
    expect(code).toMatch(/event\.target\.closest\?\.\('a, button'\)/);
    expect(code).toMatch(/selection\.trim\(\)/);
  });
});

describe('useBohShell：全页消费交接（两条进入路径都要接）', () => {
  it('消费真源必须 import 自 boh-ai-session-handoff', () => {
    expect(shellCode()).toContain("from '@/utils/boh-ai-session-handoff.js'");
    expect(shellCode()).toContain('consumePendingBolekSessionOpen()');
  });

  it('onMounted 与 onActivated 都要消费（keepAlive 冷启 / 复活两条路）', () => {
    const code = shellCode();
    expect(code.match(/consumeSessionHandoff\(\)/g)).toHaveLength(2);
  });

  it('消费前必须无条件 reload（syncSessionsIfStale 的条件版会静默跳过）', () => {
    expect(shellCode()).toMatch(/consumeSessionHandoff[\s\S]{0,600}?reloadSessionsFromStorage\(\)/);
  });

  it('按 timestamp 找会话并 switchSession（会话无 id，timestamp 是唯一稳定身份）', () => {
    expect(shellCode()).toMatch(
      /findIndex\(\(session\) => session\?\.timestamp === targetTimestamp\)/,
    );
    expect(shellCode()).toMatch(/switchSession\(index\)/);
  });
});
