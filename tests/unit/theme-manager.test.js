import { beforeEach, describe, expect, it, vi } from 'vitest';

// Mock DOM globals before module import
const mockSetAttribute = vi.fn();
const mockRemoveAttribute = vi.fn();
const mockClassList = { toggle: vi.fn() };
const mockQuerySelectorAll = vi.fn(() => []);
const mockQuerySelector = vi.fn(() => null);
const mockDispatchEvent = vi.fn();
const mockMatchMedia = vi.fn(() => ({
  matches: false,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  addListener: vi.fn(),
  removeListener: vi.fn(),
}));

vi.stubGlobal('document', {
  documentElement: {
    setAttribute: mockSetAttribute,
    removeAttribute: mockRemoveAttribute,
    classList: mockClassList,
  },
  querySelectorAll: mockQuerySelectorAll,
  querySelector: mockQuerySelector,
});

vi.stubGlobal('window', {
  dispatchEvent: mockDispatchEvent,
  matchMedia: mockMatchMedia,
  localStorage: globalThis.localStorage,
  navigator: { userAgent: '', maxTouchPoints: 0 },
});

vi.mock('../../src/utils/theme-css-loader.js', () => ({
  ensureThemeCSS: vi.fn(() => Promise.resolve()),
}));

// 纯平样式按需 import：mock 掉 CSS 模块（避免测试进程解析样式），并记下加载次数
const materialCssLoads = vi.hoisted(() => ({ count: 0 }));
vi.mock('@/styles/themes/material.css', () => {
  materialCssLoads.count += 1;
  return {};
});

let ThemeManager;
let ensureThemeCSS;

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  localStorage.clear();
  const mod = await import('../../src/utils/theme-manager.js');
  ThemeManager = mod.themeManager.constructor;
  ensureThemeCSS = (await import('../../src/utils/theme-css-loader.js')).ensureThemeCSS;
  materialCssLoads.count = 0;
});

function createInstance() {
  const tm = new ThemeManager();
  // Stub applyTheme to avoid DOM side effects in non-DOM tests
  tm.applyTheme = function (theme, pref) {
    this.theme = theme;
    this.preference = pref || this.preference;
  };
  return tm;
}

describe('theme-manager: constructor', () => {
  it('starts with the light theme', () => {
    const tm = createInstance();
    expect(tm.theme).toBe('light');
    expect(tm.preference).toBe('light');
    expect(tm.uiStyle).toBe('glass');
    expect(tm.initialized).toBe(false);
  });

  it('starts with empty listeners array', () => {
    const tm = createInstance();
    expect(tm.listeners).toEqual([]);
  });
});

describe('theme-manager: resolveTheme', () => {
  it('returns light for system when system prefers light', () => {
    const tm = createInstance();
    vi.spyOn(tm, 'getSystemTheme').mockReturnValue('light');
    expect(tm.resolveTheme('system')).toBe('light');
  });

  it('returns dark for system when system prefers dark', () => {
    const tm = createInstance();
    vi.spyOn(tm, 'getSystemTheme').mockReturnValue('dark');
    expect(tm.resolveTheme('system')).toBe('dark');
  });

  it('returns preference directly when not system', () => {
    const tm = createInstance();
    expect(tm.resolveTheme('light')).toBe('light');
    expect(tm.resolveTheme('dark')).toBe('dark');
    expect(tm.resolveTheme('home-cat')).toBe('home-cat');
    expect(tm.resolveTheme('anniversary-mc')).toBe('anniversary-mc');
  });

  it('uses current preference when no argument', () => {
    const tm = createInstance();
    tm.preference = 'dark';
    expect(tm.resolveTheme()).toBe('dark');
  });

  it('resolves material to the system theme (light)', () => {
    const tm = createInstance();
    vi.spyOn(tm, 'getSystemTheme').mockReturnValue('light');
    expect(tm.resolveTheme('material')).toBe('light');
  });

  it('resolves material to the system theme (dark)', () => {
    const tm = createInstance();
    vi.spyOn(tm, 'getSystemTheme').mockReturnValue('dark');
    expect(tm.resolveTheme('material')).toBe('dark');
  });
});

describe('theme-manager: toggle', () => {
  it('toggles from light to dark', () => {
    const tm = createInstance();
    tm.theme = 'light';
    const result = tm.toggle();
    expect(result).toBe('dark');
    expect(tm.theme).toBe('dark');
    expect(tm.preference).toBe('dark');
  });

  it('toggles from dark to light', () => {
    const tm = createInstance();
    tm.theme = 'dark';
    const result = tm.toggle();
    expect(result).toBe('light');
    expect(tm.theme).toBe('light');
    expect(tm.preference).toBe('light');
  });
});

