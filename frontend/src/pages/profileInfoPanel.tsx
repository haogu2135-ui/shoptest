import React, { useState } from 'react';
import { ShopIcon, SI } from '../components/ShopIcon';
import type { UserAddress, UserProfile, PetProfile } from '../types';
import { clearStoredAuthCredentials, userApi } from '../api';
import ShopAlert from '../components/ShopAlert';
import ShopButton from '../components/ShopButton';
import ShopInput, { ShopPasswordInput } from '../components/ShopInput';
import ShopModal from '../components/ShopModal';
import ShopProgress from '../components/ShopProgress';
import ShopTag from '../components/ShopTag';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { getApiErrorMessage } from '../utils/apiError';
import { getLocalStorageItem } from '../utils/safeStorage';

type ProfileInfoPanelProps = {
  accountHealthScore: number;
  addresses: UserAddress[];
  defaultAddressReady: boolean;
  emailCodeEnabled?: boolean;
  language?: string;
  navigate?: (path: string, options?: { replace?: boolean }) => void;
  openEditModal: () => void;
  petProfiles: PetProfile[];
  setPasswordModalVisible: (visible: boolean) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
  user: UserProfile;
};

/**
 * Commercial profile info tab:
 * account health score, identity summary, and security/privacy entry actions.
 */
