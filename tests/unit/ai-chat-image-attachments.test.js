import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  MAX_IMAGE_HISTORY,
  appendImageMarker,
  buildAgentHistory,
  buildUserAgentMessage,
  buildUserContentParts,
  formatImageMarker,
} from '../../src/islands/ai-chat/app/services/chat/agent-bridge.ts';
import {
  ACCEPT,
  ACCEPTED_EXTS,
  MAX_SIZE_MB,
  validateFiles,
} from '../../src/islands/ai-chat/app/services/attachments.ts';

const read = (p) => readFileSync(p, 'utf8');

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
