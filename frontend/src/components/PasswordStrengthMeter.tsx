import React from 'react';
import { ShopIcon, SI } from './ShopIcon';
import {
  STRONG_PASSWORD_MAX_LENGTH,
  STRONG_PASSWORD_MIN_LENGTH,
  isCommonPassword,
} from '../utils/passwordPolicy';
import { useSafeOptionalLanguage } from '../utils/optionalLanguage';
import './PasswordStrengthMeter.css';

export type PasswordStrengthLevel = 'empty' | 'weak' | 'fair' | 'good' | 'strong';

export interface PasswordStrengthEvaluation {
  level: PasswordStrengthLevel;
  score: 0 | 1 | 2 | 3 | 4;
  hasMinLength: boolean;
  exceedsMaxLength: boolean;
  hasLowercase: boolean;
  hasUppercase: boolean;
  hasDigit: boolean;
  hasSymbol: boolean;
  classCount: number;
  hasEnoughClasses: boolean;
  notCommon: boolean;
  meetsPolicy: boolean;
}

export const evaluatePasswordStrength = (password: string): PasswordStrengthEvaluation => {
  const value = String(password || '');
  const exceedsMaxLength = value.length > STRONG_PASSWORD_MAX_LENGTH;
  const hasMinLength = value.length >= STRONG_PASSWORD_MIN_LENGTH && !exceedsMaxLength;
  const hasLowercase = /[a-z]/.test(value);
  const hasUppercase = /[A-Z]/.test(value);
  const hasDigit = /\d/.test(value);
  const hasSymbol = /[^A-Za-z0-9\s]/.test(value);
  const classCount = Number(hasLowercase) + Number(hasUppercase) + Number(hasDigit) + Number(hasSymbol);
  const hasEnoughClasses = classCount >= 3;
  const notCommon = value.length === 0 || !isCommonPassword(value);
  const meetsPolicy = hasMinLength && hasEnoughClasses && notCommon;

  if (value.length === 0) {
    return {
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
    };
  }

  if (!notCommon || exceedsMaxLength) {
    return {
      level: 'weak',
      score: 1,
      hasMinLength,
      exceedsMaxLength,
      hasLowercase,
      hasUppercase,
      hasDigit,
      hasSymbol,
      classCount,
      hasEnoughClasses,
      notCommon,
      meetsPolicy: false,
    };
  }

  let score: 1 | 2 | 3 | 4 = 1;
  let level: PasswordStrengthLevel = 'weak';

  if (hasMinLength && classCount === 4) {
    score = 4;
    level = 'strong';
  } else if (hasMinLength && hasEnoughClasses) {
    score = 3;
    level = 'good';
  } else if (hasMinLength || (value.length >= 8 && classCount >= 2)) {
    score = 2;
    level = 'fair';
  }

  return {
    level,
    score,
    hasMinLength,
    exceedsMaxLength,
    hasLowercase,
    hasUppercase,
    hasDigit,
    hasSymbol,
    classCount,
    hasEnoughClasses,
    notCommon,
    meetsPolicy,
  };
};

type SupportedLang = 'en' | 'es' | 'zh';

interface MeterCopy {
  title: string;
  levels: Record<PasswordStrengthLevel, string>;
  ruleLength: string;
  ruleLowercase: string;
  ruleUppercase: string;
  ruleDigit: string;
  ruleSymbol: string;
  ruleMaxLength: string;
  commonWarning: string;
}

const FALLBACK_COPY: Record<SupportedLang, MeterCopy> = {
  en: {
    title: 'Password strength',
    levels: {
      empty: 'Enter a password',
      weak: 'Weak',
      fair: 'Fair',
      good: 'Good',
      strong: 'Strong',
    },
    ruleLength: `${STRONG_PASSWORD_MIN_LENGTH}+ characters`,
    ruleLowercase: 'Lowercase letter (a-z)',
    ruleUppercase: 'Uppercase letter (A-Z)',
    ruleDigit: 'Number (0-9)',
    ruleSymbol: 'Symbol (!@#$...)',
    ruleMaxLength: `At most ${STRONG_PASSWORD_MAX_LENGTH} characters`,
    commonWarning: 'Avoid common passwords',
  },
  es: {
    title: 'Seguridad de la contraseña',
    levels: {
      empty: 'Ingresa una contraseña',
      weak: 'Débil',
      fair: 'Regular',
      good: 'Buena',
      strong: 'Fuerte',
    },
    ruleLength: `${STRONG_PASSWORD_MIN_LENGTH}+ caracteres`,
    ruleLowercase: 'Minúscula (a-z)',
    ruleUppercase: 'Mayúscula (A-Z)',
    ruleDigit: 'Número (0-9)',
    ruleSymbol: 'Símbolo (!@#$...)',
    ruleMaxLength: `Máximo ${STRONG_PASSWORD_MAX_LENGTH} caracteres`,
    commonWarning: 'Evita contraseñas comunes',
  },
  zh: {
    title: '\u5bc6\u7801\u5f3a\u5ea6',
    levels: {
      empty: '\u8bf7\u8f93\u5165\u5bc6\u7801',
      weak: '\u5f31',
      fair: '\u4e00\u822c',
      good: '\u826f\u597d',
      strong: '\u5f3a',
    },
    ruleLength: `\u81f3\u5c11 ${STRONG_PASSWORD_MIN_LENGTH} \u4e2a\u5b57\u7b26`,
    ruleLowercase: '\u5305\u542b\u5c0f\u5199\u5b57\u6bcd (a-z)',
    ruleUppercase: '\u5305\u542b\u5927\u5199\u5b57\u6bcd (A-Z)',
    ruleDigit: '\u5305\u542b\u6570\u5b57 (0-9)',
    ruleSymbol: '\u5305\u542b\u7b26\u53f7 (!@#$...)',
    ruleMaxLength: `\u6700\u591a ${STRONG_PASSWORD_MAX_LENGTH} \u4e2a\u5b57\u7b26`,
    commonWarning: '\u8bf7\u52ff\u4f7f\u7528\u5e38\u89c1\u5f31\u5bc6\u7801',
  },
};

