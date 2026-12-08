/**
 * 开发期「位移 X 光」：把屏幕上所有常驻浮层的真实位置逐帧记录下来，
 * 只把**发生位移**的那些打到页面右上角，方便一眼看出「到底是哪个元素在动、动了多少、往哪个方向」。
 *
 * 用法：地址栏加 ?xray=1（可与其他参数共存，例如 ?xray=1&glass=0#/user-space）
 * 触发一次你怀疑的操作，看右上角面板即可。
 *
 * 只读，不改任何样式与布局。生产构建不会加载（由 main.js 的 DEV 判断挡住）。
 */

const WATCH = [
  ['底栏', '.bottom-nav-glass'],
  ['发帖', '.mobile-compose-fab'],
  ['顶栏', '#unified-nav-container'],
  ['岛', '.boh-island-root'],
];

const THRESHOLD = 0.5; // 低于半像素视为亚像素抖动，不算位移

export function installMotionXray() {
  if (typeof document === 'undefined') return;
  if (new URLSearchParams(location.search).get('xray') !== '1') return;

  const panel = document.createElement('div');
  panel.id = '__motion_xray__';
  panel.style.cssText = [
    'position:fixed',
    'right:8px',
    'top:8px',
    'z-index:2147483647',
    'max-width:290px',
    'padding:8px 10px',
    'border-radius:10px',
    'background:rgba(12,14,20,.9)',
    'color:#e8ecf4',
    'font:11px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace',
    'white-space:pre-wrap',
    'pointer-events:none',
    'box-shadow:0 8px 24px rgba(0,0,0,.4)',
  ].join(';');
  panel.textContent = '位移监测：待命…';
  document.body.appendChild(panel);

  const nodes = [];
  const resolve = () => {
    nodes.length = 0;
    for (const [label, sel] of WATCH) {
      const el = document.querySelector(sel);
      nodes.push({ label, el });
    }
  };
  resolve();

  const read = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      t: +r.top.toFixed(2),
      b: +r.bottom.toFixed(2),
      h: +r.height.toFixed(2),
      tf: cs.transform,
      disp: cs.display,
      vis: cs.visibility,
      op: cs.opacity,
      tr: cs.translate,
      cls: (typeof el.className === 'string' ? el.className : '').replace(/\s+/g, ' ').slice(0, 60),
      ready: el.hasAttribute('data-glass-ready') ? 1 : 0,
    };
  };

  let prev = nodes.map((n) => read(n.el));
  const events = [];
  let lastResolve = 0;

  const tick = () => {
    const now = performance.now();
    // 元素可能随路由生灭，每 400ms 重新解析一次选择器
    if (now - lastResolve > 400) {
      resolve();
      lastResolve = now;
    }
    const cur = nodes.map((n) => read(n.el));
    for (let i = 0; i < nodes.length; i++) {
      const p = prev[i];
      const c = cur[i];
      const label = nodes[i].label;
      if (!p && !c) continue;
      // 从无到有 / 从有到无：这本身就是一次可见变化，记下来
      if (!p && c) {
        events.push(`${Math.round(now)}ms  ${label} 出现  top=${c.t} h=${c.h} cls="${c.cls}"`);
        continue;
      }
      if (p && !c) {
        events.push(`${Math.round(now)}ms  ${label} 消失  (原 top=${p.t})`);
        continue;
      }
      const dt = +(c.t - p.t).toFixed(2);
      const dh = +(c.h - p.h).toFixed(2);
      const dOp = +(parseFloat(c.op) - parseFloat(p.op)).toFixed(2);
      const dTr = c.tr !== p.tr;
      const dDisp = c.disp !== p.disp || c.cls !== p.cls || c.ready !== p.ready;
      if (
        Math.abs(dt) >= THRESHOLD ||
        Math.abs(dh) >= THRESHOLD ||
        Math.abs(dOp) >= 0.05 ||
        dDisp
      ) {
        const dir = dt > 0 ? '↓' : dt < 0 ? '↑' : '·';
        const bits = [];
        if (Math.abs(dt) >= THRESHOLD) bits.push(`${dir}${Math.abs(dt)}px top ${p.t}→${c.t}`);
        if (Math.abs(dh) >= THRESHOLD) bits.push(`h ${p.h}→${c.h}`);
        if (Math.abs(dOp) >= 0.05) bits.push(`op ${p.op}→${c.op}`);
        if (dTr) bits.push(`translate ${p.tr}→${c.tr}`);
        if (c.disp !== p.disp) bits.push(`display ${p.disp}→${c.disp}`);
        if (c.ready !== p.ready) bits.push(`glassReady ${p.ready}→${c.ready}`);
        if (c.cls !== p.cls) bits.push(`cls→"${c.cls}"`);
        events.push(`${Math.round(now)}ms  ${label}  ${bits.join('  ')}`);
      }
    }
    prev = cur;
    if (events.length > 9) events.splice(0, events.length - 9);

    const scrollY = Math.round(window.scrollY);
    const vw = window.visualViewport;
    const root = document.documentElement;
    const body = document.body;
    const head =
      `xray  scrollY=${scrollY}  vw=${window.innerWidth}x${window.innerHeight}` +
      (vw ? `  vvh=${Math.round(vw.height)}` : '') +
      `\n  clientW=${root.clientWidth} (滚动条 ${window.innerWidth - root.clientWidth}px)` +
      `  htmlPad=${root.style.paddingRight || '-'}` +
      `  htmlOverflowY=${getComputedStyle(root).overflowY}` +
      `  bodyOverflow=${body.style.overflow || '-'}` +
      `  bodyCls=${
        body.className
          .split(/\s+/)
          .filter((c) => /collapsed|selecting|lock/.test(c))
          .join(',') || '-'
      }`;
    panel.textContent = head + '\n' + (events.length ? events.join('\n') : '（暂无 ≥0.5px 位移）');

    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
