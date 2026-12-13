import fs from 'fs';
import path from 'path';

const readProfileSource = () => fs.readFileSync(path.resolve(__dirname, 'Profile.tsx'), 'utf8');
const readProfileOrdersPanelSource = () => fs.readFileSync(path.resolve(__dirname, 'profileOrdersPanel.tsx'), 'utf8');
const readProfileShellSource = () => fs.readFileSync(path.resolve(__dirname, 'profileShellPanels.tsx'), 'utf8');
const readProfileAddressesPanelSource = () => fs.readFileSync(path.resolve(__dirname, 'profileAddressesPanel.tsx'), 'utf8');
const readProfilePetsPanelSource = () => fs.readFileSync(path.resolve(__dirname, 'profilePetsPanel.tsx'), 'utf8');
const readProfileOrderDetailModalSource = () => fs.readFileSync(path.resolve(__dirname, 'profileOrderDetailModal.tsx'), 'utf8');
const readProfileReturnModalsSource = () => fs.readFileSync(path.resolve(__dirname, 'profileReturnModals.tsx'), 'utf8');
const readProfilePaymentModalSource = () => fs.readFileSync(path.resolve(__dirname, 'profilePaymentModal.tsx'), 'utf8');
const readProfileInfoPanelSource = () => fs.readFileSync(path.resolve(__dirname, 'profileInfoPanel.tsx'), 'utf8');
const readProfileAccountModalsSource = () => fs.readFileSync(path.resolve(__dirname, 'profileAccountModals.tsx'), 'utf8');
const readProfileHelpersSource = () => fs.readFileSync(path.resolve(__dirname, '../utils/profileHelpers.ts'), 'utf8');
const readProfilePaymentActionsSource = () => fs.readFileSync(path.resolve(__dirname, '../hooks/useProfilePaymentActions.ts'), 'utf8');
const readProfileAddressActionsSource = () => fs.readFileSync(path.resolve(__dirname, '../hooks/useProfileAddressActions.ts'), 'utf8');
const readProfilePetActionsSource = () => fs.readFileSync(path.resolve(__dirname, '../hooks/useProfilePetActions.ts'), 'utf8');
const readProfileAccountActionsSource = () => fs.readFileSync(path.resolve(__dirname, '../hooks/useProfileAccountActions.ts'), 'utf8');
const readProfileOrderActionsSource = () => fs.readFileSync(path.resolve(__dirname, '../hooks/useProfileOrderActions.ts'), 'utf8');
const readProfileSessionDataSource = () => fs.readFileSync(path.resolve(__dirname, '../hooks/useProfileSessionData.ts'), 'utf8');
const readProfilePaymentReturnSource = () => fs.readFileSync(path.resolve(__dirname, '../hooks/useProfilePaymentReturn.ts'), 'utf8');
const readProfileCss = () => fs.readFileSync(path.resolve(__dirname, 'Profile.css'), 'utf8');
const readLocale = (locale: string) => JSON.parse(fs.readFileSync(path.resolve(__dirname, `../locales/${locale}.json`), 'utf8'));

