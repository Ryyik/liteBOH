import type { UploadLimitCardData } from '@/utils/ai/cards.js';
import { useTranslate } from '../../app/i18n/index.js';
import { openSiteLogin } from '../site-bridge.js';

/** 图片上传每日限额提示卡（输出在对话流里，不来自模型/工具）。 */
export const UploadLimitCard = ({ card }: { card: UploadLimitCardData }) => {
  const t = useTranslate();
  return (
    <div className="boh-card boh-card-upload-limit" role="note" aria-label={card.title}>
      <div className="boh-upload-limit-icon" aria-hidden="true">
        !
      </div>
      <div className="boh-upload-limit-body">
        <p className="boh-upload-limit-title">{card.title}</p>
        <p className="boh-upload-limit-message">{card.message}</p>
        {card.limit > 0 ? (
          <p className="boh-upload-limit-meta">
            {t('uploadLimitMeta', {
              tier: card.tierLabel,
              used: card.used,
              limit: card.limit,
            })}
          </p>
        ) : null}
        {card.action === 'login' ? (
          <button
            type="button"
            className="boh-upload-limit-meta"
            style={{
              cursor: 'pointer',
              textDecoration: 'underline',
              background: 'none',
              border: 0,
              padding: 0,
            }}
            onClick={() => void openSiteLogin()}
          >
            {t('login')}
          </button>
        ) : null}
      </div>
    </div>
  );
};
