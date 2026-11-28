import fs from 'fs';
import path from 'path';

describe('ProfileAccountModals password accessibility contract', () => {
  it('sets autocomplete tokens, maxLength, and field-scoped visibility toggle labels on all password inputs', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'profileAccountModals.tsx'), 'utf8');

    expect(source).toContain('autoComplete="current-password"');
    expect(source.match(/autoComplete="new-password"/g)?.length).toBe(2);
    expect(source.match(/maxLength=\{STRONG_PASSWORD_MAX_LENGTH\}/g)?.length).toBe(2);
    expect(source).toContain("`${t('pages.profile.oldPassword')}: ${visible ? t('pages.auth.hidePassword') : t('pages.auth.showPassword')}`");
    expect(source).toContain("`${t('pages.profile.newPassword')}: ${visible ? t('pages.auth.hidePassword') : t('pages.auth.showPassword')}`");
    expect(source).toContain("`${t('pages.profile.confirmNewPassword')}: ${visible ? t('pages.auth.hidePassword') : t('pages.auth.showPassword')}`");
  });
});
