import fs from 'fs';
import path from 'path';

const readPageSource = () => [
  fs.readFileSync(path.resolve(__dirname, 'ForgotPassword.tsx'), 'utf8'),
  fs.readFileSync(path.resolve(__dirname, 'forgotPasswordHelpers.ts'), 'utf8'),
  fs.readFileSync(path.resolve(__dirname, 'forgotPasswordPanels.tsx'), 'utf8'),
].join('\n');
const readPageOnly = () => fs.readFileSync(path.resolve(__dirname, 'ForgotPassword.tsx'), 'utf8');
const readLoginPageSource = () => [
  fs.readFileSync(path.resolve(__dirname, 'Login.tsx'), 'utf8'),
  fs.readFileSync(path.resolve(__dirname, 'loginHelpers.ts'), 'utf8'),
  fs.readFileSync(path.resolve(__dirname, 'loginPanels.tsx'), 'utf8'),
].join('\n');
const readLoginCss = () => fs.readFileSync(path.resolve(__dirname, 'Login.css'), 'utf8');

describe('ForgotPassword responsive reset guide', () => {
  it('uses the shared strong password policy for reset passwords', () => {
    const source = readPageSource();

    expect(source).toContain("from '../utils/passwordPolicy'");
    expect(source).toContain('STRONG_PASSWORD_MIN_LENGTH');
    expect(source).toContain('STRONG_PASSWORD_MAX_LENGTH');
    expect(source).toContain('isCommonPassword(value)');
    expect(source).toContain('hasRequiredPasswordClasses(value)');
    expect(source).toContain("t('pages.auth.passwordCommon')");
  });

  it('renders the reset guide labels as dedicated guide items', () => {
    const source = readPageSource();

    expect(source).toContain('className="shopee-login-reset-guide"');
    expect(source).toContain('className="shopee-login-reset-guide__item"');
    expect(source).toContain("t('pages.auth.resetGuideEmail')");
    expect(source).toContain("t('pages.auth.resetGuideVerify')");
    expect(source).toContain("t('pages.auth.resetGuideLogin')");
  });

  it('keeps 320px reset-guide labels unclamped and stacked', () => {
    const css = readLoginCss();
    const f2759Css = css.match(/\/\* F2759:[\s\S]*$/)?.[0] ?? '';

    expect(f2759Css).toContain('@media (max-width: 430px)');
    expect(f2759Css).toContain('.shopee-login-card--reset .shopee-login-reset-guide__item span');
    expect(f2759Css).toContain('display: block;');
    expect(f2759Css).toContain('overflow: visible;');
    expect(f2759Css).toContain('white-space: normal;');
    expect(f2759Css).toContain('-webkit-line-clamp: unset;');
    expect(f2759Css).toContain('@media (max-width: 380px)');
    expect(f2759Css).toContain('grid-template-columns: 1fr;');
    expect(f2759Css).toContain('grid-template-columns: auto minmax(0, 1fr);');
  });

  it('keeps email-code length and reset login normalization aligned with auth validation', () => {
    const loginSource = readLoginPageSource();
    const forgotPasswordSource = readPageSource();

    expect(loginSource).toContain("export const normalizeEmailCode = (value: unknown) => String(value || '').replace(/\\D+/g, '').slice(0, 6);");
    expect(forgotPasswordSource).toContain("export const normalizeEmailCode = (value: unknown) => String(value || '').replace(/\\D+/g, '').slice(0, 6);");
    expect(loginSource).toMatch(/t\('pages\.auth\.verificationCode'\)[\s\S]*?maxLength=\{6\}/);
    expect(forgotPasswordSource).toMatch(/name="code"[\s\S]*?placeholder=\{t\('pages\.auth\.verificationCode'\)\}[\s\S]*?maxLength=\{6\}/);
    expect(forgotPasswordSource).toContain('const normalizedLogin = normalizePasswordLogin(values.login);');
    expect(forgotPasswordSource).toContain('login: normalizedLogin,');
    expect(forgotPasswordSource).not.toContain('login: values.login');
    expect(loginSource).not.toContain('maxLength={12}');
    expect(forgotPasswordSource).not.toContain('maxLength={12}');
  });

  it('guards reset-code send and submit with synchronous refs', () => {
    const source = readPageSource();

    expect(source).toContain('const resetCodeSendingRef = useRef(false);');
    expect(source).toContain('const resetSubmittingRef = useRef(false);');
    expect(source).toContain('if (resetCodeSendingRef.current) return;');
    expect(source).toContain('resetCodeSendingRef.current = true;');
    expect(source).toContain('resetCodeSendingRef.current = false;');
    expect(source).toContain('if (resetSubmittingRef.current) return;');
    expect(source).toContain('resetSubmittingRef.current = true;');
    expect(source).toContain('resetSubmittingRef.current = false;');
    expect(source).toMatch(/<ShopButton type="primary" htmlType="submit"[\s\S]{0,160}loading={loading} disabled={loading \|\| codeSending \|\| !emailCodeEnabled}/);
  });

  it('suppresses reset-code and password-reset effects after unmount', () => {
    const source = readPageOnly();

    expect(source).toContain('const mountedRef = useRef(true);');
    expect(source).toContain('mountedRef.current = false;');
    expect(source).toContain('if (!mountedRef.current) return;');
    expect(source).toContain('if (resetCodeSendingRef.current) return;');
    expect(source).toContain('if (resetSubmittingRef.current) return;');
    expect(source).toContain('if (mountedRef.current) setCodeSending(false);');
    expect(source).toContain('if (mountedRef.current) setLoading(false);');
    expect(source).toContain('if (!mountedRef.current) return;');
  });

  it('keeps reset-code action labels aligned with the visible countdown state', () => {
    const source = readPageSource();
    const css = readLoginCss();

    expect(source).toContain('const resetCodeActionText = codeSending');
    expect(source).toContain("t('pages.auth.emailCodeSending')");
    expect(source).toContain("t('pages.auth.resendIn', { seconds: sendCodeCountdown })");
    expect(source).toContain("t('pages.auth.sendCode')");
    expect(source).toContain('const resetSendCodeActionLabel = `${resetPageLabel}: ${resetCodeActionText}`;');
    expect(source).toContain('aria-label={resetSendCodeActionLabel}');
    expect(source).toContain('title={resetSendCodeActionLabel}');

    expect(css).toContain('/* Mobile auth closure: code resend controls stack before they squeeze input copy. */');
    expect(css).toContain('.shopee-login-form__field--code .shopee-login-codeButton');
    expect(css).toContain('white-space: normal !important;');
  });


  it('keeps multi-path recovery when email verification codes are offline', () => {
    const source = readPageSource();
    const css = readLoginCss();
    expect(source).toContain('const resetUnavailable = !emailCodeEnabled && !appConfigLoading');
    expect(source).toContain('data-forgot-password-unavailable="true"');
    expect(source).toContain("t('pages.auth.resetUnavailableTitle')");
    expect(source).toContain("t('pages.auth.resetUnavailableText')");
    expect(source).toContain("t('pages.auth.backToPasswordLogin')");
    expect(source).toContain('navigate(loginUrl)');
    expect(source).toContain('buildLoginUrl(postResetRedirect)');
    expect(source).toContain("navigate('/track-order')");
    expect(source).toContain("dispatchDomEvent('shop:open-support')");
    expect(css).toContain('.shopee-login-resetUnavailable');
    expect(css).toMatch(/shopee-login-resetUnavailable__actions[\s\S]*?min-height:\s*44px/);
  });

});

