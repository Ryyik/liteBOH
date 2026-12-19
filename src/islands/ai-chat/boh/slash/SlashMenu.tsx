import clsx from 'clsx';
import { useEffect, useRef } from 'react';
import type { SlashCommand } from './commands.js';
import styles from './SlashMenu.module.css';

type SlashMenuProps = {
  items: readonly SlashCommand[];
  activeIndex: number;
  onHover: (index: number) => void;
  onPick: (command: SlashCommand) => void;
  /** 输入框通过 aria-controls / aria-activedescendant 关联 listbox 与当前项 */
  listboxId?: string;
};

/**
 * 斜杠命令菜单：渲染在输入框正上方（随输入框宽度铺开），供鼠标点选与读屏识别。
 * 键盘（↑↓ 切换 / Enter·Tab 选中 / Esc 关闭）由输入框统一接管，本组件只负责展示与点击。
 */
export const SlashMenu = ({ items, activeIndex, onHover, onPick, listboxId }: SlashMenuProps) => {
  const optionRefs = useRef<Array<HTMLDivElement | null>>([]);
  useEffect(() => {
    const active = optionRefs.current[activeIndex];
    if (active && typeof active.scrollIntoView === 'function') {
      active.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, items]);
  if (items.length === 0) {
    return null;
  }
  return (
    <div className={styles.menu} id={listboxId} role="listbox" aria-label="斜杠命令">
      {items.map((command, index) => {
        const active = index === activeIndex;
        return (
          <div
            key={command.keyword}
            ref={(node) => {
              optionRefs.current[index] = node;
            }}
            id={listboxId ? `${listboxId}-${command.keyword}` : undefined}
            role="option"
            aria-selected={active}
            className={clsx(styles.item, active && styles.active)}
            // 阻止 mousedown 把焦点从输入框夺走：点选后仍可继续打字
            onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={() => onHover(index)}
            onClick={() => onPick(command)}
          >
            <span className={styles.keyword}>/{command.keyword}</span>
            <span className={styles.copy}>
              <span className={styles.label}>{command.label}</span>
              <span className={styles.description}>{command.description}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
};
