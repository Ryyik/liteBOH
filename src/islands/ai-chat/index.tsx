/**
 * index.tsx — `/ai-chat` 的 React 岛入口（Bolek 对话 UI 主站版）
 *
 * 挂载约定与 `src/islands/bolek/*` 一致：Vue 侧只给一个空容器，
 * 本文件负责 createRoot / 主题 / 卸载时的全局回滚。
 *
 * 与 demo（`docs/demos/chat-demo-adapter`）的差别只有三处，都收在 `app/` 里：
 *   1. `services/api/boh-transport.ts` 顶掉了原版的 fetch（鉴权与上游走 api-key-vault）；
 *   2. `app/theme.css` / `app/global.css` 的 `:root`/`body` 规则收进 `body.boh-ai-active`，
 *      否则这套 CSS 一注入就会改掉全站字体、body 底色与滚动（单页应用没有独立文档）；
 *   3. 设置面板不再要 API Key（鉴权在服务端）。
 *
 * KeepAlive（plans/053 Task 13）：`/ai-chat` 切走是 deactivate 而非 unmount，岛仍挂着，
 * 但全站副作用（`boh-ai-active`、主题类 / html 样式 / meta、移动端滚锁）必须随宿主
 * 失活撤掉、复活时重新挂上 —— 由宿主调 `setActive` 幂等开关；`dispose` 只做最终拆除。
 */

import { Component, Fragment, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

import { GlassStyles } from '@/components/liquid-glass/glass-layer.tsx';

import { App } from './app/app/App.js';
import { setupTheme } from './app/app/theme.js';
import { translate } from './app/i18n/index.js';
import { openSessionFromHandoff } from './app/services/chat/store.js';
import { setIslandActive } from './app/services/island-lifecycle.js';
import { useSettings } from './app/services/settings.js';
import { consumePendingBolekSessionOpen } from '@/utils/boh-ai-session-handoff.js';

import './app/app/theme.css';
import './app/app/global.css';
import './ai-chat-page.css';

/** 当前挂在全站上的主题监听清理函数（应用全局副作用时创建，撤掉时置空）。 */
let teardownTheme: (() => void) | null = null;
/** 全局副作用是否处于应用状态（幂等门：重复 apply/remove 不重复执行）。 */
let globalsApplied = false;

/** 应用全站副作用：body 样式作用域类、主题（含监听 / html 样式 / meta）、激活态。 */
const applyGlobals = () => {
  if (globalsApplied) {
    return;
  }
  globalsApplied = true;
  document.body.classList.add('boh-ai-active');
  // 鉴权在 Edge Function：这里给 store 一个占位值，避免原版「没 Key 就弹设置」的闸门。
  if (!useSettings.getState().apiKey) {
    useSettings.setState({ apiKey: 'boh-runtime' });
  }
  teardownTheme = setupTheme();
  setIslandActive(true);
};

/** 撤掉全站副作用：主题还原（含 meta / appliedTheme 复位）、摘 body 类与 html 内联样式、失活。 */
const removeGlobals = () => {
  if (globalsApplied) {
    globalsApplied = false;
    teardownTheme?.();
    teardownTheme = null;
    // 主题是写在全站 body 上的（原版假设自己独占文档），失活/卸载都必须还回去。
    document.body.classList.remove('boh-ai-active', 'dark', 'light', 'change-theme');
    document.body.removeAttribute('data-ds-dark-theme');
    document.documentElement.style.backgroundColor = '';
    document.documentElement.style.colorScheme = '';
  }
  setIslandActive(false);
};

/**
 * 宿主 KeepAlive 失活 / 复活时开关岛的全局副作用（幂等）。
 * `true` 重新应用 body 类与主题（主题被 teardown 复位后 setupTheme 会重新落盘）；
 * `false` 撤掉 body 类 / 主题类 / html 样式 / meta，并让 App 的移动端滚锁失效。
 */
export const setActive = (active: boolean): void => {
  if (active) {
    applyGlobals();
  } else {
    removeGlobals();
  }
};

/**
 * 消费待交接的 V2 会话 id（读后即清；没有待交接返回空串）。
 * 宿主（`views/AiChatV2/index.vue`）在首次挂载与 KeepAlive 复活时调用。
 */
export const consumeHandoff = (): string => {
  const id = consumePendingBolekSessionOpen();
  return typeof id === 'string' ? id : '';
};

/** 打开指定 V2 会话（交接 / `?session=` 共用；先等列表就绪，缺失摘要时重读一次）。 */
export const openSession = (id: string) => {
  void openSessionFromHandoff(id);
};

/** 渲染错误兜底文案：按岛内当前语言给出，不新增 i18n 字典 key。 */
const fallbackCopy = () => {
  const retry = translate('retry');
  if (useSettings.getState().locale === 'en-US') {
    return {
      message: 'AI failed to load. Check your network and try again.',
      retry,
      reload: 'Reload page',
    };
  }
  return { message: 'AI 加载失败，请检查网络后重试', retry, reload: '刷新页面' };
};

type IslandErrorBoundaryState = { error: Error | null; attempt: number };

/**
 * React 渲染 / 生命周期错误兜底（Vue 宿主只接住动态 import 与 mount 抛错）。
 * 始终 console.error 不静默吞错；重试先重置边界并换 key 重挂 App，
 * 重试后再次失败（attempt > 0）才提供整页刷新。
 */
class IslandErrorBoundary extends Component<{ children: ReactNode }, IslandErrorBoundaryState> {
  state: IslandErrorBoundaryState = { error: null, attempt: 0 };

  static getDerivedStateFromError(error: unknown): Partial<IslandErrorBoundaryState> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ai-chat] React 岛渲染失败', error, info.componentStack);
  }

  private retry = () => {
    this.setState((state) => ({ error: null, attempt: state.attempt + 1 }));
  };

  render() {
    const { error, attempt } = this.state;
    if (!error) {
      return <Fragment key={attempt}>{this.props.children}</Fragment>;
    }
    const copy = fallbackCopy();
    return (
      <div className="boh-ai-error-fallback" role="alert">
        <span className="boh-ai-error-fallback-message">{copy.message}</span>
        <div className="boh-ai-error-fallback-actions">
          <button type="button" className="boh-ai-error-fallback-retry" onClick={this.retry}>
            {copy.retry}
          </button>
          {attempt > 0 ? (
            <button
              type="button"
              className="boh-ai-error-fallback-reload"
              onClick={() => window.location.reload()}
            >
              {copy.reload}
            </button>
          ) : null}
        </div>
      </div>
    );
  }
}

/** 挂载整页应用，返回卸载函数（Vue 的 onBeforeUnmount 调它）。 */
export const mount = (element: HTMLElement): (() => void) => {
  applyGlobals();

  const root = createRoot(element);
  root.render(
    <>
      <GlassStyles />
      <IslandErrorBoundary>
        <App />
      </IslandErrorBoundary>
    </>,
  );

  return () => {
    root.unmount();
    removeGlobals();
  };
};
