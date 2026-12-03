import fs from 'fs';
import path from 'path';

const pageSource = fs.readFileSync(path.join(__dirname, 'DockerManagement.tsx'), 'utf8');
const serviceSource = fs.readFileSync(path.resolve(__dirname, '../../../src/main/java/com/example/shop/service/AdminDockerService.java'), 'utf8');

describe('Docker management safety contracts', () => {
  it('uses abortable inventory loading and does not expose arbitrary commands', () => {
    expect(pageSource).toContain('createApiAbortController');
    expect(pageSource).toContain('adminApi.getDockerContainers({ signal: controller.signal })');
    expect(serviceSource).toContain('List.of("docker", normalizedAction, normalizedContainer)');
    expect(serviceSource).toContain('ACTIONS.contains(normalizedAction)');
    expect(serviceSource).toContain('CONTAINER_NAME.matcher(normalizedContainer).matches()');
    expect(serviceSource).toContain('drainOutput(process.getInputStream(), output)');
    expect(serviceSource).toContain('MAX_OUTPUT_LENGTH');
    expect(serviceSource).not.toContain('Runtime.getRuntime().exec');
  });

  it('isolates unmount actionRef cleanup from loadContainers, wires admin-shared-card-table, and uses useAdminPermissions', () => {
    expect(pageSource).toContain("import { useAdminPermissions } from '../hooks/useAdminPermissions';");
    expect(pageSource).not.toContain('adminApi.getMyPermissions');
    expect(pageSource).toContain('actionRef.current = false;\n    };\n  }, []);');
    expect(pageSource).toContain('className="admin-shared-card-table"');
    expect(pageSource.match(/data-label/g)?.length).toBeGreaterThanOrEqual(6);
  });
});
