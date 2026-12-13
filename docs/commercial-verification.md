# 商用发布验证

商用发布验证分为仓库内门禁和外部环境门禁。仓库内门禁可以在本地或 CI 执行，外部环境门禁需要真实 DNS、支付供应商、HTTPS、Redis、MySQL 和实体 Android 设备。

## 测试站购物流程

在测试站 `shoptest.petsanything.com` 部署前后端后执行：

```sh
scripts/run-bounded-task.sh env HOME="$HOME" node frontend/scripts/staging-catalog-smoke.js
```

该脚本使用真实 HTTPS 和商品 API，要求测试库中 `scripts/bundle_product_samples.sql` 的 9101 号商品在售、有库存，保留中西文翻译和套装选项。分别以 390px 西语、1366px 中文验证商品详情与列表名称、选购按钮、访客加购、刷新库存后的名称、进入结算及页面宽度。使用临时浏览器会话，不提交订单，不证明真实支付、退款或正式站点可用。不得向生产库导入样例数据。

结算请求还必须返回至少一个渠道，且所有渠道的结算币种均为 MXN。商品外币价格仅供参考；目前订单不保存成交汇率，不能直接将 MXN 数值用于 CNY 等其他币种。此检查不确认供应商能够实际扣款。

## 访客再次购买

```sh
scripts/run-bounded-task.sh env HOME="$HOME" node frontend/scripts/staging-reorder-smoke.js
```

脚本在临时浏览器中模拟已完成的访客订单和首次库存查询 503，拦截站内 API 写请求。重试读取测试站 9101 号商品的真实价格与库存，要求至少可售两套。中文桌面与西语手机均验证失败提示、原购物车不变、合并时仅新增一套、变价及数量提示。可指定 `SHOPTEST_CHECKOUT_BUILD` 为候选静态资源的绝对目录。该检查不验证订单查询后端、真实撤单或登录用户的再次购买。

## 测试站首页

```sh
scripts/run-bounded-task.sh env HOME="$HOME" node frontend/scripts/staging-home-smoke.js
```

首页主推商品须为上述样例套装。使用 320、390、768、1366 像素视口检查三语标题、首屏文案与按钮尺寸。点击推荐区的规格选择按钮后，核对详情页商品名称和套装状态，确认未直接将单品加入访客购物车。

## 套装购买方式

```sh
scripts/run-bounded-task.sh env HOME="$HOME" node frontend/scripts/staging-choice-smoke.js
```

使用有库存的 9101 和 9102 号样例商品。中文桌面与西语手机模拟视口各检查比价、浏览历史、空购物车推荐和到货提醒。脚本在临时访客会话中预置浏览记录及本地提醒，不创建账户或订单。检查套装比价、差异筛选、批量加购禁用，以及跳转后切换套装和单品的价格与购物车状态。发布前可设置 `SHOPTEST_CHOICE_BUILD` 指向候选构建的绝对路径，让浏览器使用本地 HTML、JS、CSS 和真实测试站 API；发布后需去掉该变量复测。

## 测试站搜索

```sh
scripts/run-bounded-task.sh env HOME="$HOME" node frontend/scripts/staging-search-smoke.js
```

使用上述样例数据，在桌面浏览器依次检查中文、西语、英文热搜、关键词联想和商品跳转，包含带重音的西语输入。另用 320 像素西语和 390 像素中文的模拟触摸视口检查联想项宽度及点按跳转。核对中文分类“美容清洁套装”命中 9104 号商品，且列表总数与筛选计数一致。只读，不下单。

## 后台退款确认

```sh
scripts/run-bounded-task.sh env HOME="$HOME" SHOPTEST_CHECKOUT_BUILD=/var/www/shopstage node frontend/scripts/admin-refund-smoke.js
```

对账场景使用已取消订单：订单金额 199.50 MXN、付款记录 180.00 MXN、已退 50.00 MXN。检查多笔候选付款禁止确认、64 位交易号及 128 位渠道编号可读、130.01 MXN 无法提交、留空确认仅发送剩余的 130.00 MXN 且不重复补库存。此为模拟接口断言，不会发起外部退款。

可将 `SHOPTEST_CHECKOUT_BUILD` 改为候选构建目录。脚本只读取静态文件，浏览器拦截所有请求，在 320px 西语、390px 英语和 1280px 中文下模拟访客买两件退一件。核对整单余额 149.50 MXN、单件估算 99.75 MXN、申请明细及后台预填金额；再检查清空金额、超出申请范围、错误提示、弹窗宽度、已用凭证和重新确认，断言只提交一次 75.25 MXN 的部分退款。无需管理员密码，不写测试库，也不代表已完成真实渠道对账。`OrderBundleRestockIntegrationTest` 单独使用 H2 验证会员和访客的套装申请，比较申请前预览和从已保存明细计算的后台金额，并检查库存回补。

