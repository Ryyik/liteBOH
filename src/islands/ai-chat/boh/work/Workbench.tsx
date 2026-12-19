import clsx from 'clsx'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { WorkArtifact } from '@/utils/ai/types.js'
import { artifactToHtmlDocument, downloadArtifact } from '@/utils/ai/artifacts.js'
import { showToast } from '../../app/components/base/toastState.js'
import { getVisibleMessages } from '../../app/services/chat/branches.js'
import type { Session } from '../../app/services/chat/types.js'
import { buildReplyView } from '../../app/services/chat/view.js'
import styles from './Workbench.module.css'
import './work.css'

const wideQuery = typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)') : null

const subscribeWide = (onChange: () => void) => {
  wideQuery?.addEventListener('change', onChange)
  return () => wideQuery?.removeEventListener('change', onChange)
}

/** 桌面宽屏（≥1024px）右侧常驻工作台；窄屏 / 竖屏改为「工作台」按钮打开的底部抽屉。 */
const useIsWide = () => useSyncExternalStore(subscribeWide, () => wideQuery?.matches ?? false)

const STEP_STATUS_LABEL: Record<string, string> = {
  running: '进行中',
  done: '完成',
  error: '失败',
}

/** 只汇总当前会话可见分支里的产物（分支切换 / 会话切换时工作台跟着变）。 */
const collectArtifacts = (session: Session | undefined): WorkArtifact[] => {
  if (!session) {
    return []
  }
  const byId = new Map<string, WorkArtifact>()
  for (const message of getVisibleMessages(session)) {
    if (message.role !== 'assistant') {
      continue
    }
    for (const block of message.blocks) {
      if (block.type === 'artifact') {
        byId.set(block.artifact.id, block.artifact)
      }
    }
  }
  return [...byId.values()]
}

/**
 * Bolek Work 右侧工作台：产物列表 + 预览（html iframe 仅 allow-scripts）/ 下载、
 * 当前回复的步骤时间线、可折叠来源列表。
 */
