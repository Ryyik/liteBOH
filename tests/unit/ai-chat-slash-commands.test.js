// tests/unit/ai-chat-slash-commands.test.js
import { describe, it, expect } from 'vitest';
import {
  SLASH_COMMANDS,
  filterSlashCommands,
  parseSlashInput,
  toggleForcedTool,
  formatSlashHelp,
} from '../../src/islands/ai-chat/boh/slash/commands.ts';

describe('V2 斜杠命令（精简保留）', () => {
  it('12 条命令且不含 temp/compress', () => {
    const keys = SLASH_COMMANDS.map((c) => c.keyword);
    expect(keys).toEqual([
      'chat',
      'work',
      'new',
      'clear',
      'model',
      'settings',
      'usage',
      'stop',
      'web',
      'memory',
      'cloud',
      'help',
    ]);
    expect(keys).not.toContain('temp');
    expect(keys).not.toContain('compress');
  });
  it('前缀过滤与解析', () => {
    expect(filterSlashCommands('/we').map((c) => c.keyword)).toEqual(['web']);
    expect(filterSlashCommands('abc')).toEqual([]);
    expect(parseSlashInput('/model Balance')).toMatchObject({
      command: { keyword: 'model' },
      arg: 'Balance',
    });
    expect(parseSlashInput('/work')).toMatchObject({ command: { keyword: 'work' }, arg: '' });
  });
  it('工具工具覆盖命令带 tool 定义', () => {
    expect(SLASH_COMMANDS.find((c) => c.keyword === 'web')).toMatchObject({ tool: 'web_search' });
    expect(SLASH_COMMANDS.find((c) => c.keyword === 'cloud')).toMatchObject({
      tool: 'memory_search',
      args: { sources: ['cloud_entry'] },
    });
  });
});

describe('V2 斜杠命令边界（菜单只认未带参数的命令词）', () => {
  it('空命令词列出全部；带空白 / 换行 / 未知命令词关闭菜单', () => {
    expect(filterSlashCommands('/')).toHaveLength(12);
    expect(filterSlashCommands('/model Balance')).toEqual([]);
    expect(filterSlashCommands('/model ')).toEqual([]);
    expect(filterSlashCommands('/we\nb')).toEqual([]);
    expect(filterSlashCommands('/zzz')).toEqual([]);
  });
  it('解析：大小写不敏感、参数去首尾空白、非命令/未知/多行返回 null', () => {
    expect(parseSlashInput('/WEB')).toMatchObject({ command: { keyword: 'web' }, arg: '' });
    expect(parseSlashInput('/model  Balance  ')).toMatchObject({ arg: 'Balance' });
    expect(parseSlashInput('/model Balance 模式')).toMatchObject({ arg: 'Balance 模式' });
    expect(parseSlashInput('/unknown')).toBeNull();
    expect(parseSlashInput('hello /web')).toBeNull();
    expect(parseSlashInput('/web\n第二行')).toBeNull();
    expect(parseSlashInput('/')).toBeNull();
  });
  it('帮助文案由命令表派生', () => {
    expect(formatSlashHelp()).toBe(
      '/chat /work /new /clear /model /settings /usage /stop /web /memory /cloud /help',
    );
  });
});

describe('V2 下一轮工具覆盖切换 toggleForcedTool', () => {
  it('首次开启强制并清掉同名 disable；再次切换取消后回到 null', () => {
    const on = toggleForcedTool({ disable: ['web_search', 'site_search'] }, { tool: 'web_search' });
    expect(on.enabled).toBe(true);
    expect(on.override).toEqual({
      force: [{ name: 'web_search' }],
      disable: ['site_search'],
    });
    const off = toggleForcedTool(on.override, { tool: 'web_search' });
    expect(off.enabled).toBe(false);
    expect(off.override).toEqual({ disable: ['site_search'] });
    const cleared = toggleForcedTool(off.override, { tool: 'web_search', args: undefined });
    expect(cleared.override).toEqual({
      force: [{ name: 'web_search' }],
      disable: ['site_search'],
    });
  });
  it('force 清空且无 disable 时返回 null', () => {
    const on = toggleForcedTool(null, { tool: 'web_search' });
    expect(on.override).toEqual({ force: [{ name: 'web_search' }] });
    expect(toggleForcedTool(on.override, { tool: 'web_search' })).toEqual({
      override: null,
      enabled: false,
    });
  });
  it('同工具不同参数互相替换：/cloud 之后 /memory 只保留后者；再 /cloud 回到前者', () => {
    const cloud = toggleForcedTool(null, {
      tool: 'memory_search',
      args: { sources: ['cloud_entry'] },
    });
    expect(cloud.override).toEqual({
      force: [{ name: 'memory_search', args: { sources: ['cloud_entry'] } }],
    });
    const memory = toggleForcedTool(cloud.override, { tool: 'memory_search' });
    expect(memory.enabled).toBe(true);
    expect(memory.override).toEqual({ force: [{ name: 'memory_search' }] });
    const back = toggleForcedTool(memory.override, {
      tool: 'memory_search',
      args: { sources: ['cloud_entry'] },
    });
    expect(back.enabled).toBe(true);
    expect(back.override).toEqual({
      force: [{ name: 'memory_search', args: { sources: ['cloud_entry'] } }],
    });
  });
});
