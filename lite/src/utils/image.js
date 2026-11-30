const CDN_BASE = String(
  import.meta.env.VITE_CLOUDINARY_DELIVERY_BASE_URL || 'https://cdn.blockofhome.cn',
).replace(/\/+$/, '');

const FALLBACK_IMAGE = '/assets/images/image-unavailable.svg';
const LITE_PUBLIC_IMAGES = new Set([
  'assets/images/favicon.webp',
  'assets/images/icon-192.png',
  'assets/images/icon-512.png',
  'assets/images/main1-768.webp',
  'assets/images/main1-1280.webp',
  'assets/images/main1-1920.webp',
]);

const toCdn = (url) => {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com') return url;
    return `${CDN_BASE}${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
};

const resolveLocalImage = (value) => {
  const path = value.startsWith('@/') ? value.slice(2) : value;
  if (!path.startsWith('assets/images/')) return '';
  return LITE_PUBLIC_IMAGES.has(path) ? `/${path}` : FALLBACK_IMAGE;
};

export function liteImage(rawUrl, transformation = '') {
  const safe = String(rawUrl || '').trim();
  if (!safe) return '';

  if (safe.startsWith('@/assets/images/') || safe.startsWith('assets/images/')) {
    return resolveLocalImage(safe);
  }

  if (safe.startsWith('data:')) return '';

  let url;
  try {
    const base = globalThis.location?.href || 'http://localhost/';
    url = new URL(safe, base).toString();
  } catch {
    return FALLBACK_IMAGE;
  }

  const transform = String(transformation || '')
    .trim()
    .replace(/^\/+|\/+$/g, '');
  if (transform) {
    try {
      const parsed = new URL(url);
      const marker = '/image/upload/';
      const at = parsed.pathname.indexOf(marker);
      if (parsed.hostname === 'res.cloudinary.com' && at >= 0) {
        const after = parsed.pathname.slice(at + marker.length).replace(/^\/+/, '');
        if (after && !after.startsWith(`${transform}/`)) {
          parsed.pathname = `${parsed.pathname.slice(0, at + marker.length)}${transform}/${after}`;
        }
        return toCdn(parsed.toString());
      }
    } catch {
      /* 解析失败就退回原地址 */
    }
  }

  return toCdn(url);
}