## 测试站退货文案

```sh
scripts/run-bounded-task.sh env HOME="$HOME" node frontend/scripts/staging-policy-smoke.js
```

在 320、390、1024 和 1366 像素宽度下核对商品详情、默认公告栏和退货期限。中文桌面和西语窄屏读取实际配置；西语平板与英文手机分别在浏览器内覆盖 `returnWindowDays` 为 14 和 0，不修改服务端配置。0 表示不展示可申请天数。此检查不提交退货或退款。

## 访客结算恢复

```sh
scripts/run-bounded-task.sh env HOME="$HOME" node frontend/scripts/staging-checkout-recovery-smoke.js
```

临时访客购物车预置 9101 号套装的旧价格及超出库存的数量。中文桌面模拟批量商品接口 503，西语手机模拟格式错误的成功响应。检查故障和重试等待期间不展示提交入口，购物车不丢失；重试读取测试站实际价格和库存，核对完整套数与邮箱草稿。最后只在浏览器中模拟库存不足一套，确认无法下单。拦截订单与支付写请求，不证明真实付款。发布前可设置 `SHOPTEST_CHECKOUT_BUILD` 为候选构建绝对路径，发布后去掉该变量复测。

## 测试站下单与撤销

仅在确认 `shoptest.petsanything.com` 指向隔离测试库、禁用外部收款和通知、无人同时修改样例库存后运行。**每次会保留一笔已取消的测试订单和访客记录**。要求 9101 号套装售价 159.90 MXN、运费 30 MXN、每套占用 4 件库存。

```sh
scripts/run-bounded-task.sh env HOME="$HOME" SHOPTEST_ALLOW_STAGING_ORDER=1 node frontend/scripts/staging-order-smoke.js
```

浏览器在付款创建请求离开页面前返回模拟 503，其余下单、同一幂等键重试、查单及撤销均使用测试站实际接口。核对中文商品快照、最终金额、仅扣一次库存、撤销后恢复整套商品与库存。如进程被强制终止，须在测试后台核对本次 `Staging Test` 待付款订单，不能直接改库存。此项不验证支付供应商或退款。

## 会员订单重购

沿用上节隔离条件。每次会注册一个随机普通会员，保留一笔取消订单与相关审计记录。仅用 9101 号商品，要求至少 8 件库存，两套含运费合计 349.80 MXN。测试中不提交支付，结束时清空该独立会员的购物车。异常中断时请在测试后台核对 `Staging Reorder Test` 的待付款订单。

```sh
scripts/run-bounded-task.sh env HOME="$HOME" SHOPTEST_ALLOW_STAGING_ORDER=1 node frontend/scripts/staging-member-reorder-smoke.js
```

390px 西语浏览器登录，使用会员 API 下单、撤单并核对库存。预放单品使剩余库存仅可再购一套，在会员订单卡片上模拟预览 503 及错误小计，确认均未写入购物车。随后使用真实预览，核对可加数量、价格、确认按钮和确认后实际新增数量。可设置 `SHOPTEST_CHECKOUT_BUILD` 为候选构建绝对路径。此检查不验证已付款订单、支付回调或退款。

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

在安装了 MySQL 8.4 的 Linux 主机上执行离线 SQL 测试：`scripts/run-bounded-task.sh node scripts/test-mysql-migrations.js`。脚本使用临时数据目录和 `mysqld --no-defaults --initialize-insecure --skip-networking`，仅在初始化期间执行 SQL 后退出，不使用线上连接配置。此测试不代替在预发布环境按实际数据库版本、数据规模和 Flyway 记录验证升级、并发和锁等待。

移动 WebView Bundle、Ant Design tree-shaking 和 Bundle 预算检查：

```sh
./scripts/run-bounded-task.sh node frontend/scripts/verify-mobile-web-bundle.test.js
./scripts/run-bounded-task.sh node frontend/scripts/verify-android-release.test.js
./scripts/run-bounded-task.sh node frontend/scripts/commercial-production-readiness.test.js
./scripts/run-bounded-task.sh node frontend/scripts/antd-tree-shaking.test.js
./scripts/run-bounded-task.sh env BUNDLE_ANALYZE_ENFORCE=true node frontend/scripts/analyze-bundle.js
```

## 浏览器与移动门禁

用待发布构建核对候选 APK，避免脚本默认读取其他版本的 `frontend/build`：

```sh
scripts/run-bounded-task.sh node frontend/scripts/verify-mobile-web-bundle.js "$WEB_BUILD_DIR" "$RELEASE_APK"
```

使用 `unzip` 读取 APK 内的清单，核对入口顺序、`index.html` 和清单列出的每个文件的实际字节。单文件上限为 32 MiB。此检查不覆盖清单外资源或原生代码，不证明签名可信。还需用发布环境的签名验证工具核对签名和预期证书指纹，并独立完成以下真机验收。

