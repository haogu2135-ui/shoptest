import fs from 'fs';
import path from 'path';

const pageSource = fs.readFileSync(path.join(__dirname, 'ConfigCenter.tsx'), 'utf8');

describe('ConfigCenter type-safety guards', () => {
  it('keeps config center API error handling typed without broad any usage', () => {
    expect(pageSource).toContain('const isFormValidationError = (error: unknown)');
    expect(pageSource).toContain('} catch (error: unknown) {');
    expect(pageSource).toContain('if (isFormValidationError(error)) return;');
    expect(pageSource).toContain("getApiErrorMessage(error, t('pages.configCenter.loadFailed'), language)");
    expect(pageSource).toContain("getApiErrorMessage(error, t('pages.configCenter.publishFailed'), language)");
    expect(pageSource).toContain("getApiErrorMessage(error, t('pages.configCenter.runtimeApplyFailed'), language)");
    expect(pageSource).not.toMatch(/\bany\b/);
    expect(pageSource).not.toContain('catch (error: any)');
    expect(pageSource).not.toContain('catch (err: any)');
    expect(pageSource).not.toContain('error?.errorFields');
  });

  it('keeps config center first-load failures from masquerading as neutral config data', () => {
    expect(pageSource).toContain('const [loadError, setLoadError] = useState<string | null>(null);');
    expect(pageSource).toContain('const actionDisabled = !snapshot || loading || Boolean(loadError) || publishing || applying;');
    expect(pageSource).toContain("{loadError && snapshot ? (");
    expect(pageSource).toContain("description={t('pages.configCenter.staleDataWarning')}");
    expect(pageSource).toMatch(/\{loadError && !snapshot \? null : \(\s*<details className="config-center__summaryDetails">/);
    expect(pageSource).toContain('<div className="config-center__stats">');
    expect(pageSource).toContain("{loadError && !snapshot ? null : <Form<FormValues>");
    expect(pageSource).toContain('{loadError && !snapshot ? null : <ShopCard title={t(\'pages.configCenter.parseResult\')}');
    expect(pageSource).toContain('{loadError && !snapshot ? null : <ShopCard title={t(\'pages.configCenter.effectiveRuntimeValues\')}');
    expect(pageSource).toContain('<ShopButton size="small" type="primary" onClick={() => loadSnapshot()} loading={loading}>');
  });
});
