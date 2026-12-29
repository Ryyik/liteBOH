import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  MAX_IMAGES_PER_MESSAGE,
  MAX_IMAGE_DATAURL_BYTES,
  MAX_IMAGE_HISTORY,
  appendImageMarker,
  buildAgentHistory,
  buildUserAgentMessage,
  buildUserContentParts,
  formatImageMarker,
  selectImageUrlsWithinBudget,
} from '../../src/islands/ai-chat/app/services/chat/agent-bridge.ts';
import {
  ACCEPT,
  ACCEPTED_EXTS,
  MAX_SIZE_MB,
  validateFiles,
} from '../../src/islands/ai-chat/app/services/attachments.ts';

const read = (p) => readFileSync(p, 'utf8');

// 内存版 db：让 store / drafts 的落盘、删除链路可在 node 环境下做行为断言。
// saveSession 故意保留「传入 files 就按 id 覆写原件」的旧语义，用来反证 store 不再回写原始 File。
const mocks = vi.hoisted(() => {
  const storedFiles = new Map();
  const sessions = new Map();
  const saveSessionCalls = [];
  const deleteFilesCalls = [];
  return {
    storedFiles,
    sessions,
    saveSessionCalls,
    deleteFilesCalls,
    runAgentTurn: vi.fn(),
    saveSession: vi.fn(async (session, passedFiles) => {
      saveSessionCalls.push({ session, passedFiles });
      if (Array.isArray(passedFiles)) {
        for (const file of passedFiles) {
          storedFiles.set(file.id, file.blob);
        }
      }
      sessions.set(session.id, session);
    }),
    saveFiles: vi.fn(async (files) => {
      for (const file of files) {
        storedFiles.set(file.id, file.blob);
      }
    }),
    deleteFiles: vi.fn(async (ids) => {
      deleteFilesCalls.push([...ids]);
      for (const id of ids) {
        storedFiles.delete(id);
      }
    }),
    loadFile: vi.fn(async (id) => storedFiles.get(id)),
    loadSessionSummaries: vi.fn(async () => []),
    loadSession: vi.fn(async (id) => sessions.get(id)),
    deleteSession: vi.fn(async (id) => {
      sessions.delete(id);
    }),
    renameSession: vi.fn(async () => {}),
    reportStorageError: () => () => {},
  };
});

vi.mock('../../src/islands/ai-chat/app/services/chat/db.js', () => ({
  saveSession: mocks.saveSession,
  saveFiles: mocks.saveFiles,
  deleteFiles: mocks.deleteFiles,
  loadFile: mocks.loadFile,
  loadSessionSummaries: mocks.loadSessionSummaries,
  loadSession: mocks.loadSession,
  deleteSession: mocks.deleteSession,
  renameSession: mocks.renameSession,
  // plans/054 · Lane C：initChat 会先调一次旧库认领（mock 里给恒 0）
  migrateLegacyChatDb: async () => 0,
  closeDB: async () => {},
  bindOwner: () => {},
  unbindOwner: () => {},
  reportStorageError: mocks.reportStorageError,
}));

vi.mock('@/utils/ai/agent-engine.js', () => ({ runAgentTurn: mocks.runAgentTurn }));
vi.mock('@/utils/ai/context-builder.js', () => ({ buildSystemPrompt: () => 'test-system' }));
vi.mock('@/utils/ai/tools/registry.js', () => ({
  createToolRegistry: () => [],
  toolDefs: () => [],
}));
vi.mock('@/utils/ai/transport.js', () => ({ loadRuntimeModels: async () => [] }));
vi.mock('../../src/islands/ai-chat/app/services/api/client.js', () => ({
  ApiError: class ApiError extends Error {
    constructor(message = '') {
      super(message);
      this.name = 'ApiError';
    }
  },
}));

const imageFile = (id, extra = {}) => ({
  id,
  serverId: id,
  name: `${id}.png`,
  size: 10,
  isImage: true,
  mimeType: 'image/png',
  ...extra,
});

const userMessage = (id, content, files = []) => ({
  id,
  role: 'user',
  content,
  files,
  createdAt: 1,
});

