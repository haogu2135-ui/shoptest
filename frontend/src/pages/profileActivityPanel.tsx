import React, { useState } from 'react';
import PageEmpty from '../components/PageEmpty';
import PageError from '../components/PageError';
import ShopButton from '../components/ShopButton';
import { ShopTextArea } from '../components/ShopInput';
import ShopPopconfirm from '../components/ShopPopconfirm';
import ShopRate from '../components/ShopRate';
import ShopTag from '../components/ShopTag';
import SkeletonLoader from '../components/SkeletonLoader';
import type { CustomerQuestionItem, CustomerReviewItem } from '../types';
import { formatSafeDateTime } from '../utils/dateFormat';
import { productImageFallback, resolveProductImage } from '../utils/productMedia';
import { formatSelectedSpecs } from '../utils/selectedSpecs';

type ProfileActivityTranslate = (key: string, params?: Record<string, string | number>) => string;

const resolveActivityProductName = (
  item: { productId: number; productName?: string },
  t: ProfileActivityTranslate,
) => (item.productName || '').trim() || t('pages.profile.productFallback', { id: item.productId });

export type ProfileMyReviewsPanelProps = {
  myReviews: CustomerReviewItem[];
  myReviewsLoading: boolean;
  myReviewsLoadFailed: boolean;
  myReviewsPage: number;
  myReviewsTotalPages: number;
  myReviewsTotal: number;
  dateLocale: string;
  language: string;
  fetchMyReviews: (page?: number) => void | Promise<void>;
  openProductDetail: (productId: number) => void;
  navigate: (path: string) => void;
  t: ProfileActivityTranslate;
};

const reviewStatusColor = (status?: string) => {
  const normalized = String(status || 'APPROVED').trim().toUpperCase();
  if (normalized === 'PENDING') return 'orange';
  if (normalized === 'HIDDEN') return 'default';
  return 'green';
};

