import type { NewsCardData } from '@/utils/ai/cards.js';

/** 新闻卡：封面 / 标题 / 摘要 / 日期 / 作者 / 分类，整卡跳 `/news/:id`（无 id 退回资讯列表） */
export const NewsCard = ({ card }: { card: NewsCardData }) => {
  const initial = (card.category || card.title || '新').trim().slice(0, 1).toUpperCase();
  return (
    <a className="boh-card boh-card-news" href={`#${card.url}`}>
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
        </div>
        <p className="boh-card-title">{card.title || '未命名资讯'}</p>
        {card.excerpt ? <p className="boh-card-desc">{card.excerpt}</p> : null}
        <div className="boh-card-meta">
          {card.author ? <span>{card.author}</span> : null}
          {card.date ? <span>{card.date}</span> : null}
        </div>
      </div>
    </a>
  );
};
