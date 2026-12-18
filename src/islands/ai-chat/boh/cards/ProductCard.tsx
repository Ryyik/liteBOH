import type { ProductCardData } from '@/utils/ai/cards.js';

const formatPrices = (card: ProductCardData): string[] => {
  const prices: string[] = [];
  if (card.pointsCost !== null && card.pointsCost > 0) {
    prices.push(`${card.pointsCost} 积分`);
  }
  if (card.rmbPrice !== null && card.rmbPrice > 0) {
    prices.push(`¥${(card.rmbPrice / 100).toFixed(2)}`);
  }
  return prices;
};

/** 商品卡：整卡跳商城（固定 `/shop`）；价格 / 库存全部取 canonical 卡片字段，不在 UI 重算 */
export const ProductCard = ({ card }: { card: ProductCardData }) => {
  const prices = formatPrices(card);
  const initial = (card.category || card.title || '商').trim().slice(0, 1).toUpperCase();
  return (
    <a className="boh-card boh-card-product" href={`#${card.url}`}>
      <div className="boh-card-media">
        {card.image ? (
          <img src={card.image} alt={card.title} loading="lazy" />
        ) : (
          <div className="boh-card-placeholder" aria-hidden="true">
            {initial}
          </div>
        )}
      </div>
      <div className="boh-card-body">
        <div className="boh-card-head">
          {card.category ? (
            <span className="boh-card-badge boh-card-badge-strong">{card.category}</span>
          ) : null}
          <span className={card.stock > 0 ? 'boh-card-badge' : 'boh-card-badge boh-card-out'}>
            {card.stock > 0 ? `库存 ${card.stock} 件` : '缺货'}
          </span>
        </div>
        <p className="boh-card-title">{card.title || '未命名商品'}</p>
        {card.description ? <p className="boh-card-desc">{card.description}</p> : null}
        <div className="boh-card-price">
          {prices.length > 0 ? (
            prices.map((price) => <span key={price}>{price}</span>)
          ) : (
            <span className="boh-card-price-muted">价格见商城</span>
          )}
        </div>
      </div>
    </a>
  );
};