describe('theme-manager: setTheme', () => {
  it('sets theme to light', () => {
    const tm = createInstance();
    tm.theme = 'dark';
    tm.setTheme('light');
    expect(tm.theme).toBe('light');
    expect(tm.preference).toBe('light');
  });

  it('sets theme to dark', () => {
    const tm = createInstance();
    tm.setTheme('dark');
    expect(tm.theme).toBe('dark');
    expect(tm.preference).toBe('dark');
  });

  it('sets theme to home-cat', () => {
    const tm = createInstance();
    tm.setTheme('home-cat');
    expect(tm.theme).toBe('home-cat');
    expect(tm.preference).toBe('home-cat');
  });

  it('sets theme to the eighth anniversary MC theme', () => {
    const tm = createInstance();
    tm.setTheme('anniversary-mc');
    expect(tm.theme).toBe('anniversary-mc');
    expect(tm.preference).toBe('anniversary-mc');
  });

  it('sets theme to material as a preference resolved via system', () => {
    const tm = createInstance();
    vi.spyOn(tm, 'getSystemTheme').mockReturnValue('dark');
    tm.setTheme('material');
    expect(tm.preference).toBe('material');
    expect(tm.theme).toBe('dark');
    expect(localStorage.getItem('boh-theme')).toBe('material');
  });

  it('ignores invalid theme values', () => {
    const tm = createInstance();
    tm.theme = 'light';
    tm.preference = 'light';
    tm.setTheme('invalid');
    expect(tm.theme).toBe('light');
    expect(tm.preference).toBe('light');
  });
});

describe('theme-manager: getTheme / getPreference / getUiStyle', () => {
  it('getTheme returns current theme', () => {
    const tm = createInstance();
    tm.theme = 'dark';
    expect(tm.getTheme()).toBe('dark');
  });

  it('getPreference returns current preference', () => {
    const tm = createInstance();
    tm.preference = 'system';
    expect(tm.getPreference()).toBe('system');
  });

  it('getUiStyle returns current uiStyle', () => {
    const tm = createInstance();
    tm.uiStyle = 'flat';
    expect(tm.getUiStyle()).toBe('flat');
  });
});

describe('theme-manager: setUiStyle', () => {
  it('sets uiStyle to flat', () => {
    const tm = createInstance();
    tm.setUiStyle('flat');
    expect(tm.uiStyle).toBe('flat');
  });

  it('sets uiStyle to glass', () => {
    const tm = createInstance();
    tm.uiStyle = 'flat';
    tm.setUiStyle('glass');
    expect(tm.uiStyle).toBe('glass');
  });

  it('ignores invalid uiStyle values', () => {
    const tm = createInstance();
    tm.uiStyle = 'glass';
    tm.setUiStyle('invalid');
    expect(tm.uiStyle).toBe('glass');
  });
});

describe('theme-manager: isDark', () => {
  it('returns true when theme is dark', () => {
    const tm = createInstance();
    tm.theme = 'dark';
    expect(tm.isDark()).toBe(true);
  });

  it('returns false when theme is light', () => {
    const tm = createInstance();
    tm.theme = 'light';
    expect(tm.isDark()).toBe(false);
  });
});

describe('theme-manager: resetToSystem', () => {
  it('resets preference to system', () => {
    const tm = createInstance();
    vi.spyOn(tm, 'getSystemTheme').mockReturnValue('light');
    tm.preference = 'dark';
    tm.theme = 'dark';
    tm.resetToSystem();
    expect(tm.preference).toBe('system');
  });
});

