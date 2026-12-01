import fs from 'fs';
import path from 'path';

const pageSource = fs.readFileSync(path.join(__dirname, 'SystemMonitor.tsx'), 'utf8');
const cssSource = fs.readFileSync(path.join(__dirname, 'SystemMonitor.css'), 'utf8');
const localeData = ['en', 'zh', 'es'].map((locale) => ({
  locale,
  messages: JSON.parse(fs.readFileSync(path.join(__dirname, `../locales/${locale}.json`), 'utf8')),
}));

describe('SystemMonitor mobile diagnostics guards', () => {
  it('keeps system status API error handling typed without broad any usage', () => {
    expect(pageSource).toContain('} catch (error: unknown) {');
    expect(pageSource).toContain("getApiErrorMessage(error, t('pages.systemMonitor.loadFailed'), language)");
    expect(pageSource).not.toMatch(/\bany\b/);
    expect(pageSource).not.toContain('catch (error: any)');
    expect(pageSource).not.toContain('catch (err: any)');
  });

  it('uses page-scoped resource translation keys for runtime metric labels', () => {
    expect(pageSource).toContain("t('common.loading')");
    expect(pageSource).not.toContain("t('system.cpu')");
    expect(pageSource).not.toContain("t('system.memory')");
    expect(pageSource).toContain("t('pages.systemMonitor.cpuCores')");
    expect(pageSource).toContain("t('pages.systemMonitor.jvmMemory')");
    expect(pageSource).toContain("t('pages.systemMonitor.used')");
    expect(pageSource).toContain("t('pages.systemMonitor.free')");

    for (const { messages } of localeData) {
      expect(messages.pages.systemMonitor.cpuCores).toBeTruthy();
      expect(messages.pages.systemMonitor.jvmMemory).toBeTruthy();
      expect(messages.pages.systemMonitor.used).toBeTruthy();
      expect(messages.pages.systemMonitor.free).toBeTruthy();
    }
  });

  it('renders long operational diagnostics through ShopDescriptions', () => {
    expect(pageSource).toContain("<ShopDescriptions.Item label={t('pages.systemMonitor.path')}>{diskStatus.path}</ShopDescriptions.Item>");
    expect(pageSource).toContain("<ShopDescriptions.Item label={t('pages.systemMonitor.blockers')} span={3}>");
    expect(pageSource).toContain("<ShopDescriptions.Item label={t('pages.systemMonitor.urlLabel')}><Text>{maskDatabaseUrl(databaseStatus.url)}</Text></ShopDescriptions.Item>");
    expect(pageSource).toContain("<ShopDescriptions.Item label={t('pages.systemMonitor.address')}>{redisStatus.host || '-'}:{redisStatus.port || '-'}</ShopDescriptions.Item>");
    expect(pageSource).toContain("<ShopDescriptions.Item label={t('pages.systemMonitor.namespace')}>{nacosStatus.namespace || 'public'}</ShopDescriptions.Item>");
    expect(pageSource).toContain("<ShopDescriptions.Item label={t('pages.systemMonitor.error')}>");
  });

  it('stacks diagnostic description labels and values as full-width mobile rows', () => {
    const f3533Start = cssSource.indexOf('/* F3533');
    const f3533Css = cssSource.slice(f3533Start);

    expect(f3533Start).toBeGreaterThanOrEqual(0);
    expect(f3533Css).toMatch(/@media \(max-width:\s*720px\)\s*\{[\s\S]*?\.system-monitor \.ant-descriptions-view > table,[\s\S]*?\.system-monitor \.ant-descriptions-view > table > tbody,[\s\S]*?\.system-monitor \.ant-descriptions-view > table > tbody > tr,[\s\S]*?\.system-monitor \.ant-descriptions-item-label,[\s\S]*?\.system-monitor \.ant-descriptions-item-content\s*\{[\s\S]*?display:\s*block\s*!important;[\s\S]*?width:\s*100%\s*!important;[\s\S]*?min-width:\s*0\s*!important;[\s\S]*?max-width:\s*100%\s*!important;/);
    expect(f3533Css).toMatch(/\.system-monitor \.ant-descriptions-view\s*\{[\s\S]*?overflow:\s*visible\s*!important;/);
    expect(f3533Css).toMatch(/\.system-monitor \.ant-descriptions-view > table\s*\{[\s\S]*?table-layout:\s*auto\s*!important;/);
    expect(f3533Css).toMatch(/\.system-monitor \.ant-descriptions-item-label\s*\{[\s\S]*?border-right:\s*0\s*!important;[\s\S]*?white-space:\s*normal\s*!important;[\s\S]*?overflow-wrap:\s*anywhere;/);
    expect(f3533Css).toMatch(/\.system-monitor \.ant-descriptions-item-content\s*\{[\s\S]*?white-space:\s*normal\s*!important;[\s\S]*?overflow-wrap:\s*anywhere;[\s\S]*?word-break:\s*break-word;/);
    expect(f3533Css).toMatch(/\.system-monitor \.ant-descriptions-item-content > \*,[\s\S]*?\.system-monitor__messages,[\s\S]*?\.system-monitor__message\s*\{[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;[\s\S]*?max-width:\s*100%;[\s\S]*?overflow-wrap:\s*anywhere;/);
    expect(f3533Css).not.toMatch(/table-layout:\s*fixed/);
  });

  it('keeps mobile dependency status tags as horizontal readable pills', () => {
    const f3533Start = cssSource.indexOf('/* F3533');
    const f2717Start = cssSource.indexOf('/* F2717');
    const f2717Css = cssSource.slice(f2717Start);

    expect(pageSource).toContain("<ShopSpace size={6}>{statusTag(status.status, status.ready, statusLabels)}{readyTag(status.ready, readyLabels)}</ShopSpace>");
    expect(pageSource).toContain("<ShopDescriptions.Item label={t('pages.systemMonitor.ready')}>{readyTag(databaseStatus.ready, readyLabels)}</ShopDescriptions.Item>");
    expect(pageSource).toContain("<ShopDescriptions.Item label={t('pages.systemMonitor.ready')}>{readyTag(redisStatus.ready, readyLabels)}</ShopDescriptions.Item>");
    expect(pageSource).toContain("<ShopDescriptions.Item label={t('pages.systemMonitor.ready')}>{readyTag(nacosStatus.ready, readyLabels)}</ShopDescriptions.Item>");

    expect(f3533Start).toBeGreaterThanOrEqual(0);
    expect(f2717Start).toBeGreaterThan(f3533Start);
    expect(f2717Css).toMatch(/\.system-monitor \.ant-descriptions-item-content \.ant-space\s*\{[\s\S]*?display:\s*flex\s*!important;[\s\S]*?flex-wrap:\s*wrap;[\s\S]*?gap:\s*6px\s*!important;/);
    expect(f2717Css).toMatch(/\.system-monitor \.ant-descriptions-item-content \.ant-tag,[\s\S]*?\.system-monitor__statusTitle \.ant-tag\s*\{[\s\S]*?display:\s*inline-flex;[\s\S]*?flex:\s*0 0 auto;[\s\S]*?white-space:\s*nowrap\s*!important;[\s\S]*?word-break:\s*normal\s*!important;[\s\S]*?overflow-wrap:\s*normal\s*!important;/);
  });

  it('guards system status setState calls against unmount and stale responses', () => {
    expect(pageSource).toContain('const mountedRef = useRef(true);');
    expect(pageSource).toContain('const statusFetchSeqRef = useRef(0);');
    expect(pageSource).toMatch(/const isCurrentRequest = \(\) => mountedRef\.current\s*&& statusFetchSeqRef\.current === requestSeq\s*&& !abortController\.signal\.aborted;/);
    expect(pageSource).toMatch(/if \(!isCurrentRequest\(\)\) return;\s*setStatus\(response\.data\);/);
    expect(pageSource).toMatch(/catch \(error: unknown\) \{\s*if \(!isCurrentRequest\(\)\) return;/);
    expect(pageSource).toMatch(/const shouldUpdateLoading = isCurrentRequest\(\);[\s\S]*?if \(shouldUpdateLoading\) \{\s*setLoading\(false\);/);
    expect(pageSource).toMatch(/mountedRef\.current = false;\s*statusFetchSeqRef\.current \+= 1;/);

    // In-flight system status requests are aborted rather than left running
    // after unmount or after a newer refresh supersedes them.
    expect(pageSource).toContain('const statusAbortRef = useRef<AbortController | null>(null);');
    expect(pageSource).toContain('const abortController = createApiAbortController();');
    expect(pageSource).toContain('adminApi.getSystemStatus({ signal: abortController.signal })');
    expect(pageSource).toMatch(/statusFetchSeqRef\.current \+= 1;\s*statusAbortRef\.current\?\.abort\(\);/);
  });

  it('surfaces a production payment channel checklist from readiness details', () => {
    expect(pageSource).toContain("t('pages.systemMonitor.paymentChannelChecklist')");
    expect(pageSource).toContain('system-monitor__paymentChannelChecklist');
    expect(pageSource).toContain('productionConfig.checks?.paymentChannels?.channels');
    expect(pageSource).toContain("t('pages.systemMonitor.channelReady')");
    expect(pageSource).toContain("t('pages.systemMonitor.channelBlocked')");
    expect(pageSource).toContain("t('pages.systemMonitor.paymentWebhooks')");
    expect(pageSource).toContain("t('pages.systemMonitor.channelWebhookReady')");
    expect(pageSource).toContain("t('pages.systemMonitor.channelWebhookMissing')");
    expect(pageSource).toContain('webhookReadyChannelCount');
    expect(pageSource).toContain('data-webhook-status');
    expect(cssSource).toContain('.system-monitor__paymentChannelItem--ready');
    expect(cssSource).toContain('.system-monitor__paymentChannelItem--blocked');

    for (const { messages } of localeData) {
      expect(messages.pages.systemMonitor.paymentChannelChecklist).toBeTruthy();
      expect(messages.pages.systemMonitor.channelReady).toBeTruthy();
      expect(messages.pages.systemMonitor.channelBlocked).toBeTruthy();
      expect(messages.pages.systemMonitor.paymentWebhooks).toBeTruthy();
      expect(messages.pages.systemMonitor.channelWebhookReady).toBeTruthy();
      expect(messages.pages.systemMonitor.channelWebhookMissing).toBeTruthy();
    }
  });

  it('localizes payment channel names and refund mode labels in the production readiness checklist', () => {
    expect(pageSource).toContain("import { paymentMethodLabel } from '../utils/paymentMethods';");
    expect(pageSource).toContain('paymentMethodLabel(channel.code, t)');
    expect(pageSource).toContain("t('pages.systemMonitor.refundModeManual')");
    expect(pageSource).toContain("t('pages.systemMonitor.refundModeApi')");
  });

  it('uses ShopSkeleton for initial loading and localizes runtime/infrastructure labels', () => {
    expect(pageSource).toContain('<ShopSkeleton active paragraph={{ rows: 6 }}');
    expect(pageSource).not.toContain('ShopSpin');
    expect(pageSource).not.toContain('role="status"');
    expect(pageSource).toContain("label={t('pages.systemMonitor.javaLabel')}");
    expect(pageSource).toContain("label={t('pages.systemMonitor.urlLabel')}");
    expect(pageSource).toContain("label={t('pages.systemMonitor.dbLabel')}");
    expect(pageSource).toContain("label={t('pages.systemMonitor.pingLabel')}");
    expect(pageSource).toContain("label={t('pages.systemMonitor.dataIdLabel')}");
    expect(pageSource).not.toContain('label="Java"');
    expect(pageSource).not.toContain('label="URL"');
    expect(pageSource).not.toContain('label="DB"');
    expect(pageSource).not.toContain('label="PING"');
    expect(pageSource).not.toContain('label="Data ID"');
  });

});
