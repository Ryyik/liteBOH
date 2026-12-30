import type { ForumPostCardData } from '@/utils/ai/cards.js';
import { appendAiChatPostSource } from '@/utils/forum-return-state.js';

const getDateText = (raw: string) => (/^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : raw);

/** 论坛帖卡：封面 / 标题 / 摘要 / 作者 / 日期 / 赞与评论数 / 标签，整卡跳 `/forum/post/:id`
 *  （带 `from=ai-chat`，详情页返回时优先 back 回对话页，无来路兜底也回 `/ai-chat`）。 */
export const ForumPostCard = ({ card }: { card: ForumPostCardData }) => {
  const initial = (card.tag || card.title || '帖').trim().slice(0, 1).toUpperCase();
  const date = card.createdAt ? getDateText(card.createdAt) : '';
  return (
    <a className="boh-card boh-card-forum" href={`#${appendAiChatPostSource(card.url)}`}>
      <div className="boh-card-media">
        {card.coverImage ? (
          <img src={card.coverImage} alt={card.title} loading="lazy" />
        ) : (
          <div className="boh-card-placeholder" aria-hidden="true">
            {initial}
          </div>
        )}
      </div>
      <div className="boh-card-body">
        <div className="boh-card-head">
          {card.tag ? (
            <span className="boh-card-badge boh-card-badge-strong">{card.tag}</span>
          ) : null}
        </div>
        <p className="boh-card-title">{card.title || '未命名帖子'}</p>
        {card.excerpt ? <p className="boh-card-desc">{card.excerpt}</p> : null}
        <div className="boh-card-meta">
          {card.author ? <span>{card.author}</span> : null}
          {date ? <span>{date}</span> : null}
          <span>赞 {card.likeCount}</span>
          <span>评论 {card.commentCount}</span>
        </div>
      </div>
    </a>
  );
};
