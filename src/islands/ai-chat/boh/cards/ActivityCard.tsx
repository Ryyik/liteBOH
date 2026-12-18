import type { ActivityCardData } from '@/utils/ai/cards.js';

/** 活动卡：封面 / 标题 / 日期 / 描述，整卡跳活动列表（固定 `/newsroom?tab=activities`） */
export const ActivityCard = ({ card }: { card: ActivityCardData }) => {
  const initial = (card.title || '活').trim().slice(0, 1).toUpperCase();
  return (
    <a className="boh-card boh-card-activity" href={`#${card.url}`}>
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
          <span className="boh-card-badge boh-card-badge-strong">活动</span>
          {card.date ? <span className="boh-card-badge">{card.date}</span> : null}
        </div>
        <p className="boh-card-title">{card.title || '未命名活动'}</p>
        {card.description ? <p className="boh-card-desc">{card.description}</p> : null}
      </div>
    </a>
  );
};
