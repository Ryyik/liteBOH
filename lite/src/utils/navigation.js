export function buildMainSiteUrl(path, mainSiteUrl = 'https://www.blockofhome.cn') {
  const raw = String(path || '/').trim();
  const normalized = raw.startsWith('#') ? raw.slice(1) : raw;
  const pathname = normalized.startsWith('/') ? normalized : `/${normalized}`;
  return `${String(mainSiteUrl).replace(/\/+$/, '')}/#${pathname}`;
}