describe('theme-manager: addListener / removeListener', () => {
  it('adds and notifies listeners', () => {
    const tm = createInstance();
    const cb = vi.fn();
    tm.addListener(cb);
    tm.notifyListeners('dark', 'dark', 'glass');
    expect(cb).toHaveBeenCalledWith('dark', 'dark', 'glass');
  });

  it('removes listener', () => {
    const tm = createInstance();
    const cb = vi.fn();
    tm.addListener(cb);
    tm.removeListener(cb);
    tm.notifyListeners('dark', 'dark', 'glass');
    expect(cb).not.toHaveBeenCalled();
  });

  it('ignores non-function callbacks', () => {
    const tm = createInstance();
    tm.addListener('not a function');
    expect(tm.listeners).toHaveLength(0);
  });

  it('handles listener errors gracefully', () => {
    const tm = createInstance();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const badCb = vi.fn(() => {
      throw new Error('listener error');
    });
    const goodCb = vi.fn();
    tm.addListener(badCb);
    tm.addListener(goodCb);
    tm.notifyListeners('dark', 'dark', 'glass');
    expect(goodCb).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});

describe('theme-manager: init', () => {
  it('uses light when the user has not chosen a theme', () => {
    const tm = createInstance();

    tm.init();

    expect(tm.theme).toBe('light');
    expect(tm.preference).toBe('light');
    expect(localStorage.getItem('boh-theme')).toBeNull();
  });

  it('preserves a saved user theme', () => {
    localStorage.setItem('boh-theme', 'dark');
    const tm = createInstance();

    tm.init();

    expect(tm.theme).toBe('dark');
    expect(tm.preference).toBe('dark');
    expect(localStorage.getItem('boh-theme')).toBe('dark');
  });

  it('keeps a user theme choice across manager instances', () => {
    const first = createInstance();
    first.setTheme('home-cat');

    const next = createInstance();
    next.init();

    expect(next.theme).toBe('home-cat');
    expect(next.preference).toBe('home-cat');
    expect(localStorage.getItem('boh-theme')).toBe('home-cat');
  });

  it('falls back to light for an invalid saved theme', () => {
    localStorage.setItem('boh-theme', 'invalid');
    const tm = createInstance();

    tm.init();

    expect(tm.theme).toBe('light');
    expect(tm.preference).toBe('light');
  });

  it('does not re-initialize', () => {
    const tm = createInstance();
    tm.initialized = true;
    tm.init();
    tm.initialized = true;
    // Second call should be no-op
    tm.init();
    expect(tm.initialized).toBe(true);
  });

  it('restores a saved material preference (resolved to system theme)', () => {
    localStorage.setItem('boh-theme', 'material');
    const tm = createInstance();
    vi.spyOn(tm, 'getSystemTheme').mockReturnValue('dark');

    tm.init();

    expect(tm.preference).toBe('material');
    expect(tm.theme).toBe('dark');
    expect(localStorage.getItem('boh-theme')).toBe('material');
  });
});

describe('theme-manager: material (纯平模式)', () => {
  it('setAttribute data-boh-material on applyTheme and removes it when leaving', async () => {
    const tm = new ThemeManager();
    vi.spyOn(tm, 'getSystemTheme').mockReturnValue('dark');

    tm.setTheme('material');

    expect(mockSetAttribute).toHaveBeenCalledWith('data-theme', 'dark');
    expect(mockSetAttribute).toHaveBeenCalledWith('data-boh-material', 'true');
    expect(ensureThemeCSS).toHaveBeenCalledWith('dark');
    // 动态 import 是异步的：等它落地后再断言加载了 material.css
    await vi.waitFor(() => expect(materialCssLoads.count).toBe(1));

    mockRemoveAttribute.mockClear();
    tm.setTheme('light');

    expect(mockRemoveAttribute).toHaveBeenCalledWith('data-boh-material');
    expect(tm.preference).toBe('light');
    expect(tm.theme).toBe('light');
  });

  it('sets data-boh-material during init for a saved material preference', () => {
    localStorage.setItem('boh-theme', 'material');
    const tm = new ThemeManager();
    vi.spyOn(tm, 'getSystemTheme').mockReturnValue('light');

    tm.init();

    expect(tm.preference).toBe('material');
    expect(tm.theme).toBe('light');
    expect(mockSetAttribute).toHaveBeenCalledWith('data-boh-material', 'true');
  });

  it('registers the system theme listener under material', () => {
    const tm = createInstance();
    tm.preference = 'material';
    tm.updateSystemThemeListener();

    expect(tm.systemThemeQuery.addEventListener).toHaveBeenCalledWith(
      'change',
      tm.handleSystemThemeChange,
    );
    expect(tm.systemThemeQuery.removeEventListener).not.toHaveBeenCalled();
  });

  it('follows system theme changes while preference is material', () => {
    const tm = createInstance();
    tm.preference = 'material';
    vi.spyOn(tm, 'getSystemTheme').mockReturnValue('dark');

    tm.handleSystemThemeChange();

    expect(tm.theme).toBe('dark');
    expect(tm.preference).toBe('material');
  });

  it('does not follow system changes for non system-following preferences', () => {
    const tm = createInstance();
    tm.preference = 'light';
    tm.theme = 'light';
    vi.spyOn(tm, 'getSystemTheme').mockReturnValue('dark');

    tm.handleSystemThemeChange();

    expect(tm.theme).toBe('light');
    expect(tm.preference).toBe('light');
  });
});
