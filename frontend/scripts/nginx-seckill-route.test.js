#!/usr/bin/env node

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..');
const configPaths = [
  path.join(repoRoot, 'deploy/nginx/shoptest-static.conf'),
  path.join(repoRoot, 'deploy/nginx/shoptest-edge.conf.template'),
];

const extractBlocks = (source, locationHeader) => {
  const blocks = [];
  let cursor = 0;
  while (true) {
    const start = source.indexOf(locationHeader, cursor);
    if (start === -1) break;
    const openBrace = source.indexOf('{', start);
    let depth = 0;
    let end = openBrace;
    for (let index = openBrace; index < source.length; index += 1) {
      if (source[index] === '{') depth += 1;
      else if (source[index] === '}') {
        depth -= 1;
        if (depth === 0) {
          end = index + 1;
          break;
        }
      }
    }
    blocks.push(source.slice(start, end));
    cursor = end;
  }
  return blocks;
};

for (const configPath of configPaths) {
  const source = fs.readFileSync(configPath, 'utf8');
  const publicRoutes = source.split('\n').filter((line) => line.includes('location ~ ^/(?:'));
  const adminRoutes = source.split('\n').filter((line) => line.includes('location ~ ^/admin(?:'));

  assert(publicRoutes.length > 0, `${configPath}: public SPA route is missing`);
  assert(adminRoutes.length > 0, `${configPath}: admin SPA route is missing`);
  assert(publicRoutes.every((line) => /\|seckill\)/.test(line)), `${configPath}: public /seckill route is missing`);
  assert(
    publicRoutes.every((line) => /\|orders\|/.test(line) && /\|privacy\|/.test(line) && /\|terms\|/.test(line)),
    `${configPath}: public order/legal routes are missing`,
  );
  assert(adminRoutes.every((line) => /\|seckill\)/.test(line)), `${configPath}: admin /seckill route is missing`);
  assert(adminRoutes.every((line) => /\|inventory\|/.test(line)), `${configPath}: admin /inventory route is missing`);
  assert(adminRoutes.every((line) => /\|docker\|/.test(line)), `${configPath}: admin /docker route is missing`);
  assert(source.includes('location /api/'), `${configPath}: API proxy route is missing`);

  const expectedServerCount = configPath.endsWith('shoptest-edge.conf.template') ? 2 : 1;

  // Uploads must always preserve nosniff and explicit proxy timeouts.
  const uploadBlocks = extractBlocks(source, 'location ^~ /uploads/ {');
  assert.strictEqual(uploadBlocks.length, expectedServerCount, `${configPath}: expected ${expectedServerCount} /uploads/ blocks`);
  for (const block of uploadBlocks) {
    assert(block.includes('add_header X-Content-Type-Options "nosniff" always;'), `${configPath}: /uploads/ missing nosniff`);
    assert(block.includes('proxy_read_timeout 60s;'), `${configPath}: /uploads/ missing proxy_read_timeout`);
  }

  // Non-hashed LCP hero assets must be no-cache on every storefront listener.
  for (const heroLoc of ['location = /home-hero-vars.css {', 'location = /home-hero-preload.js {']) {
    const heroBlocks = extractBlocks(source, heroLoc);
    assert.strictEqual(heroBlocks.length, expectedServerCount, `${configPath}: expected ${expectedServerCount} ${heroLoc} blocks`);
    for (const block of heroBlocks) {
      assert(block.includes('add_header Cache-Control "no-cache" always;'), `${configPath}: ${heroLoc} missing no-cache`);
    }
    const httpsBlock = heroBlocks[heroBlocks.length - 1];
    assert(
      httpsBlock.includes('add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;'),
      `${configPath}: HTTPS ${heroLoc} missing HSTS`,
    );
  }

  // Mobile-app update metadata & APK downloads must have no-store + CORS parity across listeners.
  for (const downloadLoc of ['location = /downloads/mobile-version.json {', 'location ~ ^/downloads/.+\\.apk$ {']) {
    const blocks = extractBlocks(source, downloadLoc);
    assert.strictEqual(blocks.length, expectedServerCount, `${configPath}: expected ${expectedServerCount} ${downloadLoc} blocks`);
    for (const block of blocks) {
      assert(block.includes('add_header Cache-Control "no-store, no-cache, must-revalidate" always;'), `${configPath}: ${downloadLoc} missing no-store`);
      assert(block.includes('add_header Access-Control-Allow-Origin "*" always;'), `${configPath}: ${downloadLoc} missing CORS`);
    }
  }

  // HTTPS / and /index.html must never drop HSTS.
  for (const shellLoc of ['location = / {', 'location = /index.html {']) {
    const blocks = extractBlocks(source, shellLoc);
    assert.strictEqual(blocks.length, expectedServerCount, `${configPath}: expected ${expectedServerCount} ${shellLoc} blocks`);
    const httpsBlock = blocks[blocks.length - 1];
    assert(
      httpsBlock.includes('add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;'),
      `${configPath}: HTTPS ${shellLoc} missing HSTS`,
    );
  }
}

