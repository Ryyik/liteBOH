import { useEffect } from 'react'
import { useTranslate } from '../i18n/index.js'
import { setSurface, useSettings } from '../services/settings.js'
import {
  SURFACE_EVENT,
  applySurface,
  isSurface,
  readSurfaceFromHash,
} from '../../boh/work/surface.js'
import { Workbench } from '../../boh/work/Workbench.js'
import { useIsMobile, useMobileViewport, usePreventPageScroll } from './viewport.js'
import { isIslandActive, useIslandActive } from '../services/island-lifecycle.js'
import {
  bindChatPersistence,
  initChat,
  retrySaveSessions,
  selectSession,
  useChatStore,
} from '../services/chat/store.js'
import { SearchPanel } from '../components/search/SearchPanel.js'
import { closeSearchPanel } from '../components/search/searchPanelState.js'
import { SessionView } from '../components/session/SessionView.js'
import { MobileHeader } from '../components/session/MobileHeader.js'
import { Welcome } from '../components/session/Welcome.js'
import { ensureApiKey } from '../components/settings/settingsDialogState.js'
import { SettingsDialog } from '../components/settings/SettingsDialog.js'
import { Toast } from '../components/base/Toast.js'
import { showToast } from '../components/base/toastState.js'
import { onUploadNotice } from '../services/attachments.js'
import { Button } from '../components/base/Button.js'
import { CollapsedSider } from '../components/sider/CollapsedSider.js'
import { closeMobileSider } from '../components/sider/mobileSiderState.js'
import { MobileSider, Sider } from '../components/sider/Sider.js'
import styles from './App.module.css'

export const App = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const locale = useSettings((state) => state.locale)
  const surface = useSettings((state) => state.surface)
  // 移动端侧边栏以独立抽屉管理开合状态
  const siderCollapsed = useSettings((state) => state.siderCollapsed) && !isMobile
  const siderVisible = !isMobile && !siderCollapsed
  const ready = useChatStore((state) => state.ready)
  const initError = useChatStore((state) => state.initError)
  const saveError = useChatStore((state) => Object.values(state.sessionSaveErrors).some(Boolean))
  const importingHistory = useChatStore((state) => state.importingHistory)
  const session = useChatStore((state) =>
    state.activeId !== null && Object.hasOwn(state.sessionCache, state.activeId)
      ? state.sessionCache[state.activeId]
      : undefined
  )
  const sessionLoadError = useChatStore((state) =>
    state.activeId === null ? false : state.sessionLoadErrors[state.activeId] === true
  )
  // KeepAlive 失活时岛仍挂着：全页滚锁/视口监听必须撤掉，否则其他页面在移动端滚不动
  const islandActive = useIslandActive((state) => state.active)
  const frameRef = useMobileViewport(isMobile && islandActive)
  const streaming = useChatStore((state) =>
    state.activeId === null ? false : Object.hasOwn(state.streaming, state.activeId)
  )
  const activeId = useChatStore((state) => state.activeId)

  usePreventPageScroll(isMobile && islandActive)

  // html lang 同样是全站副作用：失活时还原，避免把别的路由的 lang 留在 AI 页的设置上
  useEffect(() => {
    if (!islandActive) {
      return
    }
    const previous = document.documentElement.lang
    document.documentElement.lang = locale
    return () => {
      document.documentElement.lang = previous
    }
  }, [locale, islandActive])

  // 文件数、存储空间达到上限时，附件上只显示「上传失败」，原因用 toast 说明
  useEffect(() => onUploadNotice(showToast), [])
  useEffect(bindChatPersistence, [])

  // 搜索结果面板只属于当前会话
  useEffect(closeSearchPanel, [activeId])
  // 移动端选中会话、切换布局后收起抽屉
  useEffect(closeMobileSider, [activeId, isMobile])

  // 形态（chat / work）：初始从 hash 的 ?surface=work 落位；斜杠 /chat /work 与宿主路由 query
  // 统一走 boh-ai:set-surface 事件；所有切换都同步 localStorage 真源与 hash query。
  useEffect(() => {
    if (readSurfaceFromHash(window.location.hash) === 'work') {
      setSurface('work')
    }
  }, [])

  useEffect(() => {
    if (!islandActive) {
      return
    }
    const onSetSurface = (event: Event) => {
      if (!isIslandActive()) {
        return
      }
      const detail = (event as CustomEvent<unknown>).detail
      if (isSurface(detail)) {
        applySurface(detail)
      }
    }
    window.addEventListener(SURFACE_EVENT, onSetSurface)
    return () => window.removeEventListener(SURFACE_EVENT, onSetSurface)
  }, [islandActive])

  useEffect(() => {
    void initChat()
    // 首次打开先在设置里输入 API Key
    ensureApiKey()
  }, [])

  return (
    <>
      <div
        ref={frameRef}
        className={`${styles.frame} boh-ai-frame`}
        data-surface={surface}
        data-sider={siderVisible ? 'open' : 'closed'}
      >
        {isMobile ? <MobileSider /> : siderCollapsed ? null : <Sider />}
        <main className={styles.main}>
          {saveError ? (
            <div className={styles.saveError} role="alert">
              <span>{t('sessionSaveFailed')}</span>
              <Button
                variant="outlined"
                size="s"
                disabled={importingHistory}
                onClick={retrySaveSessions}
              >
                {t('retry')}
              </Button>
            </div>
          ) : null}
          <div className={styles.content}>
            {siderCollapsed ? <CollapsedSider /> : null}
            {!ready || (activeId !== null && !session) ? (
              <div className={styles.loadingView}>
                {isMobile ? <MobileHeader /> : null}
                <div className={styles.loadingState} role="status" aria-live="polite">
                  <span>
                    {(!ready ? initError : sessionLoadError)
                      ? t(!ready ? 'sessionListLoadFailed' : 'sessionLoadFailed')
                      : t('sessionLoading')}
                  </span>
                  {(!ready ? initError : sessionLoadError) ? (
                    <Button
                      variant="outlined"
                      size="m"
                      onClick={() => {
                        if (!ready) {
                          void initChat()
                        } else if (activeId !== null) {
                          selectSession(activeId)
                        }
                      }}
                    >
                      {t('retry')}
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : session ? (
              <SessionView
                session={session}
                streaming={streaming}
                siderCollapsed={siderCollapsed}
              />
            ) : (
              <Welcome />
            )}
          </div>
        </main>
        {surface === 'work' ? (
          <Workbench
            session={session}
            streaming={streaming}
            onCollapse={() => applySurface('chat')}
          />
        ) : null}
        <SearchPanel />
      </div>
      <SettingsDialog />
      <Toast />
    </>
  )
}
