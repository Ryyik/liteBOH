export const APUS_BRAND = Object.freeze({
  productName: 'BOH Apus',
  wordmark: '方块之家',
  displayName: '方块之家 Apus',
  shortName: 'Apus',
  title: '方块之家 Apus',
  description: '方块之家 Apus —— 只留下英雄、活动与抽奖的轻量版。',
  siteUrl: 'https://blockofhomelite.traesite.cn',
  mainSiteUrl: 'https://www.blockofhome.cn',
  themeColorLight: '#ffffff',
  themeColorDark: '#0d0d0d',
  socialImage: '/assets/images/main1-1280.webp',
});

export function renderApusHtml(html) {
  const values = {
    APUS_TITLE: APUS_BRAND.title,
    APUS_DESCRIPTION: APUS_BRAND.description,
    APUS_PRODUCT_NAME: APUS_BRAND.productName,
    APUS_SHORT_NAME: APUS_BRAND.shortName,
    APUS_SITE_URL: APUS_BRAND.siteUrl,
    APUS_SOCIAL_IMAGE: new URL(APUS_BRAND.socialImage, APUS_BRAND.siteUrl).toString(),
    APUS_THEME_LIGHT: APUS_BRAND.themeColorLight,
    APUS_THEME_DARK: APUS_BRAND.themeColorDark,
  };

  return Object.entries(values).reduce(
    (output, [key, value]) => output.replaceAll(`{{${key}}}`, value),
    html,
  );
}