// Gateway container & env-example hardening contracts.
const gatewayDockerfile = fs.readFileSync(path.join(repoRoot, 'deploy/gateway.Dockerfile'), 'utf8');
assert(gatewayDockerfile.includes('FROM eclipse-temurin:11-jre-alpine'), 'gateway.Dockerfile must use alpine JRE');
assert(gatewayDockerfile.includes('USER shoptest'), 'gateway.Dockerfile must run as non-root user shoptest');
assert(gatewayDockerfile.includes('-XX:+ExitOnOutOfMemoryError'), 'gateway.Dockerfile must configure ExitOnOutOfMemoryError');
assert(gatewayDockerfile.includes('java $JAVA_OPTS -jar /app/app.jar'), 'gateway.Dockerfile must honor JAVA_OPTS');

const gatewayEnvExample = fs.readFileSync(path.join(repoRoot, 'deploy/gateway.env.example'), 'utf8');
assert(
  /^GATEWAY_CORS_ALLOWED_ORIGIN_PATTERNS=https:\/\/petsanything\.com$/m.test(gatewayEnvExample),
  'gateway.env.example must default to fail-closed production CORS origin',
);
assert(
  /^GATEWAY_ACTUATOR_EXPOSURE=health,info$/m.test(gatewayEnvExample),
  'gateway.env.example must document fail-closed GATEWAY_ACTUATOR_EXPOSURE=health,info',
);

// Docker Compose healthcheck, healthy-dependency, and fail-closed Redis contracts.
const nacosGatewayCompose = fs.readFileSync(path.join(repoRoot, 'deploy/docker-compose.nacos-gateway.yml'), 'utf8');
assert(
  nacosGatewayCompose.includes('test -n "$${REDIS_PASSWORD}" ||'),
  'docker-compose.nacos-gateway.yml must fail closed when REDIS_PASSWORD is empty',
);
assert.strictEqual(
  (nacosGatewayCompose.match(/^\s{4}healthcheck:$/gm) || []).length,
  4,
  'docker-compose.nacos-gateway.yml must define healthcheck for nacos, redis, backend, and gateway',
);
assert(
  (nacosGatewayCompose.match(/condition:\s*service_healthy/g) || []).length >= 4,
  'docker-compose.nacos-gateway.yml must gate depends_on with condition: service_healthy',
);

const backendCompose = fs.readFileSync(path.join(repoRoot, 'deploy/docker-compose.backend.yml'), 'utf8');
assert(
  backendCompose.includes('healthcheck:') && backendCompose.includes('/actuator/health'),
  'docker-compose.backend.yml must define backend /actuator/health healthcheck',
);

const frontendEdgeCompose = fs.readFileSync(path.join(repoRoot, 'deploy/docker-compose.frontend-edge.yml'), 'utf8');
assert(
  frontendEdgeCompose.includes('healthcheck:') && frontendEdgeCompose.includes('/healthz'),
  'docker-compose.frontend-edge.yml must define frontend edge /healthz healthcheck',
);

// Local backend systemd hardening & deploy-static-frontend.sh safety contracts.
const localBackendService = fs.readFileSync(path.join(repoRoot, 'deploy/shoptest-backend-local.service'), 'utf8');
assert(localBackendService.includes('User=shoptest'), 'shoptest-backend-local.service must run as non-root User=shoptest');
assert(localBackendService.includes('Group=shoptest'), 'shoptest-backend-local.service must set Group=shoptest');
assert(localBackendService.includes('NoNewPrivileges=true'), 'shoptest-backend-local.service must set NoNewPrivileges=true');
assert(localBackendService.includes('PrivateTmp=true'), 'shoptest-backend-local.service must set PrivateTmp=true');
assert(localBackendService.includes('ProtectSystem=full'), 'shoptest-backend-local.service must set ProtectSystem=full');

const deployStaticFrontend = fs.readFileSync(path.join(repoRoot, 'scripts/deploy-static-frontend.sh'), 'utf8');
assert(
  deployStaticFrontend.includes('replace-with-server-password'),
  'deploy-static-frontend.sh must reject placeholder DEPLOY_PASSWORD',
);
assert(
  deployStaticFrontend.includes('read -r -a RSYNC_ARG_ARRAY') && deployStaticFrontend.includes('shell_quote'),
  'deploy-static-frontend.sh must use array option parsing and shell_quote',
);

process.stdout.write(`PASS nginx seckill, security headers, caching, gateway, compose, and deploy script contracts (${configPaths.length} configs)\n`);
