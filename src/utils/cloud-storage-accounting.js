/**
 * Cloud+ 存储记账（单一真源）。
 *
 * 设计约定（2026-09-29 拍板，2026-12-16 口径变更）：公开笔记计入「作品格」展示，
 * 但仍占用 Cloud+ 配额；Cloud+ 自身 = 私密笔记容器 + 全部存储的账目。
 * 配额单位自 2026-12-16 起从「图片张数」改为「图片字节大小」
 * （subscription-benefits 的 cloudStorageLimitBytes）；**共享池**：entries 含论坛
 * 备份条目（source === 'forum'），私密 / 公开 / 论坛共用同一个额度池、单一口径。
 * 账目按 Cloud+ 双分区分段：帖子图片（公开，source === 'forum'）/ 手记（私密，其它来源）。
 * 字段名沿用 private / public 两套（兼容既有调用方与测试），语义对应手记 / 帖子图片。
 *
 * 旧数据没有 `bytes` 字段时，单张图按 `CLOUD_LEGACY_IMAGE_BYTES_FALLBACK` 兜底
 * （与 SQL guard 的兜底同值）。
 *
 * 本模块只做纯计算，不发请求；所有需要「私密/公开/剩余」口径的界面
 * （Cloud+ 存储条、我页作品格、UserSpaceMain 用量回退）都从这里取数，禁止再写第二份 reduce。
 */

import { isForumPostImageEntry } from './cloud-content-split.js';

export const CLOUD_ENTRY_VISIBILITIES = ['private', 'public'];

/** 旧数据 image block 缺少 bytes 时的单张兜底值（与 SQL guard 兜底一致） */
export const CLOUD_LEGACY_IMAGE_BYTES_FALLBACK = 2 * 1024 * 1024;

export function normalizeCloudVisibility(value) {
  const safe = String(value || '')
    .trim()
    .toLowerCase();
  return CLOUD_ENTRY_VISIBILITIES.includes(safe) ? safe : 'private';
}

export function isPublicCloudEntry(entry) {
  return normalizeCloudVisibility(entry?.visibility) === 'public';
}

export function countCloudEntryImages(entry) {
  if (!Array.isArray(entry?.contentBlocks)) return 0;
  return entry.contentBlocks.filter((block) => block?.type === 'image').length;
}

/**
 * 解析单个 image block（或直接给的数值）的字节数。
 * 正有限数 => 向下取整；否则（缺失 / 0 / 负数 / 非法）=> 旧数据兜底值。
 */
export function resolveCloudImageBytes(blockOrValue) {
  const num = Number(blockOrValue?.bytes ?? blockOrValue);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : CLOUD_LEGACY_IMAGE_BYTES_FALLBACK;
}

/** 遍历 contentBlocks 中 image 块，累加字节数（缺字节的块走兜底值）。 */
export function countCloudEntryBytes(entry) {
  if (!Array.isArray(entry?.contentBlocks)) return 0;
  return entry.contentBlocks.reduce(
    (sum, block) => (block?.type === 'image' ? sum + resolveCloudImageBytes(block) : sum),
    0,
  );
}

const SIZE_KB = 1024;
const SIZE_MB = 1024 ** 2;
const SIZE_GB = 1024 ** 3;

function trimTrimmedFixed(value, digits = 2) {
  const rounded = Number(value.toFixed(digits));
  return String(rounded);
}

/**
 * 字节数 -> 用户可读字符串。
 * 0 / 非法 => '0 MB'；>=1GB 最多两位小数去尾零（3 GB / 6 GB / 1.5 GB）；
 * >=1MB 同理（500 MB / 12.34 MB）；>=1KB 取整 KB；其余取整 B。
 */
export function formatCloudStorageSize(bytes = 0) {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) return '0 MB';
  if (num >= SIZE_GB) return `${trimTrimmedFixed(num / SIZE_GB)} GB`;
  if (num >= SIZE_MB) return `${trimTrimmedFixed(num / SIZE_MB)} MB`;
  if (num >= SIZE_KB) return `${Math.round(num / SIZE_KB)} KB`;
  return `${Math.round(num)} B`;
}

function clampCount(value) {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : 0;
}

/**
 * @param {Array} entries 归一化后的 cloud entries（含 visibility / contentBlocks；
 *   含论坛备份条目）
 * @param {number} limit 配额上限（字节；<=0 视为未取到，按 0 记账、百分比全 0）
 * @returns {{limit:number, usedBytes:number, privateBytes:number, publicBytes:number,
 *   remainingBytes:number, usedImages:number, privateImages:number, publicImages:number,
 *   privateEntries:number, publicEntries:number,
 *   privatePercent:number, publicPercent:number, remainingPercent:number, overflow:boolean}}
 */
export function computeCloudStorageAccounting({ entries = [], limit = 0 } = {}) {
  const safeLimit = clampCount(limit);
  const list = Array.isArray(entries) ? entries : [];

  let privateBytes = 0;
  let publicBytes = 0;
  let privateImages = 0;
  let publicImages = 0;
  let privateEntries = 0;
  let publicEntries = 0;

  list.forEach((entry) => {
    const images = countCloudEntryImages(entry);
    const bytes = countCloudEntryBytes(entry);
    if (isForumPostImageEntry(entry)) {
      publicEntries += 1;
      publicImages += images;
      publicBytes += bytes;
    } else {
      privateEntries += 1;
      privateImages += images;
      privateBytes += bytes;
    }
  });

  const usedImages = privateImages + publicImages;
  const usedBytes = privateBytes + publicBytes;
  const remainingBytes = safeLimit > 0 ? Math.max(0, safeLimit - usedBytes) : 0;

  // 百分比按字节「已用内部占比 + 剩余」分摊到 100；余量吃掉取整误差，避免条上出现缝。
  let privatePercent = 0;
  let publicPercent = 0;
  let remainingPercent = 0;
  if (safeLimit > 0) {
    const usedRatio = Math.min(1, usedBytes / safeLimit);
    privatePercent = usedRatio > 0 ? Math.floor((privateBytes / safeLimit) * 100) : 0;
    publicPercent = usedRatio > 0 ? Math.floor((publicBytes / safeLimit) * 100) : 0;
    privatePercent = Math.min(privatePercent, Math.floor(usedRatio * 100));
    publicPercent = Math.min(publicPercent, Math.floor(usedRatio * 100) - privatePercent);
    remainingPercent = Math.max(0, 100 - privatePercent - publicPercent);
  }

  return {
    limit: safeLimit,
    usedBytes,
    privateBytes,
    publicBytes,
    remainingBytes,
    usedImages,
    privateImages,
    publicImages,
    privateEntries,
    publicEntries,
    privatePercent,
    publicPercent,
    remainingPercent,
    overflow: safeLimit > 0 && usedBytes > safeLimit,
  };
}