describe('ForgotPassword modularization', () => {
  it('keeps forgot-password helpers and panels modularized outside the page shell', () => {
    const page = readPageOnly();
    const helpers = fs.readFileSync(path.resolve(__dirname, 'forgotPasswordHelpers.ts'), 'utf8');
    const panels = fs.readFileSync(path.resolve(__dirname, 'forgotPasswordPanels.tsx'), 'utf8');
    expect(page).toContain("from './forgotPasswordHelpers'");
    expect(page).toContain("from './forgotPasswordPanels'");
    expect(page).toContain('<ForgotPasswordMainPanels');
    expect(page).toContain('buildForgotPasswordActionLabels({');
    expect(page).toContain('buildForgotPasswordPanelProps({');
    expect(page).not.toContain('const resetPageLabel =');
    expect(page).not.toContain('shopee-login-subtitle--h1');
    expect(helpers).toContain('export const buildForgotPasswordActionLabels');
    expect(helpers).toContain('export const buildForgotPasswordPanelProps');
    expect(helpers).toContain('export const scrollFirstForgotPasswordErrorIntoView');
    expect(helpers).toContain('export const normalizePasswordLogin');
    expect(panels).toContain('export const ForgotPasswordMainPanels');
    expect(panels).toContain('shopee-login-subtitle--h1');
    expect(panels).toContain('data-forgot-password-unavailable');
    expect(panels).toContain('data-forgot-password-unavailable-actions');
  });

  it('keeps visible labels on all five forgot-password fields and wires PasswordStrengthMeter', () => {
    const panels = fs.readFileSync(path.resolve(__dirname, 'forgotPasswordPanels.tsx'), 'utf8');
    const labelledFields: Array<[string, string]> = [
      ['login', "label={t('pages.auth.username')}"],
      ['email', "label={t('pages.auth.email')}"],
      ['code', "label={t('pages.auth.verificationCode')}"],
      ['newPassword', "label={t('pages.auth.newPassword')}"],
      ['confirmPassword', "label={t('pages.auth.confirmPassword')}"],
    ];

    labelledFields.forEach(([name, label]) => {
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      expect(panels).toMatch(new RegExp(`<Form\\.Item[\\s\\S]{0,160}name="${name}"[\\s\\S]{0,160}${escaped}`));
    });
    expect(panels).toContain('<PasswordStrengthMeter id="forgot-password-strength" password={newPasswordValue} />');
    expect(panels).toContain('aria-describedby="forgot-password-strength"');
  });

  it('surfaces backend API errors via getApiErrorMessage, normalizes email on blur, and caps confirmPassword length', () => {
    const page = readPageOnly();
    const panels = fs.readFileSync(path.resolve(__dirname, 'forgotPasswordPanels.tsx'), 'utf8');
    expect(page).toContain("import { getApiErrorMessage } from '../utils/apiError';");
    expect(page).toContain("getApiErrorMessage(error, t('pages.auth.resetFailed'), language)");
    expect(panels).toContain("onBlur={(event) => form.setFieldValue('email', normalizeEmail(event.target.value))}");
    expect((panels.match(/maxLength=\{STRONG_PASSWORD_MAX_LENGTH\}/g) || []).length).toBe(2);
  });
});