const assistantMessage = (id, content) => ({
  id,
  role: 'assistant',
  createdAt: 2,
  model: null,
  prefix: false,
  status: 'done',
  blocks: [{ type: 'text', text: content }],
});

const dataUrlDeps = () => {
  const loaded = [];
  return {
    loaded,
    deps: {
      images: true,
      loadFile: async (id) => {
        loaded.push(id);
        return new Blob([id], { type: 'image/png' });
      },
      blobToDataUrl: async (blob) => `data:${blob.type};base64,${await blob.text()}`,
    },
  };
};

describe('图片附件能力门控', () => {
  it('Capability 决定是否把图片放进请求内容', () => {
    const src = read('src/islands/ai-chat/app/services/chat/agent-bridge.ts');
    expect(src).toMatch(/multimodal/);
    expect(src).toMatch(/image_url/);
    expect(src).toMatch(/data:/);
  });

  it('不再调用 Files API', () => {
    const src = read('src/islands/ai-chat/app/services/attachments.ts');
    expect(src).not.toMatch(/uploadFile\(|anthropic\/v1\/files/);
  });

  it('ChatInput 上传入口受 capability 门控', () => {
    const src = read('src/islands/ai-chat/app/components/chatInput/ChatInput.tsx');
    expect(src).toMatch(/canAttachImages/);
  });

  it('store 按 multimodal capability 决定是否带图，且无 Files API 残留', () => {
    const src = read('src/islands/ai-chat/app/services/chat/store.ts');
    expect(src).toMatch(/getChatModelCapability\(\)\s*===\s*'multimodal'/);
    expect(src).not.toMatch(/uploadFile|anthropic\/v1\/files|checkImageFileIds|prepareFiles/);
    expect(src).not.toMatch(/pendingFiles/);
  });

  it('client 与 transport 已清理 Files API 入口', () => {
    const client = read('src/islands/ai-chat/app/services/api/client.ts');
    expect(client).not.toMatch(/uploadFile|deleteFile|FILES_BETA/);
    const transport = read('src/utils/ai/transport.ts');
    expect(transport).not.toMatch(/anthropic\/v1\/files/);
  });
});

describe('附件校验只接受图片', () => {
  it('ACCEPTED_EXTS 仅限 png/jpg/jpeg/webp/gif', () => {
    expect(ACCEPTED_EXTS).toEqual(['png', 'jpg', 'jpeg', 'webp', 'gif']);
    expect(ACCEPT).toBe('.png,.jpg,.jpeg,.webp,.gif');
  });

  it('validateFiles 拒绝非图片与超大图片', () => {
    expect(validateFiles([{ name: 'notes.txt', size: 10 }], 0)).toEqual({
      key: 'uploadUnsupportedFormat',
    });
    expect(validateFiles([{ name: 'photo.png', size: MAX_SIZE_MB * 1024 * 1024 + 1 }], 0)).toEqual({
      key: 'uploadMaxMBSize',
      params: { size: MAX_SIZE_MB },
    });
    expect(validateFiles([{ name: 'photo.png', size: 10 }], 0)).toBeNull();
  });
});

describe('buildUserContentParts / 图片标记', () => {
  it('文本 + 图片组装为 OpenAI content 数组', () => {
    expect(buildUserContentParts('看图', ['data:image/png;base64,AAA'])).toEqual([
      { type: 'text', text: '看图' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAA' } },
    ]);
  });

  it('无文字时省略 text 块，无图时退回纯字符串', () => {
    expect(buildUserContentParts('', ['data:image/png;base64,AAA'])).toEqual([
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAA' } },
    ]);
    expect(buildUserContentParts('纯文本', [])).toBe('纯文本');
  });

  it('历史折叠标记', () => {
    expect(formatImageMarker(1)).toBe('[图片]');
    expect(formatImageMarker(3)).toBe('[图片×3]');
    expect(appendImageMarker('问题', 1)).toBe('问题\n[图片]');
    expect(appendImageMarker('', 2)).toBe('[图片×2]');
  });
});

describe('buildUserAgentMessage', () => {
  it('未启用 images 时始终是纯文本，不带图片数据', async () => {
    expect(buildUserAgentMessage({ content: '你好' })).toEqual({ role: 'user', content: '你好' });
    const { deps, loaded } = dataUrlDeps();
    const message = buildUserAgentMessage(
      { content: '你好', files: [imageFile('f1')] },
      { ...deps, images: false },
    );
    expect(message).toEqual({ role: 'user', content: '你好' });
    expect(loaded).toEqual([]);
  });

  it('multimodal 时把本地图片转成 image_url dataURL 内容块', async () => {
    const { deps } = dataUrlDeps();
    const message = await buildUserAgentMessage(
      { content: '这是什么', files: [imageFile('f1')] },
      deps,
    );
    expect(message).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: '这是什么' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,f1' } },
      ],
    });
  });

  it('没有原件的图片被跳过，不影响纯文本提问', async () => {
    const message = await buildUserAgentMessage(
      { content: '无原件', files: [imageFile('missing')] },
      { images: true, loadFile: async () => undefined, blobToDataUrl: async () => 'data:x' },
    );
    expect(message).toEqual({ role: 'user', content: '无原件' });
  });

  it('只有图片没有文字时 content 只含图片块', async () => {
    const { deps } = dataUrlDeps();
    const message = await buildUserAgentMessage({ content: '', files: [imageFile('f1')] }, deps);
    expect(message).toEqual({
      role: 'user',
      content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,f1' } }],
    });
  });
});