export const Workbench = ({
  session,
  streaming,
  onCollapse,
}: {
  session?: Session
  streaming: boolean
  onCollapse: () => void
}) => {
  const isWide = useIsWide()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const visible = useMemo(() => (session ? getVisibleMessages(session) : []), [session])
  const artifacts = useMemo(() => collectArtifacts(session), [session])
  const lastAssistant = useMemo(() => {
    for (let i = visible.length - 1; i >= 0; i -= 1) {
      const message = visible[i]
      if (message.role === 'assistant') {
        return message
      }
    }
    return null
  }, [visible])
  const view = useMemo(
    () => (lastAssistant ? buildReplyView(lastAssistant, streaming) : null),
    [lastAssistant, streaming]
  )
  const toolSteps = view?.toolSteps ?? []
  const sources = view?.sources ?? []
  // 默认展示最新产物；用户点选旧产物后保持选择，直到它从当前会话消失。
  const active =
    (selectedId ? artifacts.find((item) => item.id === selectedId) : undefined) ??
    artifacts.at(-1) ??
    null

  useEffect(() => {
    setSelectedId(null)
  }, [session?.id])

  useEffect(() => {
    if (isWide) {
      setDrawerOpen(false)
    }
  }, [isWide])

  useEffect(() => {
    if (isWide || !drawerOpen) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawerOpen(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [drawerOpen, isWide])

  const download = (artifact: WorkArtifact) => {
    void downloadArtifact(artifact).catch((error) => {
      console.warn('[bolek-work] 产物下载失败', error)
      showToast('导出失败，请稍后重试')
    })
  }

  const close = () => {
    if (isWide) {
      // 宽屏收起工作台 = 退出 Work 形态回到 Chat 形态
      onCollapse()
    } else {
      setDrawerOpen(false)
    }
  }

  const panel = (
    <>
      <header className={styles.header}>
        <h2 className={styles.brand}>Bolek Work</h2>
        <button type="button" className={styles.closeButton} aria-label="收起工作台" onClick={close}>
          ×
        </button>
      </header>
      <div className={styles.body}>
        <section className={styles.section} aria-label="产物">
          <h3 className={styles.sectionTitle}>产物</h3>
          {artifacts.length > 0 ? (
            <ul className={styles.artifactList}>
              {artifacts.map((artifact, index) => (
                <li
                  key={`${artifact.id}-${index}`}
                  className={clsx(
                    styles.artifact,
                    active?.id === artifact.id && styles.artifactActive
                  )}
                >
                  <button
                    type="button"
                    className={styles.artifactButton}
                    aria-pressed={active?.id === artifact.id}
                    onClick={() => setSelectedId(artifact.id)}
                  >
                    <span className={styles.kindBadge}>{artifact.kind.toUpperCase()}</span>
                    <span className={styles.artifactTitle}>{artifact.title}</span>
                  </button>
                  <button
                    type="button"
                    className={styles.downloadButton}
                    aria-label={`下载 ${artifact.title}`}
                    onClick={() => download(artifact)}
                  >
                    下载
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.empty}>暂无产物。在 Work 形态下让 Bolek 生成文档、页面或表格。</p>
          )}
          {active ? (
            <div className={styles.preview}>
              {active.kind === 'html' ? (
                <iframe
                  title={active.title}
                  sandbox="allow-scripts"
                  srcDoc={artifactToHtmlDocument(active)}
                />
              ) : (
                <pre className={styles.previewText}>{active.content}</pre>
              )}
            </div>
          ) : null}
        </section>
        <section className={styles.section} aria-label="步骤">
          <h3 className={styles.sectionTitle}>步骤</h3>
          {toolSteps.length > 0 ? (
            <ol className={styles.stepList}>
              {toolSteps.map((step, index) => (
                <li key={`${step.callId}-${index}`} className={styles.step} data-status={step.status}>
                  <span className={styles.stepDot} aria-hidden="true" />
                  <span className={styles.stepText}>{step.summary || step.name}</span>
                  <span className={styles.stepStatus}>
                    {STEP_STATUS_LABEL[step.status] ?? step.status}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className={styles.empty}>暂无步骤</p>
          )}
        </section>
        <section className={styles.section} aria-label="来源">
          <h3 className={styles.sectionTitle}>来源</h3>
          {sources.length > 0 ? (
            <details className={styles.sources}>
              <summary>来源（{sources.length}）</summary>
              <ul className={styles.sourceList}>
                {sources.map((source) => (
                  <li key={source.url}>
                    <a
                      className={styles.sourceLink}
                      href={source.url}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      {source.title}
                    </a>
                  </li>
                ))}
              </ul>
            </details>
          ) : (
            <p className={styles.empty}>暂无来源</p>
          )}
        </section>
      </div>
    </>
  )

  if (!isWide) {
    return (
      <>
        <button
          type="button"
          className={styles.drawerToggle}
          aria-label="打开 Bolek Work 工作台"
          aria-expanded={drawerOpen}
          onClick={() => setDrawerOpen(true)}
        >
          工作台
          {artifacts.length > 0 ? (
            <span className={styles.drawerCount}>{artifacts.length}</span>
          ) : null}
        </button>
        {drawerOpen ? (
          <div className={styles.drawerLayer}>
            <div
              className={styles.backdrop}
              aria-hidden="true"
              onClick={() => setDrawerOpen(false)}
            />
            <aside
              className={clsx(styles.workbench, styles.drawer)}
              data-boh-workbench
              aria-label="Bolek Work 工作台"
            >
              {panel}
            </aside>
          </div>
        ) : null}
      </>
    )
  }

  return (
    <aside className={styles.workbench} data-boh-workbench aria-label="Bolek Work 工作台">
      {panel}
    </aside>
  )
}
