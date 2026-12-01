import fs from 'fs';
import path from 'path';

const source = fs.readFileSync(path.join(__dirname, 'AddOnAssistant.tsx'), 'utf8');
const cssSource = fs.readFileSync(path.join(__dirname, 'AddOnAssistant.css'), 'utf8');

describe('AddOnAssistant type-safety guards', () => {
  it('keeps add-on render failures isolated behind a local error boundary', () => {
    const boundaryStart = source.indexOf('class AddOnAssistantErrorBoundary extends Component<AddOnAssistantErrorBoundaryProps, AddOnAssistantErrorBoundaryState> {');
    const boundaryEnd = source.indexOf('const AddOnAssistantContent', boundaryStart);
    const boundarySource = source.slice(boundaryStart, boundaryEnd);
    const wrapperStart = source.indexOf('const AddOnAssistant: React.FC<AddOnAssistantProps> = (props) => {');
    const wrapperEnd = source.indexOf('export default AddOnAssistant;', wrapperStart);
    const wrapperSource = source.slice(wrapperStart, wrapperEnd);

    expect(boundaryStart).toBeGreaterThan(-1);
    expect(boundaryEnd).toBeGreaterThan(boundaryStart);
    expect(boundarySource).toContain('static getDerivedStateFromError(): AddOnAssistantErrorBoundaryState');
    expect(boundarySource).toContain('return { hasError: true };');
    expect(boundarySource).toContain('componentDidCatch(error: Error, errorInfo: ErrorInfo)');
    expect(boundarySource).toContain("reportNonBlockingError('AddOnAssistant.render', {");
    expect(boundarySource).toContain('componentStack: errorInfo.componentStack');
    expect(boundarySource).toContain('if (this.state.hasError) return null;');
    expect(boundarySource).toContain('prevProps.resetKey !== this.props.resetKey');
    expect(wrapperStart).toBeGreaterThan(-1);
    expect(wrapperEnd).toBeGreaterThan(wrapperStart);
    expect(wrapperSource).toContain('<AddOnAssistantErrorBoundary resetKey={resetKey}>');
    expect(wrapperSource).toContain('<AddOnAssistantContent {...props} />');
    expect(wrapperSource).toContain('</AddOnAssistantErrorBoundary>');
  });

  it('keeps add-on quick-add error handling typed without broad any usage', () => {
    const handleStart = source.indexOf('const handleAdd = async (product: Product) => {');
    const handleEnd = source.indexOf('if (!conversionConfig.addOnAssistant.enabled || remainingAmount <= 0) return null;', handleStart);
    const handleSource = source.slice(handleStart, handleEnd);

    expect(handleStart).toBeGreaterThan(-1);
    expect(handleEnd).toBeGreaterThan(handleStart);
    expect(handleSource).toContain('try {');
    expect(handleSource).toContain('await onAdd(product);');
    expect(source).toContain('} catch (error: unknown) {');
    expect(source).toContain("getApiErrorMessage(error, t('messages.addFailed'), language)");
    expect(handleSource).toContain("announceAccessibleMessage(getApiErrorMessage(error, t('messages.addFailed'), language), 'error')");
    expect(handleSource).not.toMatch(/handleApiError\s*\([^)]*rethrow:\s*true/);
    expect(handleSource).not.toMatch(/throw\s+(err|error)\s*;/);
    expect(source).not.toMatch(/\bany\b/);
    expect(source).not.toContain('catch (error: any)');
    expect(source).not.toContain('catch (err: any)');
  });

  it('keeps the loading skeleton announced as a busy status region', () => {
    const loadingStart = source.indexOf('if (loading) {');
    const loadingEnd = source.indexOf('if (suggestions.length === 0) return null;', loadingStart);
    const loadingSource = source.slice(loadingStart, loadingEnd);

    expect(loadingStart).toBeGreaterThan(-1);
    expect(loadingEnd).toBeGreaterThan(loadingStart);
    expect(loadingSource).toContain('role="status"');
    expect(loadingSource).toContain('aria-live="polite"');
    expect(loadingSource).toContain('aria-busy="true"');
    expect(loadingSource).toContain("aria-label={`${t('pages.addOnAssistant.title')}: ${t('common.loading')}`}");
    expect(loadingSource).toContain('add-on-assistant__skeleton');
    expect(loadingSource).not.toMatch(/\bSkeleton\b/);
  });

  it('keeps mobile quick-add actions on commercial touch targets', () => {
    expect(cssSource).toMatch(/@media \(max-width:\s*520px\)[\s\S]*?\.add-on-assistant__item\s*\{[^}]*grid-template-columns:\s*46px minmax\(0,\s*1fr\) 44px/);
    expect(cssSource).toMatch(/@media \(max-width:\s*520px\)[\s\S]*?\.add-on-assistant__item \.ant-btn\s*\{[^}]*width:\s*44px;[^}]*min-width:\s*44px;[^}]*min-height:\s*44px/);
    expect(cssSource).toMatch(/@media \(max-width:\s*360px\)[\s\S]*?\.add-on-assistant__item\s*\{[^}]*grid-template-columns:\s*42px minmax\(0,\s*1fr\) 44px/);
    expect(cssSource).not.toMatch(/\.add-on-assistant__item \.ant-btn\s*\{[^}]*?(?:width|min-width):\s*(?:3[0-9]|4[0-3])px/);
    expect(cssSource).not.toMatch(/grid-template-columns:\s*(?:46|42)px minmax\(0,\s*1fr\) (?:3[0-9]|4[0-3])px/);
  });

  it('aborts superseded candidate fetches, filters inactive items, locks concurrent adds, and invalidates cache', () => {
    expect(source).toContain('createApiAbortController');
    expect(source).toContain('const fetchSeqRef = useRef(0);');
    expect(source).toContain('const fetchAbortRef = useRef<AbortController | null>(null);');
    expect(source).toContain('const addingRef = useRef(false);');
    expect(source).toContain('{ signal: abortController.signal }');
    expect(source).toContain("product.status === undefined || product.status === 'ACTIVE'");
    expect(source).toContain('if (!mountedRef.current || addingRef.current) return;');
    expect(source).toContain('disabled={addingId !== null}');
    expect(source).toContain('addOnCandidateCache.clear();');
    expect(source).toContain("window.addEventListener('shop:cart-updated', clearAddOnCache);");
  });

  it('stacks header title and subtitle as block text so copy never runs together', () => {
    expect(cssSource).toMatch(/\.add-on-assistant__header \.add-on-assistant__text\s*\{[^}]*display:\s*block;/);
    expect(cssSource).toMatch(/\.add-on-assistant__header \.add-on-assistant__text--secondary\s*\{[^}]*margin-top:\s*3px;/);
  });

  it('links add-on product thumbnails and titles to product detail pages', () => {
    expect(source).toContain("import { Link } from 'react-router-dom';");
    expect(source).toContain('to={`/products/${product.id}`}');
    expect(source).toContain('className="add-on-assistant__thumbLink"');
    expect(source).toContain('className="add-on-assistant__text add-on-assistant__name add-on-assistant__nameLink"');
  });
});
