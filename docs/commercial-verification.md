# 商用发布验证

商用发布验证分为仓库内门禁和外部环境门禁。仓库内门禁可以在本地或 CI 执行，外部环境门禁需要真实 DNS、支付供应商、HTTPS、Redis、MySQL 和实体 Android 设备。

## 仓库内门禁

在隔离 CI 工作副本的项目根目录执行。`build:commercial` 会同步并删除 `frontend/build` 中的旧文件，还会调整文件归属；不要在正被 Nginx 使用的工作副本直接执行。线上双核主机只允许在独立副本内串行运行限额任务，不启动开发服务器。低内存构建跳过独立类型检查，CI 须另行执行 TypeScript 检查。

```sh
./scripts/run-bounded-task.sh npm --prefix frontend test -- --runInBand
./scripts/run-bounded-task.sh npm --prefix frontend run build:commercial
./scripts/run-bounded-task.sh python3 scripts/test-container-nginx.py
./scripts/run-bounded-task.sh ./scripts/verify-container-images.sh
```

后端全量测试使用关闭 Surefire 进程检查器的命令：

```sh
./scripts/run-bounded-task.sh ./mvnw -q -Dsurefire.enableProcessChecker=none test
```

移动 WebView Bundle、Ant Design tree-shaking 和 Bundle 预算检查：

```sh
./scripts/run-bounded-task.sh node frontend/scripts/verify-mobile-web-bundle.test.js
./scripts/run-bounded-task.sh node frontend/scripts/commercial-production-readiness.test.js
./scripts/run-bounded-task.sh node frontend/scripts/antd-tree-shaking.test.js
./scripts/run-bounded-task.sh env BUNDLE_ANALYZE_ENFORCE=true node frontend/scripts/analyze-bundle.js
```

## 浏览器与移动门禁

浏览器 smoke 和 Core Web Vitals 使用 Playwright。以下命令仅供隔离 CI 使用，测试地址必须指向已授权的验收环境：

```sh
cd frontend
npm run test:commercial-browser-contract
npx playwright install chromium
npm run test:commercial-browser-smoke
npm run test:commercial-mobile-device-smoke
```

构建完成后，可在仓库根目录运行 `scripts/run-bounded-task.sh env HOME="$HOME" node frontend/scripts/checkout-recovery-smoke.js`，无需启动服务器。可用 `SHOPTEST_CHECKOUT_BUILD` 指向隔离构建目录，`SHOPTEST_CHECKOUT_SCREENSHOTS` 指向私有截图目录。此检查使用模拟访客订单，覆盖支付撤销和购物车恢复，不代表真实支付验收。部署时先更新后端，确保会员和访客的 `cancel-pending` 接口可用，再更新前端。

受支持的浏览器 runner 默认会把浏览器启动失败作为硬失败。仅在已确认 runner 缺少 Playwright 浏览器或平台不支持时，可用 `SHOPTEST_REQUIRE_BROWSER=0` 保留 soft gate 记录。发布 CI 应设置 `SHOPTEST_REQUIRE_BROWSER=1`。

Ubuntu ARM64 主机可能没有 Playwright 官方浏览器二进制。此时在 AMD64 CI runner 或支持 Playwright 的浏览器 runner 执行上述命令，保留输出作为发布证据。仓库内 Jest、TypeScript、生产构建、Nginx 路由和镜像校验仍可在 ARM64 主机执行。

实体设备门禁需要连接已授权的 Android 真机并启用 ADB。命令会安装并启动发布包，默认将记录写入 `~/.shoptest/device-e2e-evidence.json`，可通过 `SHOPTEST_DEVICE_E2E_EVIDENCE` 指定私有路径。不要把记录放在 `public` 或网站目录。安装启动通过后仍需在设备上实际验证浏览、下单和支付返回。

```sh
node scripts/record-commercial-device-e2e.js
```

## 生产 readiness

默认命令会把生产 DNS、公开站点和真实供应商证据作为 soft gate 记录：

```sh
npm --prefix frontend run test:commercial-production-readiness
```

公开发布前，由有支付管理权限的运维人员从生产 `GET /api/payments/webhook-evidence` 导出最新 JSON 到私有路径，并与供应商后台真实投递记录核对。不要将管理员凭证放入验证脚本。严格模式不发模拟回调。仅在隔离测试环境中，非严格模式可同时指定 `SHOPTEST_ALLOW_TEST_WEBHOOKS=1` 和带端口的本机回环 HTTP 地址 `SHOPTEST_UI_BASE`。在已配置真实域名和供应商回调的 runner 上启用硬门禁：

```sh
SHOPTEST_REQUIRE_PRODUCTION=1 \
SHOPTEST_REQUIRE_COMMERCIAL_SHIP=1 \
SHOPTEST_WEBHOOK_EVIDENCE_FILE="$HOME/.shoptest/webhook-evidence.json" \
npm --prefix frontend run test:commercial-production-readiness
```

不要把 origin IP 直连、模拟支付回调、Jest 页面测试或本地 APK 签名信息当作真实生产流量、供应商回调或实体设备验证的替代证据。