describe('Profile mobile control visibility', () => {
  it('uses the shared strong password policy for profile password changes', () => {
    const source = readProfileSource();
    const accountModals = readProfileAccountModalsSource();

    expect(accountModals).toContain("from '../utils/passwordPolicy'");
    expect(accountModals).toContain('STRONG_PASSWORD_MIN_LENGTH');
    expect(accountModals).toContain('STRONG_PASSWORD_MAX_LENGTH');
    expect(accountModals).toContain('isCommonPassword(value)');
    expect(accountModals).toContain('hasRequiredPasswordClasses(value)');
    expect(accountModals).toContain("t('pages.profile.newPasswordCommon')");
    expect(readProfileShellSource()).toContain('<ProfileAccountModals');
  });

  it('keeps profile recoverable error handling typed without broad any usage', () => {
    const source = readProfileSource();
    const helpers = readProfileHelpersSource();
    const accountActions = readProfileAccountActionsSource();
    const surface = `${source}\n${helpers}\n${readProfilePaymentActionsSource()}\n${readProfileAddressActionsSource()}\n${readProfilePetActionsSource()}\n${accountActions}\n${readProfileOrderActionsSource()}\n${readProfileSessionDataSource()}\n${readProfilePaymentReturnSource()}`;

    expect(helpers).toContain('export const isFormValidationError = (error: unknown): error is FormValidationError =>');
    expect(helpers).toContain('export const getProfileApiErrorData = (error: unknown): Record<string, unknown> =>');
    expect(helpers).toContain('export const getProfileApiErrorCode = (error: unknown) =>');
    expect(accountActions).toContain('if (isFormValidationError(err)) {');
    expect(surface).toContain('} catch (err: unknown) {');
    expect(surface).not.toMatch(/\bany\b/);
    expect(surface).not.toContain('err?.errorFields');
    expect(surface).not.toContain('err.response?.data');
    expect(surface).not.toContain('catch (err: any)');
  });

  it('uses localized profile address copy instead of stale AddressManager literals', () => {
    const source = readProfileSource();
    const addressesPanel = readProfileAddressesPanelSource();

    expect(source).not.toContain('AddressManager');
    expect(source).not.toContain('data-testid="add-address-button"');
    expect(source).not.toContain('添加新地址');
    expect(addressesPanel).not.toContain('AddressManager');
    expect(addressesPanel).toContain("{t('pages.profile.addAddress')}");
    expect(readProfileAccountModalsSource()).toContain("title={editingAddress ? t('pages.profile.editAddressTitle') : t('pages.profile.addAddressTitle')}");

    for (const locale of ['en', 'zh', 'es']) {
      const messages = readLocale(locale);
      expect(messages.pages.profile.addAddress).toBeTruthy();
      expect(messages.pages.profile.addAddressTitle).toBeTruthy();
      expect(messages.pages.profile.noAddresses).toBeTruthy();
      expect(messages.pages.profile.regionLoadFailed).toBeTruthy();
    }
  });

  it('lazy-loads address region options instead of importing the full region dataset into Profile', () => {
    const source = readProfileSource();
    const accountModals = readProfileAccountModalsSource();
    const addressActions = readProfileAddressActionsSource();

    expect(source).toContain('loadProfileRegionOptions');
    expect(accountModals).toContain('options={regionOptions}');
    expect(source).toContain("import type { RegionOption } from '../regionData'");
    expect(source).not.toContain('loadRegionData');
    expect(source).not.toContain('findRegionPath');
    expect(addressActions).toContain('loadRegionData(language)');
    expect(addressActions).toContain('findRegionPath(address.address, options)');
    expect(addressActions).not.toContain('regionData }');
  });

  it('keeps address and pet editor popups above mobile modal content', () => {
    const source = readProfileSource();
    const accountModals = readProfileAccountModalsSource();
    const surface = `${source}\n${accountModals}`;
    const css = readProfileCss();
    const f3539Css = css.slice(css.indexOf('/* F3539'));

    expect(accountModals).toContain('ShopCascader');
    expect(accountModals).toContain('<ShopDatePicker className="profile-pet-modal__field"');
    expect(accountModals).toContain('ShopSelect');
    expect(accountModals).toContain("popupClassName=\"shop-mobile-popup-layer profile-modal-popup\"");
    expect(accountModals).toContain('popupZIndex={12050}');
    expect(surface).not.toMatch(/import \{[^}]*\bCascader\b[^}]*\} from 'antd'/);
    expect(surface).not.toMatch(/import \{[^}]*\bDatePicker\b[^}]*\} from 'antd'/);
    expect(surface).not.toMatch(/<Cascader\b/);
    expect(surface).not.toMatch(/<DatePicker\b/);
    expect(surface).not.toContain('profileModalPopupClassNames');
    expect((accountModals.match(/popupClassName="shop-mobile-popup-layer profile-modal-popup"/g) || []).length).toBeGreaterThanOrEqual(3);

    expect(f3539Css).toMatch(/@media \(max-width:\s*900px\),\s*\(max-height:\s*640px\)\s*\{/);
    expect(f3539Css).toMatch(/body \.profile-modal-popup\.shop-mobile-popup-layer\s*\{[\s\S]*?z-index:\s*12050\s*!important;[\s\S]*?pointer-events:\s*auto\s*!important;/);
    expect(f3539Css).toMatch(/body \.profile-modal-popup\.shop-mobile-popup-layer\.shop-select__popup,[\s\S]*?body \.profile-modal-popup\.shop-mobile-popup-layer\.shop-cascader__popup\s*\{[\s\S]*?left:\s*max\(8px,\s*env\(safe-area-inset-left,\s*0px\)\)\s*!important;[\s\S]*?right:\s*max\(8px,\s*env\(safe-area-inset-right,\s*0px\)\)\s*!important;[\s\S]*?max-height:\s*min\(320px,\s*calc\(100dvh - 24px - env\(safe-area-inset-top,\s*0px\) - env\(safe-area-inset-bottom,\s*0px\)\)\)\s*!important;/);
    expect(f3539Css).toMatch(/body \.profile-modal-popup\.shop-mobile-popup-layer \.shop-cascader__optionLabel,[\s\S]*?body \.profile-modal-popup\.shop-mobile-popup-layer \.shop-select__option\s*\{[\s\S]*?white-space:\s*normal\s*!important;[\s\S]*?overflow-wrap:\s*anywhere\s*!important;[\s\S]*?word-break:\s*break-word\s*!important;/);
  });

  it('keeps primary account actions, section tabs, and order filters out of hidden rails', () => {
    const source = readProfileSource();
    const css = readProfileCss();
    const fixCss = css.slice(css.indexOf('F3516:'));

    expect(readProfileShellSource()).toContain('profile-action-center__cards');
    expect(readProfileShellSource()).toContain('profile-mobile-entry');
    expect(readProfileOrdersPanelSource()).toContain('profile-orders__tabs');
    expect(readProfileShellSource()).toContain("t('pages.profile.actionAfterSale')");
    expect(readProfileShellSource()).toContain("t('pages.profile.pets'");
    expect(source).toContain('buildProfileOrderStatusTabs(t)');
    const helpers = readProfileHelpersSource();
    expect(helpers).toContain("key: 'RETURNABLE'");
    expect(helpers).toContain("key: 'AFTER_SALE'");
    expect(fixCss).toMatch(/\.profile-action-center__cards,\s*\.profile-mobile-entry,\s*\.profile-orders__tabs\s*\{[\s\S]*?overflow-x:\s*visible\s*!important;[\s\S]*?scroll-snap-type:\s*none\s*!important;[\s\S]*?mask-image:\s*none\s*!important;/);
    expect(fixCss).toMatch(/\.profile-action-center__cards\s*\{[\s\S]*?display:\s*grid\s*!important;[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)\s*!important;/);
    expect(fixCss).toMatch(/\.profile-mobile-entry\s*\{[\s\S]*?display:\s*grid\s*!important;[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)\s*!important;/);
    expect(fixCss).toMatch(/\.profile-orders__tabs\s*\{[\s\S]*?display:\s*grid\s*!important;[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)\s*!important;[\s\S]*?border-bottom:\s*0\s*!important;/);
    expect(fixCss).not.toMatch(/F3516:[\s\S]*?overflow-x:\s*auto/);
    expect(fixCss).not.toMatch(/F3516:[\s\S]*?scrollbar-width:\s*none/);
  });

  it('names the order item preview fetch limit instead of slicing with a raw page size', () => {
    const source = readProfileSource();
    const session = readProfileSessionDataSource();
    const fetchOrdersStart = session.indexOf('const fetchOrders = useCallback(async () => {');
    const fetchOrdersSource = session.slice(fetchOrdersStart, session.indexOf('const fetchAddresses = useCallback', fetchOrdersStart));

    expect(source).toContain('useProfileSessionData({');
    expect(readProfileHelpersSource()).toContain('export const PROFILE_ORDER_ITEM_PREVIEW_LIMIT = 30;');
    expect(fetchOrdersSource).toContain('sortedOrders.slice(0, PROFILE_ORDER_ITEM_PREVIEW_LIMIT)');
    expect(fetchOrdersSource).not.toContain('sortedOrders.slice(0, 20)');
    expect(fetchOrdersSource).not.toContain('sortedOrders.slice(0, 30)');
  });

  it('shows retryable order item preview failures instead of empty order items', () => {
    const source = readProfileSource();
    const session = readProfileSessionDataSource();
    const panel = readProfileOrdersPanelSource();
    const surface = `${source}\n${panel}\n${session}`;
    const fetchOrdersStart = session.indexOf('const fetchOrders = useCallback(async () => {');
    const fetchOrdersSource = session.slice(fetchOrdersStart, session.indexOf('const fetchAddresses = useCallback', fetchOrdersStart));

    expect(source).toContain('const [orderItemPreviewFailedByOrderId, setOrderItemPreviewFailedByOrderId]');
    expect(fetchOrdersSource).toContain('failed: false');
    expect(fetchOrdersSource).toContain('failed: true');
    expect(fetchOrdersSource).toContain('setOrderItemPreviewFailedByOrderId(Object.fromEntries(');
    expect(fetchOrdersSource).not.toContain('return [order.id, []] as const;');
    expect(surface).toContain("t('pages.profile.orderItemsPreviewFailed')");
    expect(panel).toContain('const retryOrderItemsActionLabel');
    expect(panel).toContain('icon={<ShopIcon path={SI.reload} />}');
    expect(panel).toContain('aria-label={retryOrderItemsActionLabel}');
  });

    it('keeps stale order snapshots visible but blocks order state changes until refresh succeeds', () => {
    const source = readProfileSource();
    const panel = readProfileOrdersPanelSource();
    const surface = `${source}\n${panel}`;

    expect(source).toContain('deriveProfileDashboardMetrics({');
    expect(source).toContain('ordersStale,');
    const helpers = readProfileHelpersSource();
    expect(helpers).toContain('const ordersStale = params.ordersLoadFailed && params.orders.length > 0;');
    expect(helpers).toContain("params.t('pages.profile.ordersStaleAfterSaleText')");
    expect(helpers).toContain("t('pages.profile.nextOrderStaleTitle')");
    expect(helpers).toContain("t('pages.profile.nextOrderStaleText')");
    expect(surface).toContain("message={t('pages.profile.ordersStaleWarning')}");
    expect(surface).toContain('disabled={ordersStale || payingOrderId !== null}');
    expect(surface).toContain('disabled={ordersStale} onClick={() => confirmReceiptOrder(order)}');
    expect(surface).toContain('disabled={ordersStale} onClick={() => openReturnModal(order)}');
    expect(surface).toContain("disabled={ordersStale} onClick={() => { setReturnShipmentOrder(order); setReturnTrackingNumber(order.returnTrackingNumber || ''); }}");
    expect(surface).toContain('disabled={ordersStale}');

for (const locale of ['en', 'zh', 'es']) {
      const messages = readLocale(locale);
      expect(messages.pages.profile.ordersStaleAfterSaleText).toBeTruthy();
      expect(messages.pages.profile.ordersStaleWarning).toBeTruthy();
      expect(messages.pages.profile.nextOrderStaleTitle).toBeTruthy();
      expect(messages.pages.profile.nextOrderStaleText).toBeTruthy();
    }
  });

  it('keeps stale address snapshots visible but blocks address mutations until refresh succeeds', () => {
    const source = readProfileSource();
    const addressesPanel = readProfileAddressesPanelSource();
    const addressActions = readProfileAddressActionsSource();
    const surface = `${source}
${addressesPanel}
${addressActions}`;

    expect(source).toContain('const addressesStale = addressesLoadFailed && addresses.length > 0;');
    expect(addressesPanel).toContain("t('pages.profile.addressesStaleTitle')");
    expect(addressesPanel).toContain("description={t('pages.profile.addressesStaleWarning')}");
    expect(surface).toContain("announceAccessibleMessage(t('pages.profile.addressesStaleWarning'), 'warning')");
    expect(addressesPanel).toContain("title={addressesStale ? t('pages.profile.addressesStaleWarning') : undefined}");
    expect(addressesPanel).toContain('disabled={addressesStale} onClick={() => handleSetDefault(address.id)}');
    expect(addressesPanel).toContain('disabled={addressesStale} onClick={() => openAddressModal(address)}');
    expect(addressesPanel).toContain("disabled={addressesStale}>{t('common.delete')}</ShopButton>");

    for (const locale of ['en', 'zh', 'es']) {
      const messages = readLocale(locale);
      expect(messages.pages.profile.addressesStaleTitle).toBeTruthy();
      expect(messages.pages.profile.addressesStaleWarning).toBeTruthy();
    }
  });

  it('localizes pet weight display instead of hardcoding a kilogram suffix', () => {
    const source = readProfileSource();
    const petsPanel = readProfilePetsPanelSource();
    const en = readLocale('en');
    const zh = readLocale('zh');
    const es = readLocale('es');

    expect(petsPanel).toContain("t('pages.profile.petWeightValue', { weight: pet.weight })");
    expect(source).not.toContain('${pet.weight} kg');
    expect(petsPanel).not.toContain('${pet.weight} kg');
    expect(en.pages.profile.petWeightValue).toContain('{weight}');
    expect(zh.pages.profile.petWeightValue).toContain('{weight}');
    expect(es.pages.profile.petWeightValue).toContain('{weight}');
  });

  it('keeps payment polling lifecycle-bound without delayed location redirects', () => {
    const source = readProfileSource();
    const paymentModal = readProfilePaymentModalSource();
    const paymentActions = readProfilePaymentActionsSource();
    const refreshStateStart = paymentActions.indexOf('const refreshPaymentState = useCallback(async (orderId: number, isActive: () => boolean = () => true) => {');
    const continuePaymentStart = paymentActions.indexOf('const handleContinuePayment = useCallback(async (order: OrderCustomer) => {');
    const pollingEffectStart = source.indexOf('const pollPaymentState = useCallback(async () => {');
    const channelEffectStart = source.indexOf('void loadPaymentChannels(() => !disposed && mountedRef.current);');
    const refreshStateSource = paymentActions.slice(refreshStateStart, continuePaymentStart);
    const pollingEffectSource = source.slice(pollingEffectStart, channelEffectStart);

    expect(`${source}\n${paymentModal}`).not.toContain('window.location.href');
    expect(`${source}\n${paymentModal}`).not.toMatch(/setTimeout\s*\([\s\S]{0,400}window\.location/);
    expect(paymentModal.match(/onClick=\{openCurrentPayment\}/g)).toHaveLength(2);
    expect(paymentModal).toContain('!checkoutPaymentActions(selectedOrder?.status, selectedPayment).canOpen');
    expect(paymentModal).toContain('!navigateToCommercialPaymentUrl(selectedPayment.paymentUrl)');
    expect(source).toContain('useProfilePaymentActions({');
    expect(refreshStateStart).toBeGreaterThan(-1);
    expect(continuePaymentStart).toBeGreaterThan(refreshStateStart);
    expect(pollingEffectStart).toBeGreaterThan(-1);
    expect(channelEffectStart).toBeGreaterThan(pollingEffectStart);
    expect(refreshStateSource).toContain('if (!requestIsActive()) return;');
    expect(refreshStateSource).toContain('const [orderResult, paymentResult] = await Promise.allSettled([');
    expect(refreshStateSource).toContain("reportNonBlockingError('Profile.refreshPaymentStatePayments', paymentResult.reason);");
    expect(refreshStateSource).toContain('setSelectedPayment(null);');
    expect(pollingEffectSource).toContain('enabled: process.env.NODE_ENV !== \'test\' && paymentModalVisible && Boolean(selectedPaymentOrderId)');
    expect(pollingEffectSource).toContain('intervalMs: 5000');
    expect(pollingEffectSource).toContain('run: pollPaymentState');
    expect(pollingEffectSource).toContain('const pollPaymentState = useCallback(async () => {');
    expect(pollingEffectSource).toContain('await refreshPaymentState(selectedPaymentOrderId, isActive);');
    expect(pollingEffectSource).not.toContain('window.setInterval');
  });

  it('waits for payment channels before consuming payment-return sync state', () => {
    const source = readProfileSource();
    const paymentReturn = readProfilePaymentReturnSource();
    const helpers = readProfileHelpersSource();
    const paymentActions = readProfilePaymentActionsSource();
    const preferredChannelStart = helpers.indexOf('export const getPreferredPaymentChannel = (');
    const paymentReturnEffectStart = paymentReturn.indexOf("if (paymentReturnStatus !== 'success') return;");
    const paymentReturnEffectEnd = paymentReturn.indexOf('syncPaymentReturnState,', paymentReturnEffectStart);
    const paymentReturnEffectSource = paymentReturn.slice(
      paymentReturnEffectStart,
      paymentReturnEffectEnd > -1 ? paymentReturnEffectEnd + 80 : paymentReturnEffectStart + 2200,
    );
    const channelEffectStart = paymentActions.indexOf('const loadPaymentChannels = useCallback');
    const channelEffectSource = paymentActions.slice(channelEffectStart);
    const preferredChannelSource = helpers.slice(preferredChannelStart, preferredChannelStart + 900);

    expect(preferredChannelStart).toBeGreaterThan(-1);
    expect(paymentReturnEffectStart).toBeGreaterThan(-1);
    expect(channelEffectStart).toBeGreaterThan(-1);
    expect(source).toContain('useProfilePaymentActions({');
    expect(source).toContain('useProfilePaymentReturn({');
    expect(source).toContain('const [paymentChannelsLoaded, setPaymentChannelsLoaded] = useState(false);');
    expect(paymentReturnEffectSource).toContain('if (!paymentChannelsLoaded) return;');
    expect(paymentReturnEffectSource).toContain('handledPaymentReturnRef.current = returnKey;');
    expect(paymentReturnEffectSource.indexOf('if (!paymentChannelsLoaded) return;')).toBeLessThan(paymentReturnEffectSource.indexOf('handledPaymentReturnRef.current = returnKey;'));
    expect(paymentReturnEffectSource).toMatch(/\}, \[[\s\S]*paymentChannelsLoaded[\s\S]*syncPaymentReturnState/);
    expect(paymentReturn).toContain('paymentChannelsLoaded');
    expect(channelEffectSource).toContain('const res = await paymentApi.getChannels({ signal: abortController.signal });');
    expect(channelEffectSource.match(/setPaymentChannelsLoaded\(true\);/g)?.length).toBe(2);
    expect(channelEffectSource).toContain("const { t: latestT, language: latestLanguage } = profileLocalizationRef.current;");
    expect(channelEffectSource).toContain("setPaymentChannelsError(getApiErrorMessage(error, latestT('pages.checkout.paymentUnavailableDescription'), latestLanguage));");
    expect(source).toContain('void loadPaymentChannels(() => !disposed && mountedRef.current);');
    expect(preferredChannelSource).toContain("const normalizedPreferred = String(preferred || '').trim();");
    expect(preferredChannelSource).toContain('marketChannels.some((channel) => channel.code === normalizedPreferred)');
    expect(preferredChannelSource).toContain('channels.some((channel) => channel.code === normalizedPreferred)');
  });

  it('keeps profile payment channel failures recoverable from the payment modal', () => {
    const source = readProfileSource();
    const paymentModal = readProfilePaymentModalSource();
    const paymentActions = readProfilePaymentActionsSource();
    const channelLoadStart = paymentActions.indexOf('const loadPaymentChannels = useCallback');
    const modalSource = paymentModal;
    const channelLoadSource = paymentActions.slice(channelLoadStart);

    expect(source).toContain('const [paymentChannelsLoading, setPaymentChannelsLoading] = useState(false);');
    expect(source).toContain("const [paymentChannelsError, setPaymentChannelsError] = useState('');");
    expect(channelLoadStart).toBeGreaterThan(-1);
    expect(channelLoadSource).toContain('setPaymentChannelsLoading(true);');
    expect(channelLoadSource).toContain("setPaymentChannelsError('');");
    expect(channelLoadSource).toContain('setPaymentChannelsLoading(false);');
    const helpers = readProfileHelpersSource();
    expect(helpers).toContain("const retryPaymentChannelsActionLabel = `${t('common.retry')}: ${paymentOrderLabel} ${t('pages.checkout.paymentMethod')}`;");
    expect(source).toContain('buildProfileActionLabels({');
    expect(source).toContain('retryPaymentChannelsActionLabel');
    expect(modalSource).toContain('disabled={paymentChannelsLoading || paymentOptions.length === 0}');
    expect(modalSource).toContain('disabled={!canRetry || paymentChannelsLoading || paymentOptions.length === 0}');
    expect(modalSource).toContain("description={paymentChannelsError || t('pages.checkout.paymentUnavailableDescription')}");
    expect(modalSource).toContain('aria-label={retryPaymentChannelsActionLabel}');
    expect(modalSource).toContain('onClick={() => void loadPaymentChannels()}');
  });

  it('uses the shared date locale mapping for profile timestamps', () => {
    const source = readProfileSource();
    const helpers = readProfileHelpersSource();

    expect(source).toContain('const dateLocale = resolveProfileDateLocale(language);');
    expect(helpers).toContain("language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US'");
    expect(helpers).not.toContain("language === 'zh' ? 'zh-CN' : language === 'en' ? 'en-US' : 'es-MX'");
  });

  it('announces the initial profile loading state as a busy status region', () => {
    const shell = readProfileShellSource();
    const loadingStart = shell.indexOf('<div className="profile-loading"');
    const loadingSource = shell.slice(loadingStart, shell.indexOf('</div>', loadingStart));

    expect(loadingStart).toBeGreaterThan(-1);
    expect(loadingSource).toContain('role="status"');
    expect(loadingSource).toContain('aria-live="polite"');
    expect(loadingSource).toContain('aria-busy="true"');
    expect(loadingSource).toContain("aria-label={t('common.loading')}");
  });

  it('guards continue-payment actions against duplicate in-flight requests', () => {
    const source = readProfileSource();
    const paymentActions = readProfilePaymentActionsSource();
    const continuePaymentStart = paymentActions.indexOf('const handleContinuePayment = useCallback(async (order: OrderCustomer) => {');
    const refreshPaymentStart = paymentActions.indexOf('const handleRefreshPayment = useCallback(async () => {');
    const continuePaymentSource = paymentActions.slice(continuePaymentStart, refreshPaymentStart);

    expect(source).toContain('const continuingPaymentRef = useRef<number | null>(null);');
    expect(source).toContain('useProfilePaymentActions({');
    expect(continuePaymentStart).toBeGreaterThan(-1);
    expect(refreshPaymentStart).toBeGreaterThan(continuePaymentStart);
    expect(continuePaymentSource).toContain('if (continuingPaymentRef.current !== null) return;');
    expect(continuePaymentSource).toContain('continuingPaymentRef.current = order.id;');
    expect(continuePaymentSource).toContain('if (continuingPaymentRef.current === order.id) {');
    expect(continuePaymentSource).toContain('continuingPaymentRef.current = null;');
    expect(continuePaymentSource).toContain('setPayingOrderId(null);');
    expect(readProfileOrdersPanelSource()).toMatch(/loading=\{payingOrderId === order\.id\} disabled=\{ordersStale \|\| payingOrderId !== null\}/);
  });

  it('shows a localized error when pet profiles fail to load', () => {
    const source = readProfileSource();
    const session = readProfileSessionDataSource();
    const fetchPetProfilesStart = session.indexOf('const fetchPetProfiles = useCallback(async () => {');
    const profileBootstrapStart = session.indexOf('useEffect(() => {', fetchPetProfilesStart);
    const fetchPetProfilesSource = session.slice(fetchPetProfilesStart, profileBootstrapStart);

    expect(fetchPetProfilesStart).toBeGreaterThan(-1);
    expect(fetchPetProfilesSource).toContain("reportNonBlockingError('Profile.fetchPetProfiles', error);");
    expect(fetchPetProfilesSource).toContain('setPetProfiles([]);');
    expect(fetchPetProfilesSource).toContain("announceAccessibleMessage(profileLocalizationRef.current.t('pages.profile.fetchPetProfilesFailed'), 'error')");
    expect(fetchPetProfilesSource).toContain('profileLocalizationRef, setPetProfiles');
    expect(source).toContain('useProfileSessionData({');
    expect(source).toContain('const profileLocalizationRef = useRef({ t, language });');

    for (const locale of ['en', 'zh', 'es']) {
      const messages = readLocale(locale);
      expect(messages.pages.profile.fetchPetProfilesFailed).toBeTruthy();
    }
  });

  it('opens the orders tab when deep-linking from a notification order number', () => {
    const source = require('fs').readFileSync(require('path').resolve(__dirname, 'Profile.tsx'), 'utf8');
    expect(source).toContain("setProfileActiveTab('orders')");
    expect(source).toContain('setOrderSearchText((current) => (current.trim() ? current : deepLinkOrderNo))');
  });

  it('routes cancelled and failed payment returns into pending-payment orders', () => {
    const source = readProfileSource();
    const paymentReturn = readProfilePaymentReturnSource();
    const surface = `${source}\n${paymentReturn}`;
    expect(source).toContain('const isPaymentReturnIncomplete = paymentReturnStatus === \'cancelled\'');
    expect(source).toContain("paymentReturnStatus === 'failed'");
    expect(source).toContain('useProfilePaymentReturn({');
    expect(surface).toContain("setOrderStatusFilter('PENDING_PAYMENT')");
    expect(surface).toContain("latestT('pages.profile.paymentReturnCancelled')");
    expect(surface).toContain("latestT('pages.profile.paymentReturnFailed')");
    expect(surface).toContain("latestT('pages.profile.paymentReturnCancelledOrder'");
    expect(surface).toContain("latestT('pages.profile.paymentReturnFailedOrder'");
    expect(surface).toContain('autoResumePaymentReturnRef');
    expect(surface).toContain("normalizeStatusCode(targetOrder.status) !== 'PENDING_PAYMENT'");
    expect(surface).toContain('void handleContinuePayment(targetOrder)');
    expect(surface).toContain('setOrderSearchText(paymentReturnOrderNo)');
  });

  it('announces payment-return recovery as a persistent orders alert', () => {
    const source = readProfileSource();
    const panel = readProfileOrdersPanelSource();
    expect(panel).toContain('className="profile-payment-return"');
    expect(panel).toContain('isPaymentReturnSuccess || isPaymentReturnIncomplete');
    expect(panel).toContain('role="alert"');
    expect(panel).toContain('aria-live="assertive"');
    expect(panel).toContain("t('pages.profile.paymentReturnSynced')");
    expect(panel).toContain("t('pages.profile.paymentReturnFailedOrder'");
    expect(panel).toContain("t('pages.profile.paymentReturnCancelledOrder'");
    expect(panel).toContain("t('pages.checkout.paymentRecoveryNextPaid')");
    expect(panel).toContain("t('pages.checkout.paymentRecoveryNextRetry')");
    expect(readProfileShellSource()).toContain('isPaymentReturnSuccess={isPaymentReturnSuccess}');
    expect(readProfileShellSource()).toContain('isPaymentReturnIncomplete={isPaymentReturnIncomplete}');
  });

  it('keeps continue-pay reconcile-safe and hides gateway actions when review is required', () => {
    const source = readProfileSource();
    const paymentModal = readProfilePaymentModalSource();
    const paymentActions = readProfilePaymentActionsSource();
    const surface = `${source}
${paymentActions}
${paymentModal}`;
    const modalSource = paymentModal;

    expect(surface).toContain("normalizeStatusCode(item.status) === 'RECONCILE_REQUIRED'");
    expect(surface).toContain('const paidPayment = paymentList.find');
    expect(surface).toContain('const reconcilePayment = paymentList.find');
    expect(surface).toContain('const pendingPayment = paymentList.find');
    expect(surface).toContain('const reusablePayment = refundPayment || paidPayment || reconcilePayment || pendingPayment');
    expect(surface).toContain("normalizeStatusCode(selectedPayment?.status) === 'RECONCILE_REQUIRED'");
    expect(surface).toContain("announceAccessibleMessage(t('pages.profile.paymentReturnReconcileRequired'), 'warning')");
    expect(modalSource).toContain('role="alert"');
    expect(modalSource).toContain('aria-live="assertive"');
    expect(modalSource).toContain('selectedPayment.paymentUrl && canOpen && !selectedPaymentExpiredOrFailed');
    expect(modalSource).toContain("t('pages.checkout.paymentRecoveryNextReconcileRequired')");
  });

  it('surfaces refund audit timestamps and customer guidance in the payment modal', () => {
    const source = readProfileSource();
    const paymentModal = readProfilePaymentModalSource();
    expect(paymentModal).toContain("t('pages.profile.paymentRefundedTitle')");
    expect(paymentModal).toContain("t('pages.profile.paymentRefundingTitle')");
    expect(paymentModal).toContain("t('pages.profile.paidAt')");
    expect(paymentModal).toContain('selectedPayment.refundedAt');
    expect(paymentModal).toContain('payment.refundedAt');
    expect(paymentModal).toContain('className="profile-payment-recovery" role="status" aria-live="polite"');
    expect(paymentModal).not.toContain('selectedPayment.refundReference');
    expect(paymentModal).not.toContain('payment.refundReference');
    expect(readProfileShellSource()).toContain('<ProfilePaymentModal');
  });

  it('keeps profile address and pet actions modularized outside the page shell', () => {
    const source = readProfileSource();
    const addressActions = readProfileAddressActionsSource();
    const petActions = readProfilePetActionsSource();

    expect(source).toContain('useProfileAddressActions({');
    expect(source).toContain('useProfilePetActions({');
    expect(source).toContain('handleSaveAddress');
    expect(source).toContain('handleSetDefault');
    expect(source).toContain('openAddressModal');
    expect(source).toContain('handleSavePet');
    expect(source).toContain('openPetModal');
    expect(source).not.toContain('const handleSaveAddress = async () => {');
    expect(source).not.toContain('const openPetModal = (pet?: PetProfile) => {');
    expect(addressActions).toContain('export const useProfileAddressActions');
    expect(addressActions).toContain('const handleSaveAddress = async () => {');
    expect(addressActions).toContain('const openAddressModal = (address?: UserAddress) => {');
    expect(addressActions).toContain('const handleSetDefault = async (id: number) => {');
    expect(addressActions).toContain('loadRegionData(language)');
    expect(petActions).toContain('export const useProfilePetActions');
    expect(petActions).toContain('const handleSavePet = async () => {');
    expect(petActions).toContain('const openPetModal = (pet?: PetProfile) => {');
    expect(petActions).toContain("birthday: values.birthday ? values.birthday.format('YYYY-MM-DD') : undefined");
  });

  it('keeps profile account and order actions modularized outside the page shell', () => {
    const source = readProfileSource();
    const accountActions = readProfileAccountActionsSource();
    const orderActions = readProfileOrderActionsSource();

    expect(source).toContain('useProfileAccountActions({');
    expect(source).toContain('useProfileOrderActions({');
    expect(source).toContain('handleEditProfile');
    expect(source).toContain('handleChangePassword');
    expect(source).toContain('handleViewOrder');
    expect(source).toContain('handleReorder');
    expect(source).toContain('openReturnModal');
    expect(source).not.toContain('const handleEditProfile = async () => {');
    expect(source).not.toContain('const handleViewOrder = async (order: OrderCustomer) => {');
    expect(source).not.toContain('const handleReorder = async () => {');
    expect(source).not.toContain('const handleReturnOrder = async () => {');
    expect(accountActions).toContain('export const useProfileAccountActions');
    expect(accountActions).toContain('const handleEditProfile = async () => {');
    expect(accountActions).toContain('const handleSendProfileEmailCode = async () => {');
    expect(accountActions).toContain('const handleChangePassword = async () => {');
    expect(accountActions).toContain('const openEditModal = () => {');
    expect(orderActions).toContain('export const useProfileOrderActions');
    expect(orderActions).toContain('const handleViewOrder = async (order: OrderCustomer) => {');
    expect(orderActions).toContain('const handleReorder = async () => {');
    expect(orderActions).toContain('const handleReturnOrder = async () => {');
    expect(orderActions).toContain('const handleTrackShipment = (trackingNumber?: string, carrierCode?: string, orderId?: number) => {');
  });




  it('keeps profile info panel and account editor modals modularized outside the page shell', () => {
    const source = readProfileSource();
    const infoPanel = readProfileInfoPanelSource();
    const accountModals = readProfileAccountModalsSource();

    const shell = readProfileShellSource();
    expect(source).toContain("from './profileShellPanels'");
    expect(source).toContain('<ProfileMainShell');
    expect(shell).toContain("from './profileAccountModals'");
    expect(shell).toContain('<ProfileInfoPanel');
    expect(shell).toContain('<ProfileAccountModals');
    expect(source).not.toContain('profile-health-panel');
    expect(source).not.toContain("title={t('pages.profile.editProfileTitle')}");
    expect(infoPanel).toContain('export const ProfileInfoPanel');
    expect(infoPanel).toContain('profile-health-panel');
    expect(accountModals).toContain('export const ProfileAccountModals');
    expect(accountModals).toContain("title={t('pages.profile.editProfileTitle')}");
    expect(accountModals).toContain('validateStrongPassword');
  });

  it('keeps profile order detail, return, and payment modals modularized outside the page shell', () => {
    const source = readProfileSource();
    const orderDetail = readProfileOrderDetailModalSource();
    const returnModals = readProfileReturnModalsSource();
    const paymentModal = readProfilePaymentModalSource();

    expect(readProfileShellSource()).toContain("from './profileOrderDetailModal'");
    expect(readProfileShellSource()).toContain("from './profileReturnModals'");
    expect(readProfileShellSource()).toContain("from './profilePaymentModal'");
    expect(readProfileShellSource()).toContain('<ProfileOrderDetailModal');
    expect(readProfileShellSource()).toContain('<ProfileReturnModals');
    expect(readProfileShellSource()).toContain('<ProfilePaymentModal');
    expect(source).not.toContain('className="profile-mobile-safe-modal profile-order-detail-modal"');
    expect(source).not.toContain('data-profile-payment-history-empty="true"');
    expect(source).not.toContain('className="profile-return-modal__preset"');
    expect(orderDetail).toContain('export const ProfileOrderDetailModal');
    expect(orderDetail).toContain('className="profile-mobile-safe-modal profile-order-detail-modal"');
    expect(orderDetail).toContain('handleReorder');
    expect(returnModals).toContain('export const ProfileReturnModals');
    expect(returnModals).toContain('className="profile-return-modal__preset"');
    expect(returnModals).toContain('SeventeenTrackWidget');
    expect(paymentModal).toContain('export const ProfilePaymentModal');
    expect(paymentModal).toContain('data-profile-payment-history-empty="true"');
    expect(paymentModal).toContain('navigateToCommercialPaymentUrl');
  });

  it('keeps profile addresses and pets panels modularized outside the page shell', () => {
    const source = readProfileSource();
    const addressesPanel = readProfileAddressesPanelSource();
    const petsPanel = readProfilePetsPanelSource();

    expect(readProfileShellSource()).toContain("from './profileAddressesPanel'");
    expect(readProfileShellSource()).toContain("from './profilePetsPanel'");
    expect(readProfileShellSource()).toContain('<ProfileAddressesPanel');
    expect(readProfileShellSource()).toContain('<ProfilePetsPanel');
    expect(readProfileShellSource()).toContain('handleDeletePet={handleDeletePet}');
    expect(source).not.toContain('data-profile-addresses-load-recovery="true"');
    expect(source).not.toContain('profile-address-card');
    expect(source).not.toContain('profile-pet-card');
    expect(addressesPanel).toContain('export const ProfileAddressesPanel');
    expect(addressesPanel).toContain('data-profile-addresses-load-recovery="true"');
    expect(addressesPanel).toContain('profile-address-card');
    expect(addressesPanel).toContain('handleSetDefault(address.id)');
    expect(petsPanel).toContain('export const ProfilePetsPanel');
    expect(petsPanel).toContain('profile-pet-card');
    expect(petsPanel).toContain("t('pages.profile.deletePetConfirm')");
    expect(petsPanel).toContain('handleDeletePet(pet.id)');
    expect(petsPanel).toContain('openPetModal(pet)');
  });

  it('keeps profile orders panel modularized outside the page shell', () => {
    const source = readProfileSource();
    const panel = readProfileOrdersPanelSource();

    const shell = readProfileShellSource();
    expect(source).toContain("from './profileShellPanels'");
    expect(source).toContain('<ProfileMainShell');
    expect(shell).toContain("from './profileOrdersPanel'");
    expect(shell).toContain('<ProfileOrdersPanel');
    expect(readProfileOrdersPanelSource()).toContain('export const ProfileOrdersPanel');
    expect(shell).toContain('getOrderActionHint={getOrderActionHint}');
    expect(source).not.toContain('data-profile-orders-load-recovery="true"');
    expect(source).not.toContain('className="profile-order-card"');
    expect(panel).toContain('export const ProfileOrdersPanel');
    expect(panel).toContain('data-profile-orders-load-recovery="true"');
    expect(panel).toContain('className="profile-order-card"');
    expect(panel).toContain('disabled={ordersStale} onClick={() => openReturnModal(order)}');
    expect(panel).toContain('handleContinuePayment(order)');
  });

  it('keeps a commercial multi-path guest auth gate instead of hard-redirect-only login', () => {
    const source = readProfileSource();
    const shell = readProfileShellSource();
    const css = readProfileCss();
    expect(shell).toContain('profile-page__authGate');
    expect(shell).toContain('pages.profile.authGateTitle');
    expect(shell).toContain("buildLoginUrl('/profile')");
    expect(shell).toContain("navigate('/register?redirect=%2Fprofile')");
    expect(shell).toContain("navigate('/track-order')");
    expect(source).not.toContain("message.warning(profileLocalizationRef.current.t('messages.loginRequired'))");
    expect(css).toContain('Commercial guest profile auth gate multi-path conversion');
    expect(css).toMatch(/\.profile-page__authGate \.page-feedback__actions \.ant-btn[\s\S]*?min-height:\s*44px/);
  });

  it('paginates customer order history with load-more and total counts', () => {
    const source = readProfileSource();
    const session = readProfileSessionDataSource();
    const shell = readProfileShellSource();
    const panel = readProfileOrdersPanelSource();

    expect(session).toContain('orderApi.getMinePage');
    expect(session).toContain('const loadMoreOrders = useCallback(async () => {');
    expect(source).toContain('const [ordersTotal, setOrdersTotal] = useState(0);');
    expect(source).toContain('const [hasMoreOrders, setHasMoreOrders] = useState(false);');
    expect(source).toContain('const [loadingMoreOrders, setLoadingMoreOrders] = useState(false);');
    expect(shell).toContain('Math.max(ordersTotal ?? 0, orders.length)');
    expect(shell).toContain('loadMoreOrders={loadMoreOrders}');
    expect(panel).toContain('data-profile-orders-load-more="true"');
    expect(panel).toContain("t('pages.notifications.loadMore', { defaultValue: 'Load more' })");
  });

  it('hydrates deep-linked and payment-return orders beyond page 1 and syncs coupons on cancellation', () => {
    const source = readProfileSource();
    const session = readProfileSessionDataSource();
    const paymentReturn = readProfilePaymentReturnSource();
    const orderActions = readProfileOrderActionsSource();

    expect(session).toContain('const hydrateOrderByOrderNo = useCallback');
    expect(session).toContain('orderApi.getMineByOrderNo(normalizedOrderNo');
    expect(source).toContain('hydrateOrderByOrderNo(paymentReturnOrderNo)');
    expect(paymentReturn).toContain('hydrateOrderByOrderNo(paymentReturnOrderNo)');
    expect(orderActions).toContain("dispatchDomEvent('shop:coupons-updated')");
  });

  it('hides expired open-payment footer CTA, uses safe timestamps, and clears profile PII on cross-tab auth changes', () => {
    const paymentModal = readProfilePaymentModalSource();
    const session = readProfileSessionDataSource();

    expect(paymentModal).toContain('canOpen && !selectedPaymentRecovery.isExpired && !selectedPaymentExpiredOrFailed');
    expect(paymentModal).toContain("import { formatSafeDateTime } from '../utils/dateFormat';");
    expect(paymentModal).toContain("formatSafeDateTime(selectedPayment.expiresAt, dateLocale, '-')");
    expect(paymentModal).toContain("formatSafeDateTime(selectedPayment.paidAt, dateLocale, '-')");
    expect(paymentModal).toContain("formatSafeDateTime(selectedPayment.refundedAt, dateLocale, '-')");
    expect(paymentModal).not.toMatch(/new Date\([^)]*\)\.toLocaleString/);

    expect(session).toContain('AUTH_SESSION_CHANGED_EVENT');
    expect(session).toContain('AUTH_SESSION_STORAGE_KEYS');
    expect(session).toContain('window.addEventListener(AUTH_SESSION_CHANGED_EVENT, handleAuthSessionChanged);');
    expect(session).toContain("window.addEventListener('storage', handleStorageChanged);");
    expect(session).toContain('clearProfileSessionState();');
  });

  it('keeps profile overview username high-contrast white on dark hero, adds /coupons quick-link, and compacts desktop hero', () => {
    const css = readProfileCss();
    const shell = readProfileShellSource();

    // P0 #4: username title on dark green hero must target .profile-overview__copy .profile-page__title in white
    expect(css).toMatch(/\.profile-overview__copy \.profile-page__title\s*\{[\s\S]*?color:\s*#ffffff;[\s\S]*?margin:\s*0;[\s\S]*?font-size:\s*32px;/);
    expect(css).not.toMatch(/\.profile-overview__copy h1\.profile-page__title\s*\{[\s\S]*?color:\s*#173f2b/);
    expect(css).not.toContain('.profile-overview__copy h2.profile-page__title');

    // P1 #8-profile-link: direct /coupons quick-link from Profile overview
    expect(shell).toContain('data-profile-coupons-link="true"');
    expect(shell).toContain("onClick={() => navigate('/coupons')}");
    expect(shell).toContain('profile-overview__couponsBtn');

    // P1 #10: desktop compact hero & action center above the 900px fold
    expect(css).toContain('Round 2 SF-3: Compact desktop Profile hero');
    expect(css).toMatch(/@media \(min-width:\s*781px\)[\s\S]*?\.profile-overview\s*\{[\s\S]*?padding:\s*14px 20px;/);
    expect(css).toMatch(/@media \(min-width:\s*781px\)[\s\S]*?\.profile-action-center__card\s*\{[\s\S]*?min-height:\s*48px;/);
  });

  it('fixes clear-filter orderSearchText reset, adds PasswordStrengthMeter, privacy/export/deactivate controls, post-purchase modals, and SkeletonLoader', () => {
    const ordersPanel = readProfileOrdersPanelSource();
    const accountModals = readProfileAccountModalsSource();
    const infoPanel = readProfileInfoPanelSource();
    const orderDetail = readProfileOrderDetailModalSource();
    const returnModals = readProfileReturnModalsSource();
    const shell = readProfileShellSource();
    const source = readProfileSource();

    expect(ordersPanel).toMatch(/key:\s*'clear-filter'[\s\S]*?setOrderStatusFilter\('all'\);[\s\S]*?setOrderSearchText\(''\);/);
    expect(accountModals).toContain('<PasswordStrengthMeter id="profile-change-password-strength"');
    expect(infoPanel).toContain('data-profile-privacy-security="true"');
    expect(infoPanel).toContain('userApi.exportMyData');
    expect(infoPanel).toContain('userApi.deactivateAccount');
    expect(shell).toContain('<SkeletonLoader');
    expect(shell).not.toContain('<span className="profile-page__spinner"');
    expect(source).toContain('orderApi.cancelOrder');
    expect(source).toContain('orderApi.updateShippingAddress');
    expect(source).toContain('orderApi.uploadReturnImage');
    expect(source).toContain('orderApi.requestReturn');
    expect(source).toContain('orderApi.updateInvoice');
    expect(orderDetail).toContain("t('pages.orderTracking.returnRejectionReason')");
    expect(orderDetail).toContain("t('pages.orderTracking.refundedAmountLabel')");
    expect(returnModals).toContain('data-profile-return-photos="true"');
    expect(returnModals).toContain('data-profile-return-items="true"');
    expect(returnModals).toContain("t('pages.orderTracking.cancelManualRefundHint')");
    expect(returnModals).toContain("t('pages.orderTracking.editShippingAddressTitle')");
    expect(infoPanel).toContain('clearStoredAuthSession()');
    expect(infoPanel).not.toContain('clearStoredAuthCredentials()');
    expect(orderDetail).toContain('<ReturnEvidenceImage');
    expect(returnModals).toContain('<ReturnEvidenceImage');
    expect(returnModals).toContain('accept="image/jpeg,image/png,image/gif"');
    expect(returnModals).not.toContain('image/webp');
    expect(returnModals).toContain("t('pages.profile.returnQtyAria'");
    expect(source).toContain('<ReorderSummaryModal');
    const reorderModalSource = fs.readFileSync(path.resolve(__dirname, '../components/ReorderSummaryModal.tsx'), 'utf8');
    expect(reorderModalSource).toContain("t('pages.profile.reorderSummaryTitle')");
    expect(reorderModalSource).toContain("t('pages.profile.reorderGoToCart')");
    expect(readProfileOrderActionsSource()).toContain('orderApi.reorder(');
  });

  it('refreshes Profile rewards after order mutations/errors, renders redeemed voucher card, and localizes refresh/points', () => {
    const source = readProfileSource();
    const rewardsPanel = fs.readFileSync(path.resolve(__dirname, 'profileRewardsPanel.tsx'), 'utf8');
    const orderActions = readProfileOrderActionsSource();

    expect(source).toContain('LOYALTY_UPDATED_EVENT');
    expect(source).toContain('loyaltyLoadedForUserRef.current = null;');
    expect(source).toContain('window.addEventListener(LOYALTY_UPDATED_EVENT, handleLoyaltyUpdated);');
    expect(orderActions).toContain("const LOYALTY_UPDATED_EVENT = 'shop:loyalty-updated';");
    expect(orderActions).toContain('dispatchDomEvent(LOYALTY_UPDATED_EVENT);');
    expect(rewardsPanel).toContain("t('pages.profile.rewardsRefresh')");
    expect(rewardsPanel).toContain("t('pages.profile.pointsWithUnit'");
    expect(rewardsPanel).not.toContain('} pts');
    expect(rewardsPanel).toContain('data-profile-redeemed-voucher="true"');
    expect(rewardsPanel).toContain("t('pages.profile.redeemedVoucherTitle')");
    expect(rewardsPanel).toContain("t('pages.profile.redeemedVoucherCopy')");
    expect(rewardsPanel).toContain("t('pages.profile.redeemedVoucherUseCart')");
    expect(rewardsPanel).toContain("t('pages.profile.redeemedVoucherUseCheckout')");
  });

  it('guards Profile loyalty redemption with a synchronous ref lock + idempotencyKey and keeps mobile tablist parity', () => {
    const source = readProfileSource();
    const shell = readProfileShellSource();

    expect(source).toContain('const redeemingRewardCodeRef = useRef<string | null>(null);');
    expect(source).toContain('redeemingRewardCodeRef.current = normalizedCode;');
    expect(source).toContain('loyaltyApi.redeemReward(normalizedCode, { idempotencyKey })');

    const mobileEntryStart = shell.indexOf('className="profile-mobile-entry"');
    const desktopTabsStart = shell.indexOf('className="profile-tabs"');
    expect(mobileEntryStart).toBeGreaterThan(-1);
    expect(desktopTabsStart).toBeGreaterThan(mobileEntryStart);
    const mobileEntrySource = shell.slice(mobileEntryStart, desktopTabsStart);

    expect(mobileEntrySource).toContain('aria-controls="profile-panel-orders"');
    expect(mobileEntrySource).toContain('aria-controls="profile-panel-addresses"');
    expect(mobileEntrySource).toContain('aria-controls="profile-panel-info"');
    expect(mobileEntrySource).toContain('aria-controls="profile-panel-pets"');
    expect(mobileEntrySource).toContain('aria-controls="profile-panel-rewards"');
    expect(mobileEntrySource).toContain("t('pages.profile.orders', { count: Math.max(ordersTotal ?? 0, orders.length) })");
  });

  it('targets .shop-modal__body for address-modal scroll reset and keeps Profile.css free of dead .ant-modal* selectors', () => {
    const source = readProfileSource();
    const css = readProfileCss();

    expect(source).toContain("document.querySelector('.profile-address-modal .shop-modal__body')?.scrollTo");
    expect(source).not.toContain('.profile-address-modal .ant-modal-body');
    expect(css).not.toContain('.ant-modal');
  });

});
