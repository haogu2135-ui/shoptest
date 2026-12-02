import fs from 'fs';
import path from 'path';

const pageSource = fs.readFileSync(path.join(__dirname, 'ReviewManagement.tsx'), 'utf8');
const cssSource = fs.readFileSync(path.join(__dirname, 'ReviewManagement.css'), 'utf8');

describe('ReviewManagement health metric guards', () => {
  it('blocks review mutations while showing stale cached rows after a reload failure', () => {
    expect(pageSource).toContain('const [loadError, setLoadError] = useState<string | null>(null);');
    expect(pageSource).toContain('const [reviewSnapshotLoaded, setReviewSnapshotLoaded] = useState(false);');
    expect(pageSource).toContain('const actionsDisabledByStaleData = Boolean(loadError) || mutationPending;');
    expect(pageSource).toContain("message={t('pages.adminReviews.loadErrorTitle')}");
    expect(pageSource).toContain('{loadError && reviewSnapshotLoaded ? (');
    expect(pageSource).toContain("description={t('pages.adminReviews.staleDataWarning')}");
    expect(pageSource).toContain('{loadError && !reviewSnapshotLoaded ? (');
    expect(pageSource).toContain('description={loadError}');
    expect(pageSource).toContain("onClick={() => fetchReviews(pageState.page || 1, pageState.size || pageSizeRef.current)}");
    expect(pageSource).toContain('disabled={actionsDisabledByStaleData}');
  });

  it('uses typed nested review product and user fields without broad assertions', () => {
    expect(pageSource).not.toMatch(/\bas any\b|\bany\b/);
    expect(pageSource).toContain('record.product?.id');
    expect(pageSource).toContain('record.product?.imageUrl');
    expect(pageSource).toContain('record.user?.username');
  });

  it('renders all four review operations metrics before the table', () => {
    expect(pageSource).toContain('className="review-ops-panel"');
    expect(pageSource).toContain('className="review-ops-panel__metrics"');
    expect(pageSource).toContain("t('pages.adminReviews.averageRating')");
    expect(pageSource).toContain("t('pages.adminReviews.lowRating')");
    expect(pageSource).toContain("t('pages.adminReviews.needsReply')");
    expect(pageSource).toContain("t('pages.adminReviews.approvedReviews')");
    expect(pageSource).toContain('reviewStats.needsReply');
    expect(pageSource).toContain('reviewStats.approved');
  });

  it('keeps mobile review health metrics visible instead of a hidden rail', () => {
    const f3524Start = cssSource.indexOf('/* F3524');
    const f3524Css = cssSource.slice(f3524Start);

    expect(f3524Start).toBeGreaterThanOrEqual(0);
    expect(f3524Css).toMatch(/@media \(max-width:\s*560px\)\s*\{[\s\S]*?\.review-ops-panel\s*\{[\s\S]*?overflow:\s*visible;/);
    expect(f3524Css).toMatch(/\.review-ops-panel__metrics\s*\{[\s\S]*?display:\s*grid\s*!important;[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)\s*!important;/);
    expect(f3524Css).toMatch(/\.review-ops-panel__metrics\s*\{[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;[\s\S]*?max-width:\s*100%;/);
    expect(f3524Css).toMatch(/\.review-ops-panel__metrics\s*\{[\s\S]*?margin-inline:\s*0\s*!important;[\s\S]*?padding:\s*0\s*!important;[\s\S]*?overflow:\s*visible\s*!important;/);
    expect(f3524Css).toMatch(/\.review-ops-panel__metrics\s*\{[\s\S]*?scroll-snap-type:\s*none\s*!important;[\s\S]*?-webkit-mask-image:\s*none\s*!important;[\s\S]*?mask-image:\s*none\s*!important;[\s\S]*?scrollbar-width:\s*auto;/);
    expect(f3524Css).toMatch(/\.review-ops-panel__metrics div,[\s\S]*?\.review-management-page--es \.review-ops-panel__metrics div\s*\{[\s\S]*?flex:\s*initial\s*!important;[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;[\s\S]*?max-width:\s*100%;[\s\S]*?scroll-snap-align:\s*none;/);
    expect(f3524Css).not.toMatch(/display:\s*flex/);
    expect(f3524Css).not.toMatch(/overflow-x:\s*auto/);
    expect(f3524Css).not.toMatch(/scrollbar-width:\s*none/);
    expect(f3524Css).not.toMatch(/mask-image:\s*linear-gradient/);
  });

  it('uses ShopInput/ShopTextArea instead of ant Input', () => {
    expect(pageSource).toContain('ShopInput');
    expect(pageSource).toContain('ShopTextArea');
    expect(pageSource).not.toMatch(/import \{[^}]*\bInput\b[^}]*\} from 'antd'/);
    expect(pageSource).not.toMatch(/<Input\b|Input\.TextArea/);
  });

  it('latches review writes and suppresses post-unmount feedback and refreshes', () => {
    expect(pageSource).toContain('const mutationRef = useRef(false);');
    expect(pageSource).toContain('const [mutationPending, setMutationPending] = useState(false);');
    expect(pageSource).toContain('const actionsDisabledByStaleData = Boolean(loadError) || mutationPending;');
    expect(pageSource).toContain('if (!mountedRef.current || mutationRef.current) return;');
    expect(pageSource).toContain('mutationRef.current = true;');
    expect(pageSource).toContain('if (!mountedRef.current) return;');
    expect(pageSource).toContain('mutationRef.current = false;');
    expect(pageSource).toContain('if (mountedRef.current) await fetchReviews(pageState.page, pageState.size);');
    expect(pageSource).toContain('if (mountedRef.current) setMutationPending(false);');
  });

  it('wires clickable quick-filter KPI cards for Low Rating, Needs Reply, and Approved reviews with server-side pagination', () => {
    expect(pageSource).toContain("type ReviewQuickFilter = 'LOW_RATING' | 'NEEDS_REPLY';");
    expect(pageSource).toContain("toggleQuickFilter('LOW_RATING')");
    expect(pageSource).toContain("toggleQuickFilter('NEEDS_REPLY')");
    expect(pageSource).toContain('toggleApprovedQuickFilter');
    expect(pageSource).toContain('dataSource={visibleReviews}');
    expect(pageSource).toContain('quick: nextQuick,');
    expect(pageSource).toContain('fetchReviews(1, pageSizeRef.current, statusFilter, debouncedKeyword, quickFilter);');
    expect(pageSource).not.toContain('reviews.filter((review) => Number(review.rating || 0) <= 3)');
    expect(pageSource).toContain('aria-pressed={quickFilter === \'LOW_RATING\'}');
    expect(pageSource).toContain('aria-pressed={quickFilter === \'NEEDS_REPLY\'}');
    expect(pageSource).toContain('aria-pressed={statusFilter === \'APPROVED\' && !quickFilter}');
  });

  it('enforces reply maxLength=1000 with showCount, Enter-to-search, photo lightbox preview, and batch approve/hide selection', () => {
    expect(pageSource).toContain('const REVIEW_REPLY_MAX_LENGTH = 1000;');
    expect(pageSource).toContain('maxLength={REVIEW_REPLY_MAX_LENGTH}');
    expect(pageSource).toContain('showCount');
    expect(pageSource).toContain("if (event.key === 'Enter')");
    expect(pageSource).toContain('fetchReviews(1, pageSizeRef.current, statusFilter, keyword.trim())');
    expect(pageSource).toContain('review-management-page__reviewImageBtn');
    expect(pageSource).toContain('review-management-page__photoPreviewModal');
    expect(pageSource).toContain("t('pages.adminReviews.photoPreviewTitle')");
    expect(pageSource).toContain("t('pages.adminReviews.batchApprove')");
    expect(pageSource).toContain("t('pages.adminReviews.batchHide')");
    expect(pageSource).toContain('handleBatchStatus');
    expect(pageSource).toContain('adminApi.batchUpdateReviewStatus(selectedVisibleReviewIds, status)');
    expect(pageSource).toContain("t('pages.adminReviews.batchUpdateSuccess', { updated, requested })");
    expect(pageSource).toContain("t('pages.adminReviews.batchUpdateFailed')");
    expect(pageSource).not.toContain('Promise.allSettled');
    expect(pageSource).toContain('rowSelection={canModerateReviews ?');
    expect(pageSource).toContain("import { useAdminPermissions } from '../hooks/useAdminPermissions';");
    expect(pageSource).toContain("t('common.permissionsLoadWarning')");
    expect(pageSource).toContain("t('common.retryPermissions')");
  });

  it('resets mountedRef on mount for React 18 StrictMode and gates metrics, toolbar, and table behind fatal initial load recovery', () => {
    expect(pageSource).toMatch(/useEffect\(\(\) => \{\s*mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;/);
    const fatalErrorIndex = pageSource.indexOf('{loadError && !reviewSnapshotLoaded ? (');
    const opsPanelIndex = pageSource.indexOf('<section className="review-ops-panel">');
    const tableIndex = pageSource.indexOf('<Table');
    expect(fatalErrorIndex).toBeGreaterThan(-1);
    expect(opsPanelIndex).toBeGreaterThan(fatalErrorIndex);
    expect(tableIndex).toBeGreaterThan(opsPanelIndex);
    expect(pageSource.slice(fatalErrorIndex, opsPanelIndex)).toContain(') : (');
  });
});
