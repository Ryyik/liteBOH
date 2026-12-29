import clsx from 'clsx'
import { ModelSelect } from './ModelSelect.js'
import { memo, useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { IconPaperclipOutline16, IconSendOutline16, IconStopFill16 } from '../base/icons.js'
import { useSettings } from '../../services/settings.js'
import { applySurface } from '../../../boh/work/surface.js'
import { useModelCapability } from '../../services/model-capability.js'
import { useIsMobile } from '../../app/viewport.js'
import {
  appendImageUploadLimitCard,
  clearSession,
  newChat,
  sendMessage,
  setChatModel,
  setPendingToolOverride,
  stopReply,
  useChatStore,
} from '../../services/chat/store.js'
import { loadRuntimeModels } from '../../services/api/boh-transport.js'
import {
  addDraftFiles,
  EMPTY_DRAFT,
  getDraft,
  prepareDraftMessage,
  removeDraftAttachment,
  retryDraftAttachment,
  setDraftText,
  useDrafts,
} from '../../services/chat/drafts.js'
import { IconButton } from '../base/IconButton.js'
import { ensureApiKey, openSettings } from '../settings/settingsDialogState.js'
import { DragMask, useFileDrop } from './DragMask.js'
import { showToast } from '../base/toastState.js'
import { ACCEPT, useUploads } from '../../services/attachments.js'
import { DraftAttachments } from './DraftAttachments.js'
import { translate, useTranslate, type TranslationKey } from '../../i18n/index.js'
import { SlashMenu } from '../../../boh/slash/SlashMenu.js'
import {
  addTodayImageUploadCount,
  buildImageUploadLimitCard,
  planImageUploadForCurrentTier,
} from '../../services/image-upload-quota.js'
import {
  filterSlashCommands,
  formatSlashHelp,
  parseSlashInput,
  toggleForcedTool,
} from '../../../boh/slash/commands.js'
import type { SlashCommand } from '../../../boh/slash/commands.js'
import styles from './ChatInput.module.css'

/** 输入框：自适应高度的文本框 + 模型选择 + 图片附件（仅 multimodal 模型）+ 发送 / 停止 */
export const ChatInput = memo(function ChatInput({ sessionId }: { sessionId: string | null }) {
  // 切换目标时释放 DOM 状态；文字与附件由草稿服务保留。
  return <Input key={sessionId === null ? 'new' : `session:${sessionId}`} sessionId={sessionId} />
})

/** 斜杠 /web /memory /cloud 的轻提示文案（命令表只声明强制哪个工具，不写执行文案） */
const TOGGLE_TOASTS: Record<string, { on: TranslationKey; off: TranslationKey }> = {
  web: { on: 'slashToggleWebOn', off: 'slashToggleWebOff' },
  memory: { on: 'slashToggleMemoryOn', off: 'slashToggleMemoryOff' },
  cloud: { on: 'slashToggleCloudOn', off: 'slashToggleCloudOff' },
}

/** `/model <arg>`：在运行时模型清单里按 id / name 大小写不敏感匹配（精确优先，其次包含）。 */
const switchModelByArg = async (arg: string) => {
  const models = await loadRuntimeModels()
  const needle = arg.trim().toLowerCase()
  if (!needle) {
    const names = models.map((model) => model.name || model.id).filter(Boolean)
    showToast(
      names.length > 0
        ? translate('slashModelAvailable', {
            models: names.join(translate('slashModelListSeparator')),
          })
        : translate('slashModelAvailableEmpty')
    )
    return
  }
  const exact = models.find(
    (model) => model.id.toLowerCase() === needle || model.name.toLowerCase() === needle
  )
  const hit =
    exact ??
    models.find(
      (model) =>
        model.id.toLowerCase().includes(needle) || model.name.toLowerCase().includes(needle)
    )
  if (!hit) {
    showToast(translate('slashModelNotFound', { name: arg }))
    return
  }
  setChatModel(hit.id, hit.capability)
  showToast(translate('slashModelSwitched', { name: hit.name }))
}

/** 拖拽上传只在 multimodal 模型下挂载：非多模态时连 document 级拖拽监听都不装。 */
const FileDropLayer = ({ onDrop }: { onDrop: (files: File[]) => void }) => {
  const dragging = useFileDrop(onDrop)
  return dragging ? <DragMask /> : null
}

const Input = ({ sessionId }: { sessionId: string | null }) => {
  const t = useTranslate()
  const draft = useDrafts((state) => state.drafts.get(sessionId) ?? EMPTY_DRAFT)
  const { text, attachments } = draft
  // 斜杠菜单：只认「未带参数的命令词」（filterSlashCommands 已限定以 / 开头、单行、无空白）
  const slashItems = useMemo(() => filterSlashCommands(text), [text])
  const [slashIndex, setSlashIndex] = useState(0)
  const [slashDismissed, setSlashDismissed] = useState(false)
  const slashListId = useId()
  const slashOpen = slashItems.length > 0 && !slashDismissed
  const activeSlashIndex = slashItems.length > 0 ? Math.min(slashIndex, slashItems.length - 1) : 0
  const activeSlashCommand = slashOpen ? slashItems[activeSlashIndex] : undefined
  const setText = (value: string) => {
    setDraftText(sessionId, value)
    // 输入变化后重新评估菜单（Esc 关掉后再次输入会恢复），并把高亮拉回第一项
    setSlashDismissed(false)
    setSlashIndex(0)
  }
  const draftReady = useUploads((state) => prepareDraftMessage(draft, state.tasks) !== null)
  const streaming = useChatStore(
    (state) => sessionId !== null && Object.hasOwn(state.streaming, sessionId)
  )
  const canAttachImages = useModelCapability((state) => state.capability === 'multimodal')
  const importingHistory = useChatStore((state) => state.importingHistory)
  const isMobile = useIsMobile()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const togglesRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const toggles = togglesRef.current
    if (!toggles) {
      return
    }

    const updateLabels = () => {
      toggles.classList.remove(styles.collapsedToggles)
      toggles.classList.toggle(styles.collapsedToggles, toggles.scrollWidth > toggles.clientWidth)
    }

    updateLabels()
    const observer = new ResizeObserver(updateLabels)
    observer.observe(toggles)
    // 模型选择器按文案自适应宽度：切换模型只改子元素宽度、容器尺寸不变，
    // 不观察子元素的话溢出时不会折叠。
    for (const child of toggles.children) {
      observer.observe(child)
    }
    return () => observer.disconnect()
  }, [t])

  const acceptFiles = async (files: File[]) => {
    if (
      !canAttachImages ||
      files.length === 0 ||
      useChatStore.getState().importingHistory ||
      !ensureApiKey()
    ) {
      return
    }
    // 每日图片上传限额：Standard 4 / Pro 30 / Max 100 / Ultra 不限量；超出部分不加入草稿，
    // 并在对话流里插一张限额提示卡。
    const plan = await planImageUploadForCurrentTier(files.length)
    if (plan.allowed > 0) {
      const error = addDraftFiles(
        sessionId,
        files.slice(0, plan.allowed),
        useSettings.getState().apiKey ?? '',
      )
      if (error) {
        showToast(error)
      } else {
        addTodayImageUploadCount(plan.allowed)
      }
    }
    if (plan.blocked > 0) {
      const card = buildImageUploadLimitCard(plan, plan.used + plan.allowed)
      appendImageUploadLimitCard(sessionId, card)
    }
  }
  const retryFile = useCallback(
    (id: string) => {
      if (!useChatStore.getState().importingHistory && ensureApiKey()) {
        retryDraftAttachment(sessionId, id, useSettings.getState().apiKey ?? '')
      }
    },
    [sessionId]
  )
  const removeFile = useCallback(
    (id: string) => {
      if (!useChatStore.getState().importingHistory) {
        removeDraftAttachment(sessionId, id)
      }
    },
    [sessionId]
  )

  // 排队、上传中或上传失败的附件都留在输入框，全部上传成功后才能发送
  const canSend = !importingHistory && !streaming && draftReady

  const runSlashCommand = (command: SlashCommand, arg: string) => {
    // 不论哪种命令，执行后都清空输入框：不把命令词留在草稿里，也不当作普通消息发给模型
    setText('')
    switch (command.keyword) {
      case 'chat':
      case 'work':
        // surface 真源在 settings.surface；直接调用 applySurface（写 settings + 同步 hash），
        // 不再派发 window 事件（plans/054 · Lane B）。
        applySurface(command.keyword)
        return
      case 'new':
        newChat()
        return
      case 'clear':
        if (sessionId) {
          clearSession(sessionId)
        }
        return
      case 'model':
        void switchModelByArg(arg)
        return
      case 'settings':
      case 'usage':
        // 用量卡在「通用设置」第一位：/usage 打开设置即可看到用量
        openSettings('general')
        return
      case 'stop': {
        const chat = useChatStore.getState()
        if (sessionId && Object.hasOwn(chat.streaming, sessionId)) {
          stopReply(sessionId)
        }
        return
      }
      case 'web':
      case 'memory':
      case 'cloud': {
        // 下一轮强制调用对应工具；再执行一次同名同参数命令即取消（/cloud 与 /memory 互相替换）
        const { override, enabled } = toggleForcedTool(
          useChatStore.getState().pendingToolOverride,
          command
        )
        setPendingToolOverride(override)
        const copy = TOGGLE_TOASTS[command.keyword]
        showToast(translate(enabled ? copy.on : copy.off))
        return
      }
      case 'help':
        showToast(translate('slashHelp', { commands: formatSlashHelp() }))
        return
      default:
        return
    }
  }

  const pickSlashCommand = (command: SlashCommand) => {
    if (command.kind === 'arg') {
      // 带参数的命令：输入框替换成 `/${keyword} ` 并保持聚焦，等用户补参数
      setText(`/${command.keyword} `)
      textareaRef.current?.focus()
      return
    }
    // action / toggle 选中即执行
    runSlashCommand(command, '')
  }

  const send = () => {
    if (useChatStore.getState().importingHistory) {
      return
    }
    const latest = getDraft(sessionId)
    // 斜杠命令（含带参数的 /model Balance）走命令执行，绝不把命令词当普通消息发给模型
    const parsed = parseSlashInput(latest.text)
    if (parsed) {
      runSlashCommand(parsed.command, parsed.arg)
      return
    }
    if (!prepareDraftMessage(latest, useUploads.getState().tasks)) {
      return
    }
    // 文本与上传完成态由提交动作读取最新快照，不使用上一次渲染的草稿。
    if (!ensureApiKey() || !sendMessage(sessionId)) {
      return
    }
    if (isMobile) {
      textareaRef.current?.blur()
    } else {
      textareaRef.current?.focus()
    }
  }

  return (
    <div
      className={clsx(styles.wrapper, sessionId === null ? styles.home : styles.session)}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          textareaRef.current?.focus({ preventScroll: true })
        }
      }}
    >
      {slashOpen && (
        <SlashMenu
          items={slashItems}
          activeIndex={activeSlashIndex}
          onHover={setSlashIndex}
          onPick={pickSlashCommand}
          listboxId={slashListId}
        />
      )}
      {canAttachImages && (
        <DraftAttachments items={attachments} onRetry={retryFile} onRemove={removeFile} />
      )}
      <div className={styles.textareaWrapper}>
        <textarea
          ref={textareaRef}
          className={styles.textarea}
          placeholder={t('chatInputPlaceholderChat')}
          rows={2}
          // 移动端不自动聚焦，避免一打开就弹出键盘
          autoFocus={!isMobile}
          disabled={importingHistory}
          value={text}
          aria-autocomplete="list"
          aria-controls={slashOpen ? slashListId : undefined}
          aria-activedescendant={
            activeSlashCommand ? `${slashListId}-${activeSlashCommand.keyword}` : undefined
          }
          onChange={(event) => setText(event.target.value)}
          onMouseDown={(event) => {
            // 首次点击时手动聚焦，避免 Safari 把整个页面滚到输入框位置。
            if (isMobile && event.button === 0 && document.activeElement !== event.currentTarget) {
              event.preventDefault()
              event.currentTarget.focus({ preventScroll: true })
            }
          }}
          onKeyDown={(event) => {
            const composing = event.nativeEvent.isComposing
            // 菜单打开时：↑↓ 循环切换、Esc 关闭、Enter/Tab 选中当前项（不发送）；输入法组合中全部让行
            if (slashOpen && !composing) {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                setSlashIndex((activeSlashIndex + 1) % slashItems.length)
                return
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault()
                setSlashIndex((activeSlashIndex - 1 + slashItems.length) % slashItems.length)
                return
              }
              if (event.key === 'Escape') {
                event.preventDefault()
                setSlashDismissed(true)
                return
              }
              if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey) {
                event.preventDefault()
                if (activeSlashCommand) {
                  pickSlashCommand(activeSlashCommand)
                }
                return
              }
            }
            if (event.key === 'Enter' && !event.shiftKey && !composing) {
              event.preventDefault()
              send()
            }
          }}
          onPaste={(event) => {
            if (!canAttachImages) {
              return
            }
            const files = Array.from(event.clipboardData.files)
            if (files.length > 0) {
              event.preventDefault()
              acceptFiles(files)
            }
          }}
        />
        <div className={styles.mirror} aria-hidden>
          {`${text}\n`}
        </div>
      </div>
      <div className={styles.functionRow}>
        <div ref={togglesRef} className={styles.toggles}>
          <ModelSelect />
        </div>
        <div className={styles.right}>
          {canAttachImages && (
            <>
              <IconButton
                size="m"
                tone="primary"
                icon={<IconPaperclipOutline16 />}
                tooltip={t('uploadFile')}
                disabled={importingHistory}
                onClick={() => ensureApiKey() && fileInputRef.current?.click()}
              />
              <input
                ref={fileInputRef}
                type="file"
                multiple
                hidden
                accept={ACCEPT}
                onChange={(event) => {
                  acceptFiles(Array.from(event.target.files ?? []))
                  event.target.value = ''
                }}
              />
            </>
          )}
          {streaming && sessionId ? (
            <button
              type="button"
              className={styles.sendButton}
              aria-label={t('chatInputStopButtonTooltip')}
              onClick={() => {
                stopReply(sessionId)
              }}
            >
              <IconStopFill16 />
            </button>
          ) : (
            <button
              type="button"
              className={clsx(styles.sendButton, !canSend && styles.disabled)}
              aria-label={t('send')}
              aria-disabled={!canSend}
              onClick={send}
            >
              <IconSendOutline16 />
            </button>
          )}
        </div>
      </div>
      {canAttachImages && <FileDropLayer onDrop={acceptFiles} />}
    </div>
  )
}
