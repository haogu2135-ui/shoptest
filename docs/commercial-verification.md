# 商用发布验证

商用发布验证分为仓库内门禁和外部环境门禁。仓库内门禁可以在本地或 CI 执行，外部环境门禁需要真实 DNS、支付供应商、HTTPS、Redis、MySQL 和实体 Android 设备。

## 仓库内门禁

在项目根目录执行：

```sh
./scripts/run-bounded-task.sh npm --prefix frontend test -- --runInBand
./scripts/run-bounded-task.sh npm --prefix frontend run build:commercial
./scripts/run-bounded-task.sh python3 scripts/test-container-nginx.py
./scripts/verify-container-images.sh
```

后端全量测试使用关闭 Surefire 进程检查器的命令：

```sh
./scripts/run-bounded-task.sh ./mvnw -q -Dsurefire.enableProcessChecker=none test
```

移动 WebView Bundle、Ant Design tree-shaking 和 Bundle 预算检查：

```sh
cd frontend
node scripts/verify-mobile-web-bundle.test.js
node scripts/antd-tree-shaking.test.js
node scripts/analyze-bundle.js
```

## 浏览器与移动门禁

浏览器 smoke 和 Core Web Vitals 使用 Playwright：

```sh
cd frontend
npm run test:commercial-browser-contract
npx playwright install chromium
npm run test:commercial-browser-smoke
npm run test:commercial-mobile-device-smoke
```

受支持的浏览器 runner 默认会把浏览器启动失败作为硬失败。仅在已确认 runner 缺少 Playwright 浏览器或平台不支持时，可用 `SHOPTEST_REQUIRE_BROWSER=0` 保留 soft gate 记录。发布 CI 应设置 `SHOPTEST_REQUIRE_BROWSER=1`。

Ubuntu ARM64 主机可能没有 Playwright 官方浏览器二进制。此时在 AMD64 CI runner 或支持 Playwright 的浏览器 runner 执行上述命令，保留输出作为发布证据。仓库内 Jest、TypeScript、生产构建、Nginx 路由和镜像校验仍可在 ARM64 主机执行。

实体设备门禁需要连接 Android 设备并启用 ADB：

```sh
node scripts/record-commercial-device-e2e.js
```

## 生产 readiness

默认命令会把生产 DNS、公开站点和真实供应商证据作为 soft gate 记录：

```sh
npm --prefix frontend run test:commercial-production-readiness
```

公开发布前，在已配置真实域名和供应商回调的 runner 上启用硬门禁：

```sh
SHOPTEST_REQUIRE_PRODUCTION=1 \
SHOPTEST_REQUIRE_COMMERCIAL_SHIP=1 \
npm --prefix frontend run test:commercial-production-readiness
```

不要把 origin IP 直连、模拟支付回调、Jest 页面测试或本地 APK 签名信息当作真实生产流量、供应商回调或实体设备验证的替代证据。
