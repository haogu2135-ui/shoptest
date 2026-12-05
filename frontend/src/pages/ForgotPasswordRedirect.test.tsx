import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { userApi } from '../api';
import ForgotPassword from './ForgotPassword';

let mockEmailCodeEnabled = true;

jest.setTimeout(15000);

jest.mock('../api', () => ({
  userApi: {
    forgotPassword: jest.fn(),
    sendPasswordResetCode: jest.fn(),
  },
}));

jest.mock('../hooks/useAppConfig', () => ({
  useAppConfig: () => ({
    config: { emailCodeEnabled: mockEmailCodeEnabled },
    loading: false,
  }),
}));

jest.mock('../hooks/usePageTitle', () => ({
  usePageTitle: () => undefined,
}));

jest.mock('../hooks/useDocumentMeta', () => ({
  useDocumentMeta: () => undefined,
}));

jest.mock('../utils/accessibleMessage', () => ({
  announceAccessibleMessage: jest.fn(),
}));

jest.mock('../i18n', () => ({
  useLanguage: () => ({
    language: 'en',
    t: (key: string) => {
      const labels: Record<string, string> = {
        'common.brand': 'ShopMX',
        'common.siteDescription': 'Pet supplies',
        'common.siteTitle': 'ShopMX',
        'nav.coupons': 'Coupons',
        'nav.support': 'Support',
        'nav.trackOrder': 'Track order',
        'pages.auth.backToLogin': 'Back to login',
        'pages.auth.backToPasswordLogin': 'Back to password login',
        'pages.auth.capsLockWarning': 'Caps Lock is on',
        'pages.auth.confirmPassword': 'Confirm password',
        'pages.auth.confirmRequired': 'Confirm password',
        'pages.auth.email': 'Email',
        'pages.auth.emailCodeLength': 'Enter 6 digits',
        'pages.auth.emailCodeRequired': 'Verification code required',
        'pages.auth.emailCodeSending': 'Sending',
        'pages.auth.emailInvalid': 'Invalid email',
        'pages.auth.emailRequired': 'Email required',
        'pages.auth.hidePassword': 'Hide password',
        'pages.auth.newPassword': 'New password',
        'pages.auth.newPasswordRequired': 'New password required',
        'pages.auth.passwordCommon': 'Too common',
        'pages.auth.passwordMin': 'Min 12 chars',
        'pages.auth.passwordMismatch': 'Mismatch',
        'pages.auth.passwordPattern': 'Stronger password required',
        'pages.auth.resetFailed': 'Reset failed',
        'pages.auth.resetGuideEmail': 'Enter email',
        'pages.auth.resetGuideLogin': 'Log in',
        'pages.auth.resetGuideTitle': 'Reset guide',
        'pages.auth.resetGuideVerify': 'Verify code',
        'pages.auth.resetPassword': 'Reset password',
        'pages.auth.resetPasswordTitle': 'Reset password',
        'pages.auth.resetSuccess': 'Password reset',
        'pages.auth.resetUnavailableText': 'Unavailable',
        'pages.auth.resetUnavailableTitle': 'Reset unavailable',
        'pages.auth.sendCode': 'Send code',
        'pages.auth.showPassword': 'Show password',
        'pages.auth.username': 'Username',
        'pages.auth.usernameRequired': 'Username required',
        'pages.auth.verificationCode': 'Verification code',
        'pages.cart.browse': 'Browse products',
      };
      return labels[key] || key;
    },
  }),
}));

const LoginProbe: React.FC = () => {
  const location = useLocation();
  return <div data-testid="login-target">{`${location.pathname}${location.search}`}</div>;
};

describe('ForgotPassword ?redirect= preservation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockEmailCodeEnabled = true;
  });

  it('preserves safe ?redirect= on Back-to-login link and after successful password reset', async () => {
    (userApi.forgotPassword as jest.Mock).mockResolvedValueOnce({ data: {} });

    render(
      <MemoryRouter initialEntries={['/forgot-password?redirect=%2Fcheckout']}>
        <Routes>
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/login" element={<LoginProbe />} />
        </Routes>
      </MemoryRouter>,
    );

    const backLink = screen.getByRole('link', { name: 'Back to login' });
    expect(backLink).toHaveAttribute('href', '/login?redirect=%2Fcheckout');

    fireEvent.change(screen.getByLabelText('Reset password: Username'), { target: { value: 'petlover' } });
    fireEvent.change(screen.getByLabelText('Reset password: Email'), { target: { value: 'pet@example.com' } });
    fireEvent.change(screen.getByLabelText('Reset password: Verification code'), { target: { value: '123456' } });
    fireEvent.change(screen.getByLabelText('Reset password: New password'), { target: { value: 'StrongPass123!' } });
    fireEvent.change(screen.getByLabelText('Reset password: Confirm password'), { target: { value: 'StrongPass123!' } });

    fireEvent.click(screen.getByRole('button', { name: 'Reset password: Reset password' }));

    await waitFor(() => {
      expect(userApi.forgotPassword).toHaveBeenCalledTimes(1);
    }, { timeout: 5000 });
    expect(await screen.findByTestId('login-target', {}, { timeout: 5000 })).toHaveTextContent('/login?redirect=%2Fcheckout');
  });

  it('preserves safe ?redirect= on unavailable-state Back-to-password-login button', async () => {
    mockEmailCodeEnabled = false;

    render(
      <MemoryRouter initialEntries={['/forgot-password?redirect=%2Fprofile%3Ftab%3Dorders']}>
        <Routes>
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/login" element={<LoginProbe />} />
        </Routes>
      </MemoryRouter>,
    );

    const backBtn = screen.getByRole('button', { name: 'Back to password login' });
    fireEvent.click(backBtn);

    expect(await screen.findByTestId('login-target')).toHaveTextContent('/login?redirect=%2Fprofile%3Ftab%3Dorders');
  });

  it('announces a Caps Lock warning when typing in reset password fields', () => {
    render(
      <MemoryRouter initialEntries={['/forgot-password']}>
        <Routes>
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/login" element={<LoginProbe />} />
        </Routes>
      </MemoryRouter>,
    );

    const newPwdInput = screen.getByLabelText('Reset password: New password');
    fireEvent.keyDown(newPwdInput, { key: 'A', modifierCapsLock: true });

    const warning = document.querySelector('[data-forgot-password-capslock-warning="true"]');
    expect(warning).toHaveTextContent('Caps Lock is on');

    fireEvent.blur(newPwdInput);
    expect(document.querySelector('[data-forgot-password-capslock-warning="false"]')).toBeInTheDocument();
  });
});
