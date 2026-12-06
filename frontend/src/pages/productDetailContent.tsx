import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, ReactNode, SetStateAction } from 'react';
import { ShopTextArea } from '../components/ShopInput';
import ShopButton from '../components/ShopButton';
import ShopAlert from '../components/ShopAlert';
import { ShopIcon, SI } from '../components/ShopIcon';
import ShopSearchField from '../components/ShopSearchField';
import ShopSelect from '../components/ShopSelect';
import ShopTag from '../components/ShopTag';
import type {
  ProductPublic as Product,
  PublicReview,
  ProductQuestionPublic,
  ProductQuestionSortOption,
  ReviewStatsSummary,
  ReviewableOrder,
} from '../types';
import type { ProductReviewFilterState } from '../components/ProductReview';
import { formatProductSpecLabel } from '../utils/productSpecLabels';
import { classifyPetProductCategory } from '../utils/petFit';
import { handleRovingTablistKeyDown } from '../utils/tablistKeyboard';
import {
  PRODUCT_DETAIL_TAB_KEYS,
  PRODUCT_QUESTION_MAX_LENGTH,
  type PendingProductQuestion,
  type ProductDetailTabKey,
} from './productDetailHelpers';
import { ProductDetailLazyFallback } from './productDetailShell';

const ProductRichDetail = React.lazy(() => import('../components/ProductRichDetail'));
const ProductReview = React.lazy(() => import('../components/ProductReview').then((module) => ({ default: module.ProductReview })));

type FaqItem = {
  question: string;
  answer: string;
};

export type ProductDetailContentProps = {
  detailActiveTab: ProductDetailTabKey;
  detailContentRef: MutableRefObject<HTMLDivElement | null>;
  handleAddReview: (orderId: number, rating: number, comment: string, imageUrls: string[]) => Promise<void>;
  handleAskQuestion: () => void | Promise<void>;
  handleReviewDeleted?: (reviewId: number) => void;
  handleReviewFilterChange?: (filters: ProductReviewFilterState) => void | Promise<void>;
  handleReviewHelpfulUpdated?: (reviewId: number, helpfulCount: number, voted: boolean) => void;
  handleReviewPageChange?: (nextPage: number) => void | Promise<void>;
  handleReviewUpdated?: (review: PublicReview) => void;
  id: string | undefined;
  language: string;
  openProductDetailTab: (tabKey: string) => void;
  pendingQuestions: PendingProductQuestion[];
  product: Product;
  productFaqItems: FaqItem[];
  productShippingText: ReactNode;
  onQuestionQueryChange?: (query: { sort?: ProductQuestionSortOption; search?: string }) => void | Promise<void>;
  onToggleQuestionHelpful?: (questionId: number) => void | Promise<void>;
  questionHelpfulPendingIds?: number[];
  questionInputLabel: string;
  questionSubmitActionLabel: string;
  questionSubmitting: boolean;
  questionText: string;
  questions: ProductQuestionPublic[];
  reviewFilters?: ProductReviewFilterState;
  reviewPage?: number;
  reviewPageSize?: number;
  reviewSummary?: ReviewStatsSummary | null;
  reviewTotal?: number;
  reviewableOrders: ReviewableOrder[];
  reviews: PublicReview[];
  reviewsLoading?: boolean;
  setQuestionText: Dispatch<SetStateAction<string>>;
  t: (key: string, params?: Record<string, string | number>) => string;
};

/**
 * Commercial product-detail content stack:
 * details/specs/service tabs, reviews, and Q&A conversion assist.
 */
