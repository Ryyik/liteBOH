import type { SiteCard } from '@/utils/ai/cards.js';
import { ActivityCard } from './ActivityCard.js';
import { ForumPostCard } from './ForumPostCard.js';
import { NewsCard } from './NewsCard.js';
import { ProductCard } from './ProductCard.js';
import { ProductCompareCard } from './ProductCompareCard.js';
import { UploadLimitCard } from './UploadLimitCard.js';
import './cards.css';

const CardSwitch = ({ card }: { card: SiteCard }) => {
  switch (card.kind) {
    case 'product':
      return <ProductCard card={card} />;
    case 'product_compare':
      return <ProductCompareCard card={card} />;
    case 'news':
      return <NewsCard card={card} />;
    case 'activity':
      return <ActivityCard card={card} />;
    case 'forum_post':
      return <ForumPostCard card={card} />;
    case 'upload_limit':
      return <UploadLimitCard card={card} />;
    default:
      return null;
  }
};

const cardKey = (card: SiteCard, index: number) =>
  card.kind === 'product_compare'
    ? `${index}-${card.kind}-${card.title}`
    : `${index}-${card.kind}-${card.id}`;

/** site_cards 块：按 kind 分发到对应站内卡片；payload 原样来自 SiteCard 构建器，UI 不补字段 */
export const CardsBlock = ({ cards }: { cards: SiteCard[] }) =>
  cards.length > 0 ? (
    <div className="boh-cards">
      {cards.map((card, index) => (
        <CardSwitch key={cardKey(card, index)} card={card} />
      ))}
    </div>
  ) : null;