const normalizeLang = (raw?: string): SupportedLang => {
  const code = String(raw || '').toLowerCase();
  if (code.startsWith('es')) return 'es';
  if (code.startsWith('zh')) return 'zh';
  return 'en';
};

export interface PasswordStrengthMeterProps {
  password: string;
  id?: string;
  className?: string;
}

const PasswordStrengthMeter: React.FC<PasswordStrengthMeterProps> = ({
  password,
  id,
  className,
}) => {
  const langCtx = useSafeOptionalLanguage();
  const lang = normalizeLang(langCtx?.language);
  const fallback = FALLBACK_COPY[lang];

  const translateOrFallback = (key: string, defaultText: string): string => {
    if (!langCtx || typeof langCtx.t !== 'function') return defaultText;
    const translated = langCtx.t(key);
    return translated && translated !== key ? translated : defaultText;
  };

  const evaluation = evaluatePasswordStrength(password);
  const titleText = translateOrFallback('pages.auth.passwordStrength.title', fallback.title);
  const levelText = translateOrFallback(
    `pages.auth.passwordStrength.${evaluation.level}`,
    fallback.levels[evaluation.level],
  );
  const commonWarningText = translateOrFallback(
    'pages.auth.passwordStrength.commonWarning',
    fallback.commonWarning,
  );
  const maxLengthWarningText = translateOrFallback(
    'pages.auth.passwordStrength.ruleMaxLength',
    fallback.ruleMaxLength,
  );

  const checklistItems = [
    {
      key: 'length',
      label: translateOrFallback('pages.auth.passwordStrength.ruleLength', fallback.ruleLength),
      met: evaluation.hasMinLength,
    },
    {
      key: 'lowercase',
      label: translateOrFallback('pages.auth.passwordStrength.ruleLowercase', fallback.ruleLowercase),
      met: evaluation.hasLowercase,
    },
    {
      key: 'uppercase',
      label: translateOrFallback('pages.auth.passwordStrength.ruleUppercase', fallback.ruleUppercase),
      met: evaluation.hasUppercase,
    },
    {
      key: 'digit',
      label: translateOrFallback('pages.auth.passwordStrength.ruleDigit', fallback.ruleDigit),
      met: evaluation.hasDigit,
    },
    {
      key: 'symbol',
      label: translateOrFallback('pages.auth.passwordStrength.ruleSymbol', fallback.ruleSymbol),
      met: evaluation.hasSymbol,
    },
  ];

  const rootClassName = [
    'password-strength-meter',
    `password-strength-meter--${evaluation.level}`,
    className || '',
  ].filter(Boolean).join(' ');

  const warningMessage = !evaluation.notCommon
    ? commonWarningText
    : evaluation.exceedsMaxLength
      ? maxLengthWarningText
      : null;

  return (
    <div
      id={id}
      className={rootClassName}
      data-password-strength={evaluation.level}
      data-password-score={evaluation.score}
      data-password-policy-met={String(evaluation.meetsPolicy)}
    >
      <div className="password-strength-meter__header">
        <span className="password-strength-meter__title">{titleText}</span>
        <span
          className="password-strength-meter__status"
          aria-live="polite"
          aria-atomic="true"
        >
          {levelText}
        </span>
      </div>

      <div
        className="password-strength-meter__bar"
        role="progressbar"
        aria-label={titleText}
        aria-valuemin={0}
        aria-valuemax={4}
        aria-valuenow={evaluation.score}
        aria-valuetext={`${titleText}: ${levelText}`}
      >
        {[1, 2, 3, 4].map((segment) => (
          <span
            key={segment}
            className={`password-strength-meter__segment${evaluation.score >= segment ? ' password-strength-meter__segment--filled' : ''}`}
            aria-hidden="true"
          />
        ))}
      </div>

      <ul className="password-strength-meter__checklist" aria-label={titleText}>
        {checklistItems.map((item) => (
          <li
            key={item.key}
            className={`password-strength-meter__item${item.met ? ' password-strength-meter__item--met' : ''}`}
            data-password-rule={item.key}
            data-met={String(item.met)}
          >
            <span className="password-strength-meter__icon" aria-hidden="true">
              {item.met ? <ShopIcon path={SI.check} /> : <span className="password-strength-meter__dot" />}
            </span>
            <span>{item.label}</span>
          </li>
        ))}
      </ul>

      {warningMessage ? (
        <p className="password-strength-meter__warning" role="status">
          <ShopIcon path={SI.alert} />
          <span>{warningMessage}</span>
        </p>
      ) : null}
    </div>
  );
};

export default PasswordStrengthMeter;