export const ProductDetailContent: React.FC<ProductDetailContentProps> = ({
  detailActiveTab,
  detailContentRef,
  handleAddReview,
  handleAskQuestion,
  handleReviewDeleted,
  handleReviewFilterChange,
  handleReviewHelpfulUpdated,
  handleReviewPageChange,
  handleReviewUpdated,
  id,
  language,
  openProductDetailTab,
  pendingQuestions,
  product,
  productFaqItems,
  productShippingText,
  onQuestionQueryChange,
  onToggleQuestionHelpful,
  questionHelpfulPendingIds = [],
  questionInputLabel,
  questionSubmitActionLabel,
  questionSubmitting,
  questionText,
  questions,
  reviewFilters,
  reviewPage,
  reviewPageSize,
  reviewSummary,
  reviewTotal,
  reviewableOrders,
  reviews,
  reviewsLoading,
  setQuestionText,
  t,
}) => {
  const [qaSearchQuery, setQaSearchQuery] = useState('');
  const [qaFilterMode, setQaFilterMode] = useState<'all' | 'answered'>('all');
  const [qaSort, setQaSort] = useState<ProductQuestionSortOption>('newest');
  const qaQueryInitializedRef = useRef(false);
  const qaQueryChangeRef = useRef(onQuestionQueryChange);
  qaQueryChangeRef.current = onQuestionQueryChange;

  useEffect(() => {
    qaQueryInitializedRef.current = false;
    setQaSearchQuery('');
    setQaFilterMode('all');
    setQaSort('newest');
  }, [id]);

  useEffect(() => {
    if (!qaQueryInitializedRef.current) {
      qaQueryInitializedRef.current = true;
      return;
    }
    const handler = qaQueryChangeRef.current;
    if (!handler) return;
    const timer = window.setTimeout(() => {
      void handler({ sort: qaSort, search: qaSearchQuery.trim() });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [qaSearchQuery, qaSort]);

  const publicSpecificationEntries = product.specifications
    ? Object.entries(product.specifications).filter(
      ([key]) => !key.startsWith('options.') && !key.startsWith('i18n.') && !key.startsWith('bundle.'),
    )
    : [];
  const answeredQuestionsCount = useMemo(
    () => questions.filter((q) => Boolean(String(q.answer || '').trim())).length,
    [questions],
  );
  const normalizedQaQuery = qaSearchQuery.trim().toLowerCase();
  const filteredQuestions = useMemo(() => {
    const filtered = questions.filter((q) => {
      if (qaFilterMode === 'answered' && !String(q.answer || '').trim()) {
        return false;
      }
      if (!normalizedQaQuery) return true;
      const questionMatches = String(q.question || '').toLowerCase().includes(normalizedQaQuery);
      const answerMatches = String(q.answer || '').toLowerCase().includes(normalizedQaQuery);
      return questionMatches || answerMatches;
    });
    if (qaSort === 'helpful') {
      return filtered.slice().sort((left, right) => (
        Math.max(0, Number(right.helpfulCount || 0)) - Math.max(0, Number(left.helpfulCount || 0))
      ));
    }
    return filtered;
  }, [normalizedQaQuery, qaFilterMode, qaSort, questions]);
  const productCategoryKind = useMemo(() => classifyPetProductCategory(product), [product]);
  const qaStarters = useMemo(() => {
    if (productCategoryKind === 'food' || productCategoryKind === 'treats') {
      return [
        { key: 'nutrition', text: t('petDomain.qaStarterNutrition') },
        { key: 'feeding', text: t('petDomain.qaStarterFeeding') },
        { key: 'delivery', text: t('pages.productDetail.qaStarterDelivery') },
      ];
    }
    if (productCategoryKind === 'hydration' || productCategoryKind === 'feeding_tech') {
      return [
        { key: 'sizing', text: t('pages.productDetail.qaStarterSizing') },
        { key: 'feeding', text: t('petDomain.qaStarterFeeding') },
        { key: 'safety', text: t('petDomain.qaStarterSafety') },
      ];
    }
    if (productCategoryKind !== 'general') {
      return [
        { key: 'sizing', text: t('pages.productDetail.qaStarterSizing') },
        { key: 'safety', text: t('petDomain.qaStarterSafety') },
        { key: 'delivery', text: t('pages.productDetail.qaStarterDelivery') },
      ];
    }
    return [
      { key: 'sizing', text: t('pages.productDetail.qaStarterSizing') },
      { key: 'materials', text: t('pages.productDetail.qaStarterMaterials') },
      { key: 'delivery', text: t('pages.productDetail.qaStarterDelivery') },
    ];
  }, [productCategoryKind, t]);

  return (
  <>
        <div ref={detailContentRef} className="product-detail-content-anchor" />
        <section className="product-tabs-card" id="product-service-tabs" aria-label={t('pages.productDetail.details')}>
          <div className="product-detail-tabs">
            <div
              className="product-detail-tabs__nav"
              role="tablist"
              aria-orientation="horizontal"
              aria-label={t('pages.productDetail.details')}
            >
              {([
                { key: 'details' as const, label: t('pages.productDetail.details') },
                { key: 'specs' as const, label: t('pages.productDetail.specs') },
                { key: 'service' as const, label: t('pages.productDetail.service') },
              ]).map((tab) => {
                const selected = detailActiveTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    id={`product-detail-tab-${tab.key}`}
                    className={`product-detail-tabs__tab${selected ? ' product-detail-tabs__tab--active' : ''}`}
                    aria-selected={selected}
                    aria-controls={`product-detail-panel-${tab.key}`}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => openProductDetailTab(tab.key)}
                    onKeyDown={(event) => {
                      handleRovingTablistKeyDown(event, {
                        tabKeys: PRODUCT_DETAIL_TAB_KEYS as unknown as string[],
                        activeKey: detailActiveTab,
                        onActivate: openProductDetailTab,
                        getTabElementId: (key) => `product-detail-tab-${key}`,
                      });
                    }}
                  >
                    <span className="product-detail-tabs__tabLabel">{tab.label}</span>
                  </button>
                );
              })}
            </div>
            <div
              className="product-detail-tabs__panel"
              role="tabpanel"
              id="product-detail-panel-details"
              aria-labelledby="product-detail-tab-details"
              hidden={detailActiveTab !== 'details'}
            >
              <div className="product-tab-content">
                <Suspense fallback={<ProductDetailLazyFallback label={t('common.loading')} variant="rich" />}>
                  <ProductRichDetail
                    detailContent={product.detailContent}
                    fallback={product.description}
                    emptyText={t('pages.productDetail.noDetails')}
                    labels={{
                      imageAlt: t('pages.productDetail.richImageAlt'),
                      videoTitle: (index) => t('pages.productDetail.richVideoTitle', { index }),
                      openVideo: t('pages.productDetail.openRichVideo'),
                      unsupported: t('pages.productDetail.unsupportedRichContent'),
                    }}
                  />
                </Suspense>
              </div>
            </div>
            <div
              className="product-detail-tabs__panel"
              role="tabpanel"
              id="product-detail-panel-specs"
              aria-labelledby="product-detail-tab-specs"
              hidden={detailActiveTab !== 'specs'}
            >
              <div className="product-tab-content">
                {publicSpecificationEntries.length > 0 ? (
                  publicSpecificationEntries.map(([key, value]) => (
                    <div key={key} className="product-spec-row">
                      <span className="product-detail-page__text product-detail-page__text--strong">{formatProductSpecLabel(key, t)}: </span>
                      <span className="product-detail-page__text">{value as string}</span>
                    </div>
                  ))
                ) : (
                  <div className="product-specs-empty" data-product-specs-empty="true">
                    <span className="product-detail-page__text product-detail-page__text--secondary">{t('pages.productDetail.noDetails')}</span>
                  </div>
                )}
              </div>
            </div>
            <div
              className="product-detail-tabs__panel"
              role="tabpanel"
              id="product-detail-panel-service"
              aria-labelledby="product-detail-tab-service"
              hidden={detailActiveTab !== 'service'}
            >
              <div className="product-tab-content">
                    <div className="product-warranty-row">
                      <span className="product-detail-page__text product-detail-page__text--strong">{t('pages.productDetail.warranty')}</span>
                      <span className="product-detail-page__text">{product.warranty || t('pages.productDetail.defaultWarranty')}</span>
                    </div>
                    <div>
                      <span className="product-detail-page__text product-detail-page__text--strong">{t('pages.productDetail.shipping')}</span>
                      <span className="product-detail-page__text">{productShippingText}</span>
                    </div>
              </div>
            </div>
          </div>
        </section>

        {/* Product reviews */}
        <section className="product-review-card" id="product-reviews-card" aria-label={t('pages.review.title')}>
          <Suspense fallback={<ProductDetailLazyFallback label={t('common.loading')} variant="review" />}>
            <ProductReview
              productId={Number(id)}
              reviews={reviews}
              reviewSummary={reviewSummary}
              totalReviews={reviewTotal}
              currentPage={reviewPage}
              pageSize={reviewPageSize}
              loadingReviews={reviewsLoading}
              activeFilters={reviewFilters}
              onFilterChange={handleReviewFilterChange}
              onPageChange={handleReviewPageChange}
              onHelpfulUpdated={handleReviewHelpfulUpdated}
              onReviewUpdated={handleReviewUpdated}
              onReviewDeleted={handleReviewDeleted}
              reviewableOrders={reviewableOrders}
              onAddReview={handleAddReview}
            />
          </Suspense>
        </section>

        <section className="product-qa-card" id="product-qa-card" aria-label={t('pages.ask.title')}>
          <div className="product-qa-header">
            <h2 className="product-detail-page__title product-detail-page__title--qa">{t('pages.ask.title')}</h2>
            <span data-testid="product-qa-answered-count">
              <ShopTag color="green">
                {t('pages.ask.answeredCount', { answered: answeredQuestionsCount, total: questions.length })}
              </ShopTag>
            </span>
          </div>
          <div className="product-qa-space">
            <div
              className="product-qa-starters"
              role="group"
              aria-label={t('pages.productDetail.qaStartersLabel')}
              data-testid="product-qa-starters"
            >
              <span className="product-qa-starters__label">{t('pages.productDetail.qaStartersLabel')}</span>
              <div className="product-qa-starters__chips">
                {qaStarters.map((starter) => (
                  <button
                    key={starter.key}
                    type="button"
                    className="product-qa-starters__chip"
                    data-qa-starter={starter.key}
                    onClick={() => setQuestionText(starter.text)}
                  >
                    {starter.text}
                  </button>
                ))}
              </div>
            </div>
            <ShopTextArea
              rows={3}
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
              placeholder={t('pages.ask.placeholder')}
              maxLength={PRODUCT_QUESTION_MAX_LENGTH}
              showCount
              aria-label={questionInputLabel}
              title={questionInputLabel}
            />
            <ShopButton type="primary" aria-label={questionSubmitActionLabel} title={questionSubmitActionLabel} onClick={handleAskQuestion} loading={questionSubmitting}>
              {t('pages.ask.submit')}
            </ShopButton>
          </div>
          {questions.length > 0 ? (
            <div className="product-qa-search" data-testid="product-qa-search">
              <div
                className="product-qa-filters"
                role="group"
                aria-label={t('pages.ask.title')}
                data-testid="product-qa-filters"
              >
                <button
                  type="button"
                  className={`product-qa-filters__pill${qaFilterMode === 'all' ? ' product-qa-filters__pill--active' : ''}`}
                  aria-pressed={qaFilterMode === 'all'}
                  data-qa-filter="all"
                  onClick={() => setQaFilterMode('all')}
                >
                  {t('pages.productDetail.qaFilterAll', { count: questions.length })}
                </button>
                <button
                  type="button"
                  className={`product-qa-filters__pill${qaFilterMode === 'answered' ? ' product-qa-filters__pill--active' : ''}`}
                  aria-pressed={qaFilterMode === 'answered'}
                  data-qa-filter="answered"
                  onClick={() => setQaFilterMode('answered')}
                >
                  {t('pages.productDetail.qaFilterAnswered', { count: answeredQuestionsCount })}
                </button>
              </div>
              <ShopSearchField
                className="product-qa-search__field"
                allowClear
                showSubmit={false}
                value={qaSearchQuery}
                onChange={setQaSearchQuery}
                placeholder={t('pages.ask.searchPlaceholder')}
                ariaLabel={t('pages.ask.searchAriaLabel')}
                title={t('pages.ask.searchAriaLabel')}
              />
              <ShopSelect
                className="product-qa-sortSelect"
                value={qaSort}
                onChange={(value) => setQaSort(value === 'helpful' ? 'helpful' : 'newest')}
                popupClassName="shop-mobile-popup-layer"
                popupZIndex={2700}
                ariaLabel={t('pages.productDetail.qaSortLabel')}
                title={t('pages.productDetail.qaSortLabel')}
                options={[
                  { value: 'newest', label: t('pages.productDetail.qaSortNewest') },
                  { value: 'helpful', label: t('pages.productDetail.qaSortHelpful') },
                ]}
              />
              {(normalizedQaQuery || qaFilterMode === 'answered') ? (
                <ShopTag color="blue">
                  {t('pages.ask.filteredCount', { shown: filteredQuestions.length, total: questions.length })}
                </ShopTag>
              ) : null}
            </div>
          ) : null}
          {pendingQuestions.length > 0 ? (
            <div className="product-qa-pending" role="status" aria-live="polite" aria-label={t('pages.ask.pendingTitle')}>
              <ShopAlert
                type="success"
                showIcon
                message={t('pages.ask.pendingTitle')}
                description={t('pages.ask.pendingDescription')}
              />
              <ul className="product-qa-pending-list product-detail-page__itemList" role="list">
                {pendingQuestions.map((pendingQuestion) => (
                  <li key={pendingQuestion.id} className="product-detail-page__item">
                    <div className="product-question-item product-question-item--pending">
                      <div className="product-question-text">{pendingQuestion.question}</div>
                      <div className="product-question-meta">
                        {new Date(pendingQuestion.createdAt).toLocaleString(language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US')}
                      </div>
                      <div className="product-answer-box product-answer-box--pending">
                        <span className="product-detail-page__text product-detail-page__text--strong">{t('pages.ask.answerLabel')}: </span>
                        <span className="product-detail-page__text">{t('pages.ask.pendingAnswer')}</span>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {questions.length === 0 ? (
            <div className="product-qa-faq" aria-label={t('pages.ask.empty')}>
              <span className="product-detail-page__text product-detail-page__text--strong">{t('pages.productDetail.faqTitle', { defaultValue: 'Frequently asked questions' })}</span>
              <div className="product-qa-faq__list">
                {productFaqItems.map((item) => (
                  <div key={item.question} className="product-qa-faq__item">
                    <strong>{item.question}</strong>
                    <span>{item.answer}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : filteredQuestions.length === 0 ? (
            <div className="product-qa-search__empty" role="status" aria-live="polite" data-testid="product-qa-search-empty">
              <span>{t('pages.ask.noSearchResults', { query: qaSearchQuery.trim() })}</span>
              <ShopButton
                size="small"
                onClick={() => {
                  setQaSearchQuery('');
                  setQaFilterMode('all');
                }}
              >
                {t('pages.ask.clearSearch')}
              </ShopButton>
            </div>
          ) : (
            <ul className="product-detail-page__itemList product-qa-list" role="list">
              {filteredQuestions.map((q) => {
                const trimmedAnswer = String(q.answer || '').trim();
                const helpfulCount = Math.max(0, Number(q.helpfulCount || 0));
                const userHasVotedHelpful = Boolean(q.userHasVotedHelpful);
                const helpfulPending = questionHelpfulPendingIds.includes(q.id);
                const helpfulLabel = helpfulCount > 0
                  ? t('pages.review.helpfulCount', { count: helpfulCount })
                  : t('pages.review.helpful');
                return (
                  <li key={q.id} className="product-detail-page__item">
                    <div className="product-question-item">
                      <div className="product-question-text">{q.question}</div>
                      <div className="product-question-meta">
                        {new Date(q.createdAt).toLocaleString(language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US')}
                      </div>
                      {trimmedAnswer ? (
                        <div className="product-answer-box">
                          <span className="product-detail-page__text product-detail-page__text--strong">{t('pages.ask.answerLabel')}: </span>
                          <span className="product-detail-page__text">{trimmedAnswer}</span>
                        </div>
                      ) : (
                        <div className="product-answer-box product-answer-box--pending">
                          <span className="product-detail-page__text product-detail-page__text--secondary">{t('pages.ask.pendingAnswer')}</span>
                        </div>
                      )}
                      <div className="product-qa-item__footer">
                        <button
                          type="button"
                          className={`product-qa-item__helpfulBtn${userHasVotedHelpful ? ' product-qa-item__helpfulBtn--voted' : ''}`}
                          aria-pressed={userHasVotedHelpful}
                          aria-label={`${helpfulLabel}: ${q.question}`}
                          title={helpfulLabel}
                          disabled={helpfulPending}
                          onClick={() => { void onToggleQuestionHelpful?.(q.id); }}
                        >
                          <ShopIcon path={userHasVotedHelpful ? SI.checkCircle : SI.arrowUp} />
                          <span>{helpfulLabel}</span>
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>


  </>
  );
};
