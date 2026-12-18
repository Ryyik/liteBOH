import type { ProductCardData, ProductCompareCardData } from '@/utils/ai/cards.js';

const getInitial = (item: ProductCardData) =>
  (item.category || item.title || '商').trim().slice(0, 1).toUpperCase();

const getValue = (values: string[], index: number) => {
  const value = values[index];
  return value && value.trim() ? value : '—';
};

/** 对比卡表头的商品缩略图 + 标题（标题链接固定走卡片自带 url） */
const CompareHead = ({ item }: { item: ProductCardData }) => (
  <div className="boh-compare-head">
    <div className="boh-compare-thumb">
      {item.image ? (
        <img src={item.image} alt={item.title} loading="lazy" />
      ) : (
        <div className="boh-card-placeholder" aria-hidden="true">
          {getInitial(item)}
        </div>
      )}
    </div>
    <a className="boh-compare-link" href={`#${item.url}`}>
      {item.title || '未命名商品'}
    </a>
  </div>
);

/**
 * 商品对比卡：桌面表格（首列维度名冻结、商品列等分），<768px 换成横向滚动的商品列；
 * 每一维取值没有时显示 `—`。
 */
export const ProductCompareCard = ({ card }: { card: ProductCompareCardData }) => (
  <article className="boh-card boh-card-compare">
    <p className="boh-compare-title">{card.title || '商品对比'}</p>
    <div className="boh-compare-desktop">
      <table className="boh-compare-table">
        <thead>
          <tr>
            <th scope="col">对比项</th>
            {card.items.map((item, index) => (
              <th key={`${item.id}-${index}`} scope="col">
                <CompareHead item={item} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {card.dimensions.map((dimension) => (
            <tr key={dimension.key}>
              <th scope="row">{dimension.label}</th>
              {card.items.map((item, index) => (
                <td key={`${dimension.key}-${item.id}-${index}`}>
                  {getValue(dimension.values, index)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    <div className="boh-compare-mobile">
      {card.items.map((item, index) => (
        <div key={`${item.id}-${index}`} className="boh-compare-column">
          <CompareHead item={item} />
          {card.dimensions.map((dimension) => (
            <div key={dimension.key} className="boh-compare-row">
              <span className="boh-compare-label">{dimension.label}</span>
              <span className="boh-compare-value">{getValue(dimension.values, index)}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  </article>
);
