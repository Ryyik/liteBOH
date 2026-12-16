import { useEffect, useRef, useState } from 'react';

import {
  createAvatarEngine,
  DEFAULT_STATE,
  STAGE_STATE,
} from '@/views/Bolek/Bolek/components/activity-avatar-engine.js';

/**
 * StreamAvatar.tsx — 活动行左侧的角色状态机（React 版，2026-12-13）
 *
 * 与 `BohActivityAvatar.vue` 共享同一个引擎（`activity-avatar-engine.js`，框架无关），
 * 口径不变：状态由 `STAGE_STATE` 映射、颜色恒定（黑身白五官）、reduced-motion 时整块退场。
 * 探针经 `data-avatar-state` 读阶段→状态映射（probe-bolek-search-status A4）。
 *
 * ⚠️ reduced 有两个来源：站点偏好（Vue 快照传入的 `reduced`）与系统档
 * `prefers-reduced-motion`（本组件自己订阅媒体查询）。系统档必须实时听 —— 探针会在
 * 会话中途 emulateMedia 切换，只在挂载时读一次会让 A4b 假红。
 */
export default function StreamAvatar({
  stage,
  reduced,
  paused,
}: {
  stage: string;
  reduced: boolean;
  paused: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<ReturnType<typeof createAvatarEngine> | null>(null);
  const [state, setState] = useState(DEFAULT_STATE);
  const [systemReduced, setSystemReduced] = useState(
    () =>
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches),
  );
  const effectiveReduced = reduced || systemReduced;

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setSystemReduced(Boolean(media.matches));
    setSystemReduced(Boolean(media.matches));
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (effectiveReduced) return undefined;
    const el = canvasRef.current;
    if (!el) return undefined;
    const engine = createAvatarEngine({ canvas: el, size: 32, onState: setState });
    engine.setState(STAGE_STATE[stage] || DEFAULT_STATE);
    engineRef.current = engine;
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
    // stage 变化走下面的专用 effect；这里只在「是否渲染」翻转时重建引擎
  }, [effectiveReduced]);

  useEffect(() => {
    engineRef.current?.setState(STAGE_STATE[stage] || DEFAULT_STATE);
  }, [stage]);

  useEffect(() => {
    if (paused) engineRef.current?.pause();
    else engineRef.current?.resume();
  }, [paused, effectiveReduced]);

  if (effectiveReduced) return null;
  return (
    <canvas ref={canvasRef} className="boh-avatar" data-avatar-state={state} aria-hidden="true" />
  );
}
