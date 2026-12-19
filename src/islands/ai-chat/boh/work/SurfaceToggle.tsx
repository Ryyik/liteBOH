import clsx from 'clsx'
import { useSettings, type Surface } from '../../app/services/settings.js'
import { applySurface } from './surface.js'
import styles from './Workbench.module.css'

const OPTIONS: Array<{ value: Surface; label: string; name: string }> = [
  { value: 'chat', label: 'Chat', name: 'Bolek' },
  { value: 'work', label: 'Work', name: 'Bolek Work' },
]

/** 形态切换胶囊：Chat（Bolek）/ Work（Bolek Work）；点击同步 settings 与 hash query `?surface=work`。 */
export const SurfaceToggle = () => {
  const surface = useSettings((state) => state.surface)
  return (
    <div className={styles.surfaceToggle} role="group" aria-label="Bolek 形态">
      {OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          className={clsx(
            styles.surfaceOption,
            surface === option.value && styles.surfaceOptionActive
          )}
          aria-pressed={surface === option.value}
          aria-label={option.name}
          title={option.name}
          onClick={() => {
            if (surface !== option.value) {
              applySurface(option.value)
            }
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