export const ProfileInfoPanel: React.FC<ProfileInfoPanelProps> = ({
  accountHealthScore,
  addresses,
  defaultAddressReady,
  emailCodeEnabled = false,
  language = 'en',
  navigate,
  openEditModal,
  petProfiles,
  setPasswordModalVisible,
  t,
  user,
}) => {
  const resolvedLanguage: 'en' | 'zh' | 'es' = language === 'zh' ? 'zh' : language === 'es' ? 'es' : 'en';
  const [exportingData, setExportingData] = useState(false);
  const [deactivateModalOpen, setDeactivateModalOpen] = useState(false);
  const [deactivatePassword, setDeactivatePassword] = useState('');
  const [deactivateEmailCode, setDeactivateEmailCode] = useState('');
  const [sendingDeactivateCode, setSendingDeactivateCode] = useState(false);
  const [deactivating, setDeactivating] = useState(false);
  const [deactivateError, setDeactivateError] = useState('');

  const handleExportMyData = async () => {
    if (exportingData) return;
    setExportingData(true);
    try {
      const response = await userApi.exportMyData();
      const jsonContent = JSON.stringify(response.data ?? {}, null, 2);
      if (typeof document !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        const blob = new Blob([jsonContent], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `account-data-${user.username || user.id || 'export'}.json`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
      }
      announceAccessibleMessage(t('pages.profile.exportMyDataSuccess'), 'success');
    } catch (err: unknown) {
      announceAccessibleMessage(getApiErrorMessage(err, t('common.loadFailedRetry'), resolvedLanguage), 'error');
    } finally {
      setExportingData(false);
    }
  };

  const handleSendDeactivateCode = async () => {
    if (sendingDeactivateCode || !user.email) return;
    setSendingDeactivateCode(true);
    setDeactivateError('');
    try {
      await userApi.sendEmailLoginCode(user.email);
      announceAccessibleMessage(t('pages.auth.emailCodeSentTo', { email: user.email }), 'success');
    } catch (err: unknown) {
      const msg = getApiErrorMessage(err, t('pages.auth.emailCodeSendFailed'), resolvedLanguage);
      setDeactivateError(msg);
      announceAccessibleMessage(msg, 'error');
    } finally {
      setSendingDeactivateCode(false);
    }
  };

  const handleConfirmDeactivate = async () => {
    if (deactivating) return;
    const trimmedPassword = deactivatePassword.trim();
    const trimmedCode = deactivateEmailCode.replace(/\D+/g, '').slice(0, 6);
    if (!trimmedPassword && trimmedCode.length !== 6) return;
    setDeactivating(true);
    setDeactivateError('');
    try {
      await userApi.deactivateAccount({
        ...(trimmedPassword ? { currentPassword: deactivatePassword } : {}),
        ...(trimmedCode.length === 6 ? { emailCode: trimmedCode } : {}),
        refreshToken: getLocalStorageItem('refreshToken') || null,
      });
      clearStoredAuthCredentials();
      setDeactivateModalOpen(false);
      setDeactivatePassword('');
      setDeactivateEmailCode('');
      announceAccessibleMessage(t('pages.profile.deactivateSuccess'), 'success');
      navigate?.('/login', { replace: true });
    } catch (err: unknown) {
      const msg = getApiErrorMessage(err, t('messages.operationFailed'), resolvedLanguage);
      setDeactivateError(msg);
      announceAccessibleMessage(msg, 'error');
    } finally {
      setDeactivating(false);
    }
  };

  const canConfirmDeactivate = Boolean(deactivatePassword.trim()) || deactivateEmailCode.replace(/\D+/g, '').length === 6;

  return (
              <section className="profile-section-card">
                <div className="profile-health-panel">
                  <div>
                    <span className="profile-page__text profile-page__text--strong">{t('pages.profile.accountHealthTitle')}</span>
                    <span className="profile-page__text profile-page__text--secondary">{t('pages.profile.accountHealthText')}</span>
                  </div>
                  <ShopProgress type="circle" percent={accountHealthScore} size={72} strokeColor="#124734" />
                  <div className="profile-health-panel__chips">
                    <ShopTag color={user.email ? 'green' : 'gold'}>{t('pages.profile.accountHealthEmail')}</ShopTag>
                    <ShopTag color={user.phone ? 'green' : 'gold'}>{t('pages.profile.accountHealthPhone')}</ShopTag>
                    <ShopTag color={defaultAddressReady ? 'green' : 'gold'}>{t('pages.profile.accountHealthDefaultAddress')}</ShopTag>
                    <ShopTag color={petProfiles.length > 0 ? 'green' : 'gold'}>{t('pages.profile.accountHealthPet')}</ShopTag>
                  </div>
                </div>
                <dl className="profile-page__descList">
                  <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('pages.profile.username')}</dt>
                <dd className="profile-page__descValue">{user.username}</dd>
              </div>
                  <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('pages.profile.email')}</dt>
                <dd className="profile-page__descValue">{user.email || t('common.unset')}</dd>
              </div>
                  <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('pages.profile.phone')}</dt>
                <dd className="profile-page__descValue">{user.phone || t('common.unset')}</dd>
              </div>
                  <div className="profile-page__descRow">
                <dt className="profile-page__descLabel">{t('pages.profile.defaultAddress')}</dt>
                <dd className="profile-page__descValue">{addresses.find((item) => item.isDefault)?.address || t('common.unset')}</dd>
              </div>
                </dl>
                <div className="profile-info-actions">
                  <ShopButton icon={<ShopIcon path={SI.edit} />} onClick={openEditModal}>{t('pages.profile.editProfile')}</ShopButton>
                  <ShopButton icon={<ShopIcon path={SI.lock} />} onClick={() => setPasswordModalVisible(true)}>{t('pages.profile.changePassword')}</ShopButton>
                </div>

                <div className="profile-privacy-section" data-profile-privacy-security="true">
                  <div className="profile-privacy-section__header">
                    <h3 className="profile-page__title profile-privacy-section__title">{t('pages.profile.privacySecurityTitle')}</h3>
                    <span className="profile-page__text profile-page__text--secondary">{t('pages.profile.exportMyDataDesc')}</span>
                  </div>
                  <div className="profile-privacy-section__actions">
                    <ShopButton
                      icon={<ShopIcon path={SI.fileSearch} />}
                      loading={exportingData}
                      disabled={exportingData}
                      data-profile-export-data="true"
                      onClick={() => { void handleExportMyData(); }}
                    >
                      {t('pages.profile.exportMyData')}
                    </ShopButton>
                    <ShopButton
                      danger
                      icon={<ShopIcon path={SI.delete} />}
                      data-profile-deactivate-trigger="true"
                      onClick={() => {
                        setDeactivateError('');
                        setDeactivatePassword('');
                        setDeactivateEmailCode('');
                        setDeactivateModalOpen(true);
                      }}
                    >
                      {t('pages.profile.deactivateAccount')}
                    </ShopButton>
                  </div>
                </div>

                <ShopModal
                  title={t('pages.profile.deactivateAccountTitle')}
                  open={deactivateModalOpen}
                  onClose={() => { if (!deactivating) setDeactivateModalOpen(false); }}
                  className="profile-mobile-safe-modal"
                  footer={(
                    <div className="profile-privacy-modal__footer">
                      <ShopButton onClick={() => setDeactivateModalOpen(false)} disabled={deactivating}>
                        {t('common.cancel')}
                      </ShopButton>
                      <ShopButton
                        type="primary"
                        danger
                        loading={deactivating}
                        disabled={deactivating || !canConfirmDeactivate}
                        data-profile-deactivate-confirm="true"
                        onClick={() => { void handleConfirmDeactivate(); }}
                      >
                        {t('pages.profile.deactivateConfirmBtn')}
                      </ShopButton>
                    </div>
                  )}
                >
                  <div className="profile-privacy-modal__body">
                    <ShopAlert
                      type="warning"
                      showIcon
                      message={t('pages.profile.deactivateAccountWarning')}
                    />
                    {deactivateError ? (
                      <ShopAlert type="error" showIcon role="alert" message={deactivateError} />
                    ) : null}
                    <ShopPasswordInput
                      value={deactivatePassword}
                      onChange={(event) => setDeactivatePassword(event.target.value)}
                      autoComplete="current-password"
                      placeholder={t('pages.profile.deactivatePasswordPlaceholder')}
                      aria-label={t('pages.profile.deactivatePasswordPlaceholder')}
                    />
                    {emailCodeEnabled ? (
                      <ShopInput
                        value={deactivateEmailCode}
                        onChange={(event) => setDeactivateEmailCode(event.target.value.replace(/\D+/g, '').slice(0, 6))}
                        maxLength={6}
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        placeholder={t('pages.profile.deactivateEmailCodePlaceholder')}
                        aria-label={t('pages.profile.deactivateEmailCodePlaceholder')}
                        addonAfter={user.email ? (
                          <ShopButton
                            type="link"
                            size="small"
                            loading={sendingDeactivateCode}
                            disabled={deactivating || sendingDeactivateCode}
                            onClick={() => { void handleSendDeactivateCode(); }}
                          >
                            {t('pages.auth.sendCode')}
                          </ShopButton>
                        ) : undefined}
                      />
                    ) : null}
                  </div>
                </ShopModal>
              </section>
  );
};

export default ProfileInfoPanel;