export const ProfileMyReviewsPanel: React.FC<ProfileMyReviewsPanelProps> = ({
  myReviews,
  myReviewsLoading,
  myReviewsLoadFailed,
  myReviewsPage,
  myReviewsTotalPages,
  myReviewsTotal,
  dateLocale,
  language,
  fetchMyReviews,
  openProductDetail,
  navigate,
  t,
}) => {
  const safeTotalPages = Math.max(1, myReviewsTotalPages || 1);
  return (
    <div className="profile-section-card profile-activity-section" data-profile-my-reviews="true">
      <div className="profile-activity-section__head">
        <div>
          <h2 className="profile-activity-section__title">{t('pages.profile.myReviewsTitle')}</h2>
          <p className="profile-activity-section__subtitle">
            {t('pages.profile.myReviewsSubtitle', { count: Math.max(myReviewsTotal, myReviews.length) })}
          </p>
        </div>
        <ShopButton size="small" onClick={() => void fetchMyReviews(myReviewsPage)} loading={myReviewsLoading}>
          {t('common.refresh')}
        </ShopButton>
      </div>

      {myReviewsLoading && myReviews.length === 0 ? (
        <SkeletonLoader rows={3} type="card" />
      ) : myReviewsLoadFailed && myReviews.length === 0 ? (
        <PageError
          title={t('pages.profile.myReviewsFetchFailed')}
          description={t('common.loadFailedRetry')}
          actions={[
            {
              key: 'retry',
              label: t('common.retry'),
              onClick: () => void fetchMyReviews(myReviewsPage),
              type: 'primary',
            },
          ]}
        />
      ) : myReviews.length === 0 ? (
        <PageEmpty
          description={(
            <div className="profile-empty-orders__copy">
              <div>{t('pages.profile.myReviewsEmpty')}</div>
              <div className="profile-empty-orders__hint">{t('pages.profile.myReviewsEmptyHint')}</div>
            </div>
          )}
          actions={[
            {
              key: 'shop',
              label: t('pages.profile.goShopping'),
              onClick: () => navigate('/products'),
            },
          ]}
        />
      ) : (
        <>
          <ul className="profile-activity-list" role="list">
            {myReviews.map((review) => {
              const productName = resolveActivityProductName(review, t);
              const imageUrl = review.productImageUrl ? resolveProductImage(review.productImageUrl) : productImageFallback;
              const specsText = review.selectedSpecs ? formatSelectedSpecs(review.selectedSpecs, t, language) : '';
              const normalizedStatus = String(review.status || 'APPROVED').trim().toUpperCase();
              const statusKey = normalizedStatus === 'PENDING' || normalizedStatus === 'HIDDEN' || normalizedStatus === 'APPROVED'
                ? `pages.adminReviews.status.${normalizedStatus}`
                : '';
              return (
                <li key={review.id} className="profile-activity-card">
                  <img
                    src={imageUrl}
                    alt={productName}
                    className="profile-activity-card__thumb"
                    width={56}
                    height={56}
                    loading="lazy"
                    onError={(event) => {
                      if (event.currentTarget.src !== productImageFallback) {
                        event.currentTarget.src = productImageFallback;
                      }
                    }}
                  />
                  <div className="profile-activity-card__body">
                    <div className="profile-activity-card__top">
                      <button
                        type="button"
                        className="profile-activity-card__productBtn"
                        onClick={() => openProductDetail(review.productId)}
                      >
                        {productName}
                      </button>
                      <ShopTag color={reviewStatusColor(review.status)}>
                        {statusKey ? t(statusKey) : normalizedStatus}
                      </ShopTag>
                    </div>
                    <div className="profile-activity-card__meta">
                      <ShopRate disabled value={review.rating} ariaLabel={`${review.rating}/5`} />
                      {specsText ? <span className="profile-activity-card__specs">{specsText}</span> : null}
                      <span>{formatSafeDateTime(review.createdAt, dateLocale, '-')}</span>
                      {Number(review.helpfulCount || 0) > 0 ? (
                        <span>{t('pages.review.helpfulCount', { count: Number(review.helpfulCount || 0) })}</span>
                      ) : null}
                    </div>
                    <p className="profile-activity-card__comment">{review.comment}</p>
                    {review.adminReply ? (
                      <div className="profile-activity-card__reply">
                        <strong>{t('pages.adminReviews.reply')}: </strong>
                        <span>{review.adminReply}</span>
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
          {safeTotalPages > 1 ? (
            <div className="profile-activity-pagination">
              <ShopButton
                size="small"
                disabled={myReviewsLoading || myReviewsPage <= 0}
                onClick={() => void fetchMyReviews(Math.max(0, myReviewsPage - 1))}
              >
                {t('common.prev')}
              </ShopButton>
              <span className="profile-page__text profile-page__text--secondary">
                {myReviewsPage + 1} / {safeTotalPages}
              </span>
              <ShopButton
                size="small"
                disabled={myReviewsLoading || myReviewsPage + 1 >= safeTotalPages}
                onClick={() => void fetchMyReviews(myReviewsPage + 1)}
              >
                {t('common.next')}
              </ShopButton>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
};

export type ProfileMyQuestionsPanelProps = {
  myQuestions: CustomerQuestionItem[];
  myQuestionsLoading: boolean;
  myQuestionsLoadFailed: boolean;
  myQuestionsPage: number;
  myQuestionsTotalPages: number;
  myQuestionsTotal: number;
  deletingQuestionId?: number | null;
  updatingQuestionId?: number | null;
  dateLocale: string;
  fetchMyQuestions: (page?: number) => void | Promise<void>;
  onDeleteQuestion?: (questionId: number) => void | Promise<void>;
  onUpdateQuestion?: (questionId: number, question: string) => boolean | Promise<boolean>;
  openProductDetail: (productId: number) => void;
  navigate: (path: string) => void;
  t: ProfileActivityTranslate;
};

export const ProfileMyQuestionsPanel: React.FC<ProfileMyQuestionsPanelProps> = ({
  myQuestions,
  myQuestionsLoading,
  myQuestionsLoadFailed,
  myQuestionsPage,
  myQuestionsTotalPages,
  myQuestionsTotal,
  deletingQuestionId,
  updatingQuestionId,
  dateLocale,
  fetchMyQuestions,
  onDeleteQuestion,
  onUpdateQuestion,
  openProductDetail,
  navigate,
  t,
}) => {
  const [editingQuestionId, setEditingQuestionId] = useState<number | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const safeTotalPages = Math.max(1, myQuestionsTotalPages || 1);
  return (
    <div className="profile-section-card profile-activity-section" data-profile-my-questions="true">
      <div className="profile-activity-section__head">
        <div>
          <h2 className="profile-activity-section__title">{t('pages.profile.myQuestionsTitle')}</h2>
          <p className="profile-activity-section__subtitle">
            {t('pages.profile.myQuestionsSubtitle', { count: Math.max(myQuestionsTotal, myQuestions.length) })}
          </p>
        </div>
        <ShopButton size="small" onClick={() => void fetchMyQuestions(myQuestionsPage)} loading={myQuestionsLoading}>
          {t('common.refresh')}
        </ShopButton>
      </div>

      {myQuestionsLoading && myQuestions.length === 0 ? (
        <SkeletonLoader rows={3} type="card" />
      ) : myQuestionsLoadFailed && myQuestions.length === 0 ? (
        <PageError
          title={t('pages.profile.myQuestionsFetchFailed')}
          description={t('common.loadFailedRetry')}
          actions={[
            {
              key: 'retry',
              label: t('common.retry'),
              onClick: () => void fetchMyQuestions(myQuestionsPage),
              type: 'primary',
            },
          ]}
        />
      ) : myQuestions.length === 0 ? (
        <PageEmpty
          description={(
            <div className="profile-empty-orders__copy">
              <div>{t('pages.profile.myQuestionsEmpty')}</div>
              <div className="profile-empty-orders__hint">{t('pages.profile.myQuestionsEmptyHint')}</div>
            </div>
          )}
          actions={[
            {
              key: 'shop',
              label: t('pages.profile.goShopping'),
              onClick: () => navigate('/products'),
            },
          ]}
        />
      ) : (
        <>
          <ul className="profile-activity-list" role="list">
            {myQuestions.map((item) => {
              const productName = resolveActivityProductName(item, t);
              const imageUrl = item.productImageUrl ? resolveProductImage(item.productImageUrl) : productImageFallback;
              const isAnswered = Boolean(String(item.answer || '').trim());
              return (
                <li key={item.id} className="profile-activity-card">
                  <img
                    src={imageUrl}
                    alt={productName}
                    className="profile-activity-card__thumb"
                    width={56}
                    height={56}
                    loading="lazy"
                    onError={(event) => {
                      if (event.currentTarget.src !== productImageFallback) {
                        event.currentTarget.src = productImageFallback;
                      }
                    }}
                  />
                  <div className="profile-activity-card__body">
                    <div className="profile-activity-card__top">
                      <button
                        type="button"
                        className="profile-activity-card__productBtn"
                        onClick={() => openProductDetail(item.productId)}
                      >
                        {productName}
                      </button>
                      <ShopTag color={isAnswered ? 'green' : 'gold'}>
                        {isAnswered ? t('pages.profile.questionAnswered') : t('pages.profile.questionAwaitingReply')}
                      </ShopTag>
                    </div>
                    <div className="profile-activity-card__meta">
                      <span>{formatSafeDateTime(item.createdAt, dateLocale, '-')}</span>
                      {item.answeredAt ? (
                        <span>{t('pages.profile.questionAnsweredAt', { date: formatSafeDateTime(item.answeredAt, dateLocale, '-') })}</span>
                      ) : null}
                    </div>
                    {editingQuestionId === item.id ? (
                      <div className="profile-activity-card__editBox">
                        <ShopTextArea
                          value={editingDraft}
                          rows={2}
                          maxLength={500}
                          aria-label={t('pages.profile.editQuestionLabel')}
                          onChange={(event) => setEditingDraft(event.target.value)}
                          disabled={updatingQuestionId === item.id}
                        />
                        <div className="profile-activity-card__actions">
                          <ShopButton
                            size="small"
                            type="primary"
                            loading={updatingQuestionId === item.id}
                            disabled={(Boolean(updatingQuestionId) && updatingQuestionId !== item.id) || !editingDraft.trim()}
                            onClick={async () => {
                              const trimmed = editingDraft.trim();
                              if (!trimmed) return;
                              if (trimmed === String(item.question || '').trim()) {
                                setEditingQuestionId(null);
                                setEditingDraft('');
                                return;
                              }
                              if (onUpdateQuestion) {
                                const saved = await onUpdateQuestion(item.id, trimmed);
                                if (saved) {
                                  setEditingQuestionId(null);
                                  setEditingDraft('');
                                }
                              }
                            }}
                          >
                            {t('common.save')}
                          </ShopButton>
                          <ShopButton
                            size="small"
                            disabled={updatingQuestionId === item.id}
                            onClick={() => {
                              setEditingQuestionId(null);
                              setEditingDraft('');
                            }}
                          >
                            {t('common.cancel')}
                          </ShopButton>
                        </div>
                      </div>
                    ) : (
                      <p className="profile-activity-card__comment">{item.question}</p>
                    )}
                    {isAnswered ? (
                      <div className="profile-activity-card__reply">
                        <strong>{t('pages.profile.questionOfficialReply')}: </strong>
                        <span>{item.answer}</span>
                      </div>
                    ) : null}
                    {editingQuestionId !== item.id && ((!isAnswered && onUpdateQuestion) || onDeleteQuestion) ? (
                      <div className="profile-activity-card__actions">
                        {!isAnswered && onUpdateQuestion ? (
                          <ShopButton
                            size="small"
                            disabled={deletingQuestionId === item.id || Boolean(updatingQuestionId)}
                            aria-label={`${t('common.edit')}: ${item.question}`}
                            onClick={() => {
                              setEditingQuestionId(item.id);
                              setEditingDraft(item.question || '');
                            }}
                          >
                            {t('common.edit')}
                          </ShopButton>
                        ) : null}
                        {onDeleteQuestion ? (
                          <ShopPopconfirm
                            rootClassName="shop-mobile-popup-layer"
                            title={t('pages.profile.questionDeleteConfirm')}
                            okText={t('common.confirm')}
                            cancelText={t('common.cancel')}
                            okButtonProps={{ danger: true }}
                            onConfirm={() => onDeleteQuestion(item.id)}
                          >
                            <ShopButton
                              size="small"
                              danger
                              loading={deletingQuestionId === item.id}
                              disabled={Boolean(deletingQuestionId) || updatingQuestionId === item.id}
                              aria-label={`${t('pages.profile.questionWithdraw')}: ${item.question}`}
                            >
                              {t('pages.profile.questionWithdraw')}
                            </ShopButton>
                          </ShopPopconfirm>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
          {safeTotalPages > 1 ? (
            <div className="profile-activity-pagination">
              <ShopButton
                size="small"
                disabled={myQuestionsLoading || myQuestionsPage <= 0}
                onClick={() => void fetchMyQuestions(Math.max(0, myQuestionsPage - 1))}
              >
                {t('common.prev')}
              </ShopButton>
              <span className="profile-page__text profile-page__text--secondary">
                {myQuestionsPage + 1} / {safeTotalPages}
              </span>
              <ShopButton
                size="small"
                disabled={myQuestionsLoading || myQuestionsPage + 1 >= safeTotalPages}
                onClick={() => void fetchMyQuestions(myQuestionsPage + 1)}
              >
                {t('common.next')}
              </ShopButton>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
};
