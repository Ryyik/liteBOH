/**
 * create_artifact — Bolek Work 形态下创建可预览 / 下载的产物
 *
 * 仅 `ctx.surface === 'work'` 可执行；chat 形态一律拒绝（模型只拿到失败文案）。
 * 产物本身不在此持久化，由引擎 / UI 从 tool_end 的 artifact 事件收口。
 */
import type { WorkArtifact } from '../types.js';
import type { AgentTool } from './registry.js';

export const ARTIFACT_KINDS = ['html', 'markdown', 'docx', 'pptx', 'csv'] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

const DEFAULT_TITLE = '未命名产物';

/** 同毫秒内连续调用也要拿到不同 id（仅靠 Date.now 会在同一轮多产物调用时撞号丢产物）。 */
let artifactSeq = 0;

export const createArtifact = (input: {
  kind: ArtifactKind;
  title: string;
  content: string;
  now?: number;
}): WorkArtifact => ({
  id: `art_${(input.now ?? Date.now()).toString(36)}_${(artifactSeq++).toString(36)}`,
  kind: input.kind,
  title: input.title,
  content: input.content,
});

const fail = (
  content: string,
  summary: string,
): { ok: false; content: string; summary: string } => ({
  ok: false,
  content,
  summary,
});

export const createArtifactTool: AgentTool = {
  def: {
    name: 'create_artifact',
    description:
      '在 Bolek Work 形态下创建可预览/下载的产物（html 页面片段、markdown 文档、docx、pptx、csv 表格）。需要交付文档、页面或表格时调用；chat 形态下不可用。',
    parameters: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: [...ARTIFACT_KINDS],
          description: '产物类型：html / markdown / docx / pptx / csv',
        },
        title: { type: 'string', description: '产物标题（工作台列表与下载文件名）' },
        content: { type: 'string', description: '产物完整正文（html 源码 / markdown 文本等）' },
      },
      required: ['kind', 'title', 'content'],
      additionalProperties: false,
    },
  },
  execute: async (args, ctx) => {
    if (ctx?.surface !== 'work') {
      return fail('当前不是 Work 形态，不能创建产物', '创建产物被拒绝');
    }
    const rawKind = String(args?.kind ?? '').trim();
    if (!(ARTIFACT_KINDS as readonly string[]).includes(rawKind)) {
      return fail('工具失败：不支持的产物类型', '创建产物失败');
    }
    const title = String(args?.title ?? '').trim() || DEFAULT_TITLE;
    const content = String(args?.content ?? '');
    try {
      const artifact = createArtifact({
        kind: rawKind as ArtifactKind,
        title,
        content,
      });
      return {
        artifact,
        summary: `生成产物「${title}」`,
        content: '产物已创建，可在右侧工作台预览/下载',
      };
    } catch (error) {
      const message =
        String((error as { message?: unknown })?.message || error || '未知错误') || '未知错误';
      return fail(`工具失败：${message}`, '创建产物失败');
    }
  },
};
