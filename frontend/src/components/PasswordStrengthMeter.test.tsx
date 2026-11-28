import { render, screen } from '@testing-library/react';
import PasswordStrengthMeter, { evaluatePasswordStrength } from './PasswordStrengthMeter';

let mockLanguage = 'en';
let mockTranslations: Record<string, string> = {};

jest.mock('../i18n', () => ({
  useOptionalLanguage: () => ({
    language: mockLanguage,
    t: (key: string) => mockTranslations[key] || key,
  }),
  useLanguage: () => ({
    language: mockLanguage,
    t: (key: string) => mockTranslations[key] || key,
  }),
}));

describe('evaluatePasswordStrength', () => {
  it('returns empty state for blank input', () => {
    const result = evaluatePasswordStrength('');
    expect(result).toEqual({
      level: 'empty',
      score: 0,
      hasMinLength: false,
      exceedsMaxLength: false,
      hasLowercase: false,
      hasUppercase: false,
      hasDigit: false,
      hasSymbol: false,
      classCount: 0,
      hasEnoughClasses: false,
      notCommon: true,
      meetsPolicy: false,
    });
  });

  it('flags short and common passwords as weak and not meeting policy', () => {
    const shortWeak = evaluatePasswordStrength('abc');
    expect(shortWeak.level).toBe('weak');
    expect(shortWeak.score).toBe(1);
    expect(shortWeak.meetsPolicy).toBe(false);

    const common = evaluatePasswordStrength('password123!');
    expect(common.level).toBe('weak');
    expect(common.score).toBe(1);
    expect(common.notCommon).toBe(false);
    expect(common.meetsPolicy).toBe(false);
  });

  it('scores 8+ char mixed passwords or 12+ char 2-class passwords as fair', () => {
    const shortMixed = evaluatePasswordStrength('Abcd1234');
    expect(shortMixed.level).toBe('fair');
    expect(shortMixed.score).toBe(2);
    expect(shortMixed.meetsPolicy).toBe(false);

    const longTwoClass = evaluatePasswordStrength('abcdefgh1234');
    expect(longTwoClass.level).toBe('fair');
    expect(longTwoClass.score).toBe(2);
    expect(longTwoClass.hasMinLength).toBe(true);
    expect(longTwoClass.meetsPolicy).toBe(false);
  });

  it('scores 12+ char passwords with 3 classes as good and 4 classes as strong', () => {
    const good = evaluatePasswordStrength('StrongPass123');
    expect(good.level).toBe('good');
    expect(good.score).toBe(3);
    expect(good.meetsPolicy).toBe(true);

    const strong = evaluatePasswordStrength('StrongPass123!');
    expect(strong.level).toBe('strong');
    expect(strong.score).toBe(4);
    expect(strong.meetsPolicy).toBe(true);
  });

  it('marks passwords exceeding max length as weak', () => {
    const tooLong = evaluatePasswordStrength(`${'Aa1!'.repeat(33)}`);
    expect(tooLong.level).toBe('weak');
    expect(tooLong.hasMinLength).toBe(false);
    expect(tooLong.exceedsMaxLength).toBe(true);
    expect(tooLong.meetsPolicy).toBe(false);
  });
});

describe('PasswordStrengthMeter component', () => {
  beforeEach(() => {
    mockLanguage = 'en';
    mockTranslations = {};
  });

  it('renders an accessible progressbar and checklist using pages.auth.passwordStrength.* keys', () => {
    mockTranslations = {
      'pages.auth.passwordStrength.title': 'Password strength',
      'pages.auth.passwordStrength.empty': 'Enter a password',
      'pages.auth.passwordStrength.strong': 'Strong',
      'pages.auth.passwordStrength.ruleLength': '12+ characters',
      'pages.auth.passwordStrength.ruleLowercase': 'Lowercase letter (a-z)',
      'pages.auth.passwordStrength.ruleUppercase': 'Uppercase letter (A-Z)',
      'pages.auth.passwordStrength.ruleDigit': 'Number (0-9)',
      'pages.auth.passwordStrength.ruleSymbol': 'Symbol (!@#$...)',
    };
    const { container, rerender } = render(<PasswordStrengthMeter id="pw-meter" password="" />);

    const bar = screen.getByRole('progressbar', { name: 'Password strength' });
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '4');
    expect(bar).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByText('Enter a password')).toBeInTheDocument();
    expect(container.querySelector('[data-password-strength="empty"]')).toBeTruthy();
    expect(container.querySelector('[data-password-rule="length"]')).toHaveAttribute('data-met', 'false');

    rerender(<PasswordStrengthMeter id="pw-meter" password="StrongPass123!" />);
    expect(bar).toHaveAttribute('aria-valuenow', '4');
    expect(screen.getByText('Strong')).toBeInTheDocument();
    expect(container.querySelector('[data-password-strength="strong"]')).toBeTruthy();
    expect(container.querySelector('[data-password-policy-met="true"]')).toBeTruthy();
    for (const rule of ['length', 'lowercase', 'uppercase', 'digit', 'symbol']) {
      expect(container.querySelector(`[data-password-rule="${rule}"]`)).toHaveAttribute('data-met', 'true');
    }
  });

  it('displays common password and max-length warnings using dedicated passwordStrength keys', () => {
    mockTranslations = {
      'pages.auth.passwordStrength.commonWarning': 'Avoid common passwords',
      'pages.auth.passwordStrength.ruleMaxLength': 'At most 128 characters',
    };
    const { rerender } = render(<PasswordStrengthMeter password="password123!" />);
    expect(screen.getByRole('status')).toHaveTextContent('Avoid common passwords');

    rerender(<PasswordStrengthMeter password={'Aa1!'.repeat(33)} />);
    expect(screen.getByRole('status')).toHaveTextContent('At most 128 characters');
  });

  it('localizes fallback copy cleanly for Spanish and Chinese without raw i18n keys', () => {
    mockLanguage = 'es';
    const { rerender } = render(<PasswordStrengthMeter password="StrongPass123!" />);
    expect(screen.getByText('Seguridad de la contraseña')).toBeInTheDocument();
    expect(screen.getByText('Fuerte')).toBeInTheDocument();
    expect(screen.queryByText(/pages\.auth\./)).not.toBeInTheDocument();

    mockLanguage = 'zh';
    rerender(<PasswordStrengthMeter password="StrongPass123!" />);
    expect(screen.getByText('\u5bc6\u7801\u5f3a\u5ea6')).toBeInTheDocument();
    expect(screen.getByText('\u5f3a')).toBeInTheDocument();
    expect(screen.queryByText(/pages\.auth\./)).not.toBeInTheDocument();
  });
});
