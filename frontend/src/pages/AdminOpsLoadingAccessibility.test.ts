import fs from 'fs';
import path from 'path';

const readPageSource = (filename: string) => fs.readFileSync(path.join(__dirname, filename), 'utf8');
const readComponentSource = (filename: string) => fs.readFileSync(path.join(__dirname, '..', 'components', filename), 'utf8');

const opsLoadingSkeletons = [
  { file: 'SystemMonitor.tsx', guard: '{loading && !status ? (' },
  { file: 'TrafficControl.tsx', guard: '{loading && !status ? (' },
  { file: 'ConfigCenter.tsx', guard: '{loading && !snapshot ? (' },
  { file: 'LogManagement.tsx', guard: '{loading && !status ? (' },
  { file: 'RegistryManagement.tsx', guard: '{loading && !status ? (' },
  { file: 'AlertManagement.tsx', guard: ') : (!permissionsLoaded || loading) && !summary && alerts.length === 0 && !loadError ? (' },
];

describe('admin ops loading accessibility guards', () => {
  it('scopes ops initial loading announcements to ShopSkeleton without wrapping whole pages in live status regions', () => {
    const skeletonSource = readComponentSource('ShopSkeleton.tsx');
    expect(skeletonSource).toContain('role="status"');
    expect(skeletonSource).toContain('aria-busy="true"');
    expect(skeletonSource).toContain('aria-live="polite"');
    expect(skeletonSource).toContain('aria-label={resolvedAriaLabel}');

    opsLoadingSkeletons.forEach(({ file, guard }) => {
      const source = readPageSource(file);
      const guardIndex = source.indexOf(guard);
      expect(guardIndex).toBeGreaterThan(-1);

      const loadingBranch = source.slice(guardIndex, guardIndex + 260);
      expect(loadingBranch).toContain('<ShopSkeleton');
      expect(loadingBranch).toContain("aria-label={t('common.loading')}");
      expect(source).not.toContain('role="status"');
      expect(source).not.toContain('<ShopSpin');
    });
  });
});
