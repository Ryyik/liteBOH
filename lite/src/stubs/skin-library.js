import baichengStyle from '@/assets/images/Skin/transparent/baicheng_style.webp?url';
import chengziStyle from '@/assets/images/Skin/transparent/chengzi_style.webp?url';
import hamburgerStyle from '@/assets/images/Skin/transparent/hamburger_style.webp?url';
import ryyikStyle from '@/assets/images/Skin/transparent/ryyik_style.webp?url';
import thoikStyle from '@/assets/images/Skin/transparent/thoik_style.webp?url';
import xiaoniuStyle from '@/assets/images/Skin/transparent/xiaoniu_style.webp?url';

export const SKIN_LIBRARY = [
  { key: 'baicheng_style', name: '白城', group: 'classic', src: baichengStyle },
  { key: 'chengzi_style', name: '橙子', group: 'classic', src: chengziStyle },
  { key: 'hamburger_style', name: '汉堡', group: 'classic', src: hamburgerStyle },
  { key: 'ryyik_style', name: 'ryyik', group: 'classic', src: ryyikStyle },
  { key: 'thoik_style', name: 'thoik', group: 'classic', src: thoikStyle },
  { key: 'xiaoniu_style', name: '小牛', group: 'classic', src: xiaoniuStyle },
];

export function resolveSkinAsset(key, fallback = '') {
  return SKIN_LIBRARY.find((item) => item.key === key)?.src || fallback;
}