describe('buildAgentHistory', () => {
  it('未启用 images 时保持同步纯文本历史（旧调用方兼容）', () => {
    const history = [
      userMessage('u1', '第一问', [imageFile('f1')]),
      assistantMessage('a1', '答一'),
    ];
    const result = buildAgentHistory(history);
    expect(Array.isArray(result)).toBe(true);
    expect(result).toEqual([
      { role: 'user', content: '第一问' },
      { role: 'assistant', content: '答一' },
    ]);
  });

  it('仅最后 MAX_IMAGE_HISTORY 条用户消息带图，更早的折叠成 [图片]', async () => {
    expect(MAX_IMAGE_HISTORY).toBe(2);
    const history = [
      userMessage('u1', '第一问', [imageFile('f1')]),
      assistantMessage('a1', '答一'),
      userMessage('u2', '第二问', [imageFile('f2')]),
      assistantMessage('a2', '答二'),
      userMessage('u3', '第三问', [imageFile('f3'), imageFile('f4')]),
      assistantMessage('a3', '答三'),
    ];
    const { deps, loaded } = dataUrlDeps();
    const messages = await buildAgentHistory(history, undefined, deps);
    expect(loaded.sort()).toEqual(['f2', 'f3', 'f4']);
    expect(messages).toEqual([
      { role: 'user', content: '第一问\n[图片]' },
      { role: 'assistant', content: '答一' },
      {
        role: 'user',
        content: [
          { type: 'text', text: '第二问' },
          { type: 'image_url', image_url: { url: 'data:image/png;base64,f2' } },
        ],
      },
      { role: 'assistant', content: '答二' },
      {
        role: 'user',
        content: [
          { type: 'text', text: '第三问' },
          { type: 'image_url', image_url: { url: 'data:image/png;base64,f3' } },
          { type: 'image_url', image_url: { url: 'data:image/png;base64,f4' } },
        ],
      },
      { role: 'assistant', content: '答三' },
    ]);
    // 更早的轮次绝不回传 dataURL
    expect(JSON.stringify(messages[0])).not.toMatch(/data:/);
  });

  it('失败的回复轮次仍然跳过，不因为带图进入历史', async () => {
    const history = [
      userMessage('u1', '第一问', [imageFile('f1')]),
      { ...assistantMessage('a1', ''), status: 'error' },
      userMessage('u2', '第二问', [imageFile('f2')]),
      assistantMessage('a2', '答二'),
    ];
    const { deps } = dataUrlDeps();
    const messages = await buildAgentHistory(history, undefined, deps);
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(messages[0].content).toEqual([
      { type: 'text', text: '第二问' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,f2' } },
    ]);
  });
});

describe('请求级图片预算（单条消息数量 + dataURL 字节）', () => {
  it('默认上限：单条消息最多 4 张、dataURL 总量 8MB', () => {
    expect(MAX_IMAGES_PER_MESSAGE).toBe(4);
    expect(MAX_IMAGE_DATAURL_BYTES).toBe(8 * 1024 * 1024);
  });

  it('selectImageUrlsWithinBudget：超数量上限的图片计入 omitted', () => {
    const urls = ['data:1', 'data:2', 'data:3', 'data:4', 'data:5', 'data:6'];
    expect(selectImageUrlsWithinBudget(urls, 4, 1024)).toEqual({
      urls: ['data:1', 'data:2', 'data:3', 'data:4'],
      omitted: 2,
    });
  });

  it('selectImageUrlsWithinBudget：超出总字节预算的图片跳过并计入 omitted', () => {
    const urls = ['data:1', 'data:2', 'data:3']; // 每张 6 字符
    expect(selectImageUrlsWithinBudget(urls, 10, 12)).toEqual({
      urls: ['data:1', 'data:2'],
      omitted: 1,
    });
    // 单张就超预算时全部折叠
    expect(selectImageUrlsWithinBudget(urls, 10, 5)).toEqual({ urls: [], omitted: 3 });
  });

  it('buildUserAgentMessage：超过数量上限的图片折叠为 [图片×N] 且不读取多余原件', async () => {
    const loaded = [];
    const files = Array.from({ length: MAX_IMAGES_PER_MESSAGE + 2 }, (_, i) =>
      imageFile(`f${i + 1}`),
    );
    const message = await buildUserAgentMessage(
      { content: '多图', files },
      {
        images: true,
        loadFile: async (id) => {
          loaded.push(id);
          return new Blob([id], { type: 'image/png' });
        },
        blobToDataUrl: async (blob) => `data:image/png;base64,${await blob.text()}`,
      },
    );
    expect(loaded).toEqual(['f1', 'f2', 'f3', 'f4']);
    expect(message.content).toEqual([
      { type: 'text', text: '多图\n[图片×2]' },
      ...['f1', 'f2', 'f3', 'f4'].map((id) => ({
        type: 'image_url',
        image_url: { url: `data:image/png;base64,${id}` },
      })),
    ]);
  });

  it('buildUserAgentMessage：超出 dataURL 字节预算的图片折叠为 [图片] 标记', async () => {
    const message = await buildUserAgentMessage(
      { content: '预算', files: [imageFile('f1'), imageFile('f2')] },
      {
        images: true,
        maxImageBytes: 10,
        loadFile: async (id) => new Blob([id], { type: 'image/png' }),
        blobToDataUrl: async (blob) => `data:${await blob.text()}`,
      },
    );
    expect(message.content).toEqual([
      { type: 'text', text: '预算\n[图片]' },
      { type: 'image_url', image_url: { url: 'data:f1' } },
    ]);
  });

  it('buildAgentHistory：历史回放同样受单条消息图片预算约束', async () => {
    const files = Array.from({ length: MAX_IMAGES_PER_MESSAGE + 1 }, (_, i) =>
      imageFile(`h${i + 1}`),
    );
    const history = [userMessage('u1', '历史', files), assistantMessage('a1', '答一')];
    const { deps } = dataUrlDeps();
    const messages = await buildAgentHistory(history, undefined, deps);
    expect(messages[0].content).toEqual([
      { type: 'text', text: '历史\n[图片]' },
      ...['h1', 'h2', 'h3', 'h4'].map((id) => ({
        type: 'image_url',
        image_url: { url: `data:image/png;base64,${id}` },
      })),
    ]);
  });
});

describe('发送后 files store 保留缩放后的原件（不被原始 File 覆盖）', () => {
  let store;
  let drafts;
  let uploads;
  let originalFileReader;
  let originalRaf;
  let originalCaf;

  beforeAll(async () => {
    store = await import('../../src/islands/ai-chat/app/services/chat/store.ts');
    drafts = await import('../../src/islands/ai-chat/app/services/chat/drafts.ts');
    uploads = await import('../../src/islands/ai-chat/app/services/attachments.ts');
    await store.initChat();
  });

  beforeEach(() => {
    mocks.storedFiles.clear();
    mocks.sessions.clear();
    mocks.saveSessionCalls.length = 0;
    mocks.deleteFilesCalls.length = 0;
    mocks.runAgentTurn.mockReset();
    mocks.runAgentTurn.mockResolvedValue({});
    drafts.useDrafts.setState({ drafts: new Map() });
    uploads.useUploads.setState({ tasks: {} });
    // Node 环境没有 FileReader / rAF：最小实现用于校验 store 的默认链路
    originalFileReader = globalThis.FileReader;
    originalRaf = globalThis.requestAnimationFrame;
    originalCaf = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = () => 1;
    globalThis.cancelAnimationFrame = () => {};
    globalThis.FileReader = class {
      readAsDataURL(blob) {
        blob.arrayBuffer().then(
          (buffer) => {
            this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(buffer).toString('base64')}`;
            this.onload?.();
          },
          (error) => {
            this.error = error;
            this.onerror?.();
          },
        );
      }
    };
  });

  afterEach(() => {
    globalThis.FileReader = originalFileReader;
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCaf;
  });

  it('sendMessage 不回写草稿原始 File，模型请求读取的是缩放后的 Blob', async () => {
    const attachmentId = 'att-resized';
    const originalFile = new File(['ORIGINAL-RAW-BYTES'], 'photo.png', { type: 'image/png' });
    const resizedBlob = new Blob(['RESIZED-BYTES'], { type: 'image/png' });
    // 选图时 uploadAttachment 已把缩放结果写入 files store（按本地 id）
    mocks.storedFiles.set(attachmentId, resizedBlob);
    drafts.useDrafts.setState({
      drafts: new Map([
        [
          null,
          { text: '看图', attachments: [{ id: attachmentId, file: originalFile, isImage: true }] },
        ],
      ]),
    });
    uploads.useUploads.setState({
      tasks: { [attachmentId]: { status: 'done', serverId: attachmentId } },
    });
    store.setChatModel('test-multimodal', 'multimodal');

    expect(store.sendMessage(null)).toBe(true);
    // 落盘触发后 files store 仍是缩放后的 Blob（旧实现会把原始 File 写回）
    expect(mocks.storedFiles.get(attachmentId)).toBe(resizedBlob);

    await vi.waitFor(() => expect(mocks.runAgentTurn).toHaveBeenCalledTimes(1));
    const request = mocks.runAgentTurn.mock.calls[0][0];
    expect(request.userMessage).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: '看图' },
        {
          type: 'image_url',
          image_url: { url: expect.stringMatching(/^data:image\/png;base64,/) },
        },
      ],
    });
    const base64 = request.userMessage.content[1].image_url.url.split(',')[1];
    expect(Buffer.from(base64, 'base64').toString()).toBe('RESIZED-BYTES');

    // 等流收尾二次落盘完成：files store 仍保留缩放结果，saveSession 从未回写文件
    await vi.waitFor(() => expect(mocks.saveSessionCalls.length).toBeGreaterThanOrEqual(2));
    expect(mocks.storedFiles.get(attachmentId)).toBe(resizedBlob);
    expect(mocks.saveSessionCalls.every((call) => call.passedFiles === undefined)).toBe(true);
    // 草稿清空但原件归会话接管，不被删除
    expect(drafts.getDraft(null).attachments).toEqual([]);
    expect(mocks.deleteFilesCalls).toEqual([]);
    await vi.waitFor(() =>
      expect(Object.keys(store.useChatStore.getState().streaming)).toEqual([]),
    );
  });
});

describe('草稿附件移除 / 清空时回收 IndexedDB 中的本地原件', () => {
  let drafts;
  let uploads;

  beforeAll(async () => {
    drafts = await import('../../src/islands/ai-chat/app/services/chat/drafts.ts');
    uploads = await import('../../src/islands/ai-chat/app/services/attachments.ts');
  });

  const draftAttachment = (id) => ({
    id,
    file: new File([`raw-${id}`], `${id}.png`, { type: 'image/png' }),
    isImage: true,
  });

  beforeEach(() => {
    mocks.storedFiles.clear();
    mocks.deleteFilesCalls.length = 0;
    drafts.useDrafts.setState({ drafts: new Map() });
    uploads.useUploads.setState({ tasks: {} });
  });

  it('removeDraftAttachment 只删除被移除附件对应的 files store 原件', () => {
    mocks.storedFiles.set('d1', new Blob(['one']));
    mocks.storedFiles.set('d2', new Blob(['two']));
    drafts.useDrafts.setState({
      drafts: new Map([
        [null, { text: '', attachments: [draftAttachment('d1'), draftAttachment('d2')] }],
      ]),
    });
    uploads.useUploads.setState({
      tasks: { d1: { status: 'done', serverId: 'd1' }, d2: { status: 'done', serverId: 'd2' } },
    });

    drafts.removeDraftAttachment(null, 'd1');
    expect(mocks.deleteFilesCalls).toEqual([['d1']]);
    expect(mocks.storedFiles.has('d1')).toBe(false);
    expect(mocks.storedFiles.has('d2')).toBe(true);
    expect(drafts.getDraft(null).attachments.map((item) => item.id)).toEqual(['d2']);
    expect(uploads.useUploads.getState().tasks.d1).toBeUndefined();
  });

  it('clearDraft 清空草稿并回收全部未发送的原件', () => {
    mocks.storedFiles.set('c1', new Blob(['1']));
    mocks.storedFiles.set('c2', new Blob(['2']));
    drafts.useDrafts.setState({
      drafts: new Map([
        ['s1', { text: 'hi', attachments: [draftAttachment('c1'), draftAttachment('c2')] }],
      ]),
    });

    drafts.clearDraft('s1');
    expect(mocks.deleteFilesCalls).toEqual([['c1', 'c2']]);
    expect(mocks.storedFiles.size).toBe(0);
    expect(drafts.getDraft('s1')).toEqual(drafts.EMPTY_DRAFT);
  });

  it('clearAllDrafts 回收跨会话所有草稿的原件', () => {
    mocks.storedFiles.set('a1', new Blob(['1']));
    mocks.storedFiles.set('b1', new Blob(['2']));
    drafts.useDrafts.setState({
      drafts: new Map([
        [null, { text: '', attachments: [draftAttachment('a1')] }],
        ['s2', { text: 'x', attachments: [draftAttachment('b1')] }],
      ]),
    });

    drafts.clearAllDrafts();
    expect(mocks.deleteFilesCalls).toEqual([['a1', 'b1']]);
    expect(mocks.storedFiles.size).toBe(0);
    expect(drafts.useDrafts.getState().drafts.size).toBe(0);
  });

  it('clearSentDraft 只清草稿，不删除已由会话接管的原件', () => {
    mocks.storedFiles.set('sent1', new Blob(['s']));
    drafts.useDrafts.setState({
      drafts: new Map([[null, { text: '', attachments: [draftAttachment('sent1')] }]]),
    });

    drafts.clearSentDraft(null);
    expect(mocks.deleteFilesCalls).toEqual([]);
    expect(mocks.storedFiles.has('sent1')).toBe(true);
    expect(drafts.getDraft(null)).toEqual(drafts.EMPTY_DRAFT);
  });

  it('db 提供 deleteFiles 从 files store 删除，saveSession 不再写 files store', () => {
    const src = read('src/islands/ai-chat/app/services/chat/db.ts');
    expect(src).toMatch(/export const deleteFiles/);
    expect(src).toMatch(/tx\.store\.delete\(id\)/);
    const saveSessionSrc = src.slice(
      src.indexOf('export const saveSession'),
      src.indexOf('export const renameSession'),
    );
    expect(saveSessionSrc).not.toMatch(/'files'/);
  });
});
