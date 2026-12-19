import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'
import { useSettings, type Surface } from '../../app/services/settings.js'
import { isIslandActive, useIslandActive } from '../../app/services/island-lifecycle.js'
import { applySurface } from './surface.js'
import styles from './SurfaceMenu.module.css'

const OPTIONS: Array<{ value: Surface; label: string }> = [
  { value: 'chat', label: 'Bolek Chat' },
  { value: 'work', label: 'Bolek Work' },
]

/**
 * 侧栏标题处的形态切换（Bolek ▾ → Bolek Chat / Bolek Work）。
 * 2026-12-19：从输入区移到标题，输入区只留模型选择与上传。
 */
export const SurfaceMenu = () => {
  const surface = useSettings((state) => state.surface)
  const islandActive = useIslandActive((state) => state.active)
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!islandActive && open) setOpen(false)
  }, [islandActive, open])

  useEffect(() => {
    if (!open || !islandActive) return
    const onPointerDown = (event: PointerEvent) => {
      if (!isIslandActive()) return
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (isIslandActive() && event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [islandActive, open])

  return (
    <div className={styles.root} ref={rootRef}>
      <button
        type="button"
        className={styles.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="切换 Bolek 形态"
        title="切换 Bolek Chat / Bolek Work"
        onClick={() => setOpen((value) => !value)}
      >
        <span className={styles.label}>{surface === 'work' ? 'Bolek Work' : 'Bolek'}</span>
        <svg
          aria-hidden
          className={styles.chevron}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && islandActive ? (
        <div className={styles.menu} role="menu" aria-label="Bolek 形态">
          {OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="menuitemradio"
              aria-checked={surface === option.value}
              className={clsx(styles.option, surface === option.value && styles.optionActive)}
              onClick={() => {
                applySurface(option.value)
                setOpen(false)
              }}
            >
              <span>{option.label}</span>
              {surface === option.value ? (
                <span className={styles.check} aria-hidden>
                  ✓
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