浏览器 smoke 和 Core Web Vitals 使用 Playwright。以下命令仅供隔离 CI 使用，测试地址必须指向已授权的验收环境：

```sh
cd frontend
npm run test:commercial-browser-contract
npx playwright install chromium
npm run test:commercial-browser-smoke
npm run test:commercial-mobile-device-smoke
```

构建完成后，可在仓库根目录运行 `scripts/run-bounded-task.sh env HOME="$HOME" node frontend/scripts/checkout-recovery-smoke.js`，无需启动服务器。可用 `SHOPTEST_CHECKOUT_BUILD` 指向隔离构建目录，`SHOPTEST_CHECKOUT_SCREENSHOTS` 指向私有截图目录。此检查拦截所有请求，覆盖三语后台编辑、规格校验、套装库存预览和保存请求、访客支付撤销、购物车恢复、换规格及登录合并断线重试。它不验证真实账户权限、数据库写入或支付。部署前按[发布核验记录](commercial-release-audit.md)复验 V25/V26，再更新后端，确保会员和访客的 `cancel-pending` 接口及套装库存字段可用，最后更新前端。

同一脚本还会验证结账改价保护、地址草稿保留、商品列表快速加购的单件与套装切换、按所选规格库存禁用提交，以及访客购物车保存的 SKU 和套价。

支付方式重选：模拟之前选择的 OXXO 下线、仅剩 Stripe，核对三语提示、付款候选项均未选中、点击主按钮聚焦候选项且不创建订单。按空格确认新渠道，刷新后检查选中状态和模拟下单请求中的支付方式。

受支持的浏览器 runner 默认会把浏览器启动失败作为硬失败。仅在已确认 runner 缺少 Playwright 浏览器或平台不支持时，可用 `SHOPTEST_REQUIRE_BROWSER=0` 保留 soft gate 记录。发布 CI 应设置 `SHOPTEST_REQUIRE_BROWSER=1`。

Ubuntu ARM64 主机可能没有 Playwright 官方浏览器二进制。此时在 AMD64 CI runner 或支持 Playwright 的浏览器 runner 执行上述命令，保留输出作为发布证据。仓库内 Jest、TypeScript、生产构建、Nginx 路由和镜像校验仍可在 ARM64 主机执行。

以下命令仅在独立 Android 发布工作站、仓库根目录执行。安装 SDK build-tools，设置 `ANDROID_HOME`，从发布方独立核实的证书或受保护的 CI 配置提供 `MOBILE_RELEASE_CERTIFICATE_SHA256`。禁止从待验包或同目录清单自动取得信任指纹。将 `SHOPTEST_RELEASE_WEB_BUILD` 指向待发布网页构建的绝对路径，否则使用 `frontend/build`。脚本核对版本化 APK 文件、大小、哈希、内嵌网页内容，以及 `apksigner` 的单签名证书和 `aapt` 读取的包名、版本号。任一不符时不会调用 ADB。

```sh
export SHOPTEST_RELEASE_WEB_BUILD="$WEB_BUILD_DIR"
node frontend/scripts/verify-android-release.js
node frontend/scripts/record-commercial-device-e2e.js --confirm-shopping
```

使用已授权的 Android 实体设备和交互终端；有多台设备时设置 `SHOPTEST_DEVICE_SERIAL`。命令会安装并启动发布包。默认记录路径为 `~/.shoptest/device-e2e-evidence.json`，可通过 `SHOPTEST_DEVICE_E2E_EVIDENCE` 指定私有路径，不要将记录放在网站目录。仅安装和启动时记录为 `passed: false`，不能通过商用验收。使用 `--confirm-shopping` 后，在授权沙箱逐项验证商品浏览、加购与行金额、下单及总额、支付返回后同一订单仅支付一次，每一步核对无误才输入 `PASS`。退出或中断不算通过。该记录是人工确认，不替代供应商对账。不要在此步骤操作真实资金或输入订单、顾客、支付信息。验收 CI 须使用同一网页构建、APK、证书指纹及对应的私有验收记录。

## 生产 readiness

审计导出必须在 24 小时内生成。生产支付渠道接口中启用的 `STRIPE`、`MERCADO_PAGO` 分别要求最近 14 天内有 `lastMatchedProviderSuccessAt`，且不晚于导出时间。该时间仅来自被接受、来源分类为 `PROVIDER_LIKE` 且关联付款 ID 的持久审计事件；本机签名请求、未匹配付款的通知、其他渠道成功或旧导出均不能代替。无法识别支持的渠道时不自动放行。该分类不证明资金已结算，仍需核对生产来源及供应商记录。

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
