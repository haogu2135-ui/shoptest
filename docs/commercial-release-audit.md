# 商城发布核验记录

2026-12-13，当前结论：**暂不发布**。本记录不替代 [商用发布验证](commercial-verification.md) 中的验收步骤。

## 本轮核验

基线 `4f18b401`，仅做本地验证，未发布到生产。以下是针对本次改动的回归，不代表仓库全量测试。

| 检查 | 结果 | 范围 |
| --- | --- | --- |
| 前端 Jest | 36 组、901 项通过 | 结账、订单追踪、个人中心、访客购物车、支付恢复、API、语言包和商用守卫。最后的窄屏 CSS 修正另用 Chromium 检查。 |
| TypeScript | 26 个文件，0 项错误 | 对本轮改动的 TS 和 TSX 文件单独执行语法和语义检查。低内存生产构建本身不执行类型检查。 |
| 后端 Maven | 2 组、19 项通过 | `OrderControllerGuestAccessTokenTest` 和 `OrderControllerGuestAfterSaleAccessTest`，含会员、访客待支付取消和已支付冲突；模拟服务层，不连接生产库。 |
| 基础设施 | 3 个镜像校验、11 项 Nginx 测试通过 | 仅检查本机已有镜像和容器配置，不证明正式域名已切换。 |
| 隔离生产构建 | 通过，入口 `main.05612d7f.js` | 包体积强制检查通过，初始 JS 142.8 KB gzip、CSS 18.9 KB gzip。Ant Design 引入策略、移动包比对脚本、浏览器检查脚本自测通过。 |
| Chromium 本地交互 | 西语 320×568、英语 390×844、中文 1280×800 通过 | 修复西语撤销按钮文字宽 253 px、可用宽 217 px 的裁切问题后，直接加载最终压缩产物验证按钮文字、44 px 最小高度、无横向溢出、确认前不提交、仅一次撤销、恢复两件商品并清除快照。未做人工视觉评审。 |
| 发布证据脚本 | 本地断言通过，严格检查未通过 | 仅 4/25 项通过，均为原安卓包本地文件、完整性或元数据检查。其余含跳过、不可达及未提供证据，不能视作通过。 |

复验前后端时在仓库根目录串行运行：

```sh
scripts/run-bounded-task.sh env CI=true npm --prefix frontend test -- --runInBand 'Checkout|api/index.test.ts|commercialPerformanceGuard|localesParity|commercialOpsGuard|commercialUxGuard|OrderTracking|Profile|guestCart|paymentRecovery|PaymentInstructions' --silent --no-color
scripts/run-bounded-task.sh env MAVEN_OPTS='-Xmx450m -XX:ActiveProcessorCount=1' ./mvnw -o -q -Dsurefire.enableProcessChecker=none -Dmaven.test.redirectTestOutputToFile=true -Dtest=OrderControllerGuestAccessTokenTest,OrderControllerGuestAfterSaleAccessTest test
```

## 必须先解决的外部条件

| 项目 | 本次证据 | 复核条件 |
| --- | --- | --- |
| 域名和站点 | 本机解析 `petsanything.com` 返回 `ENOTFOUND`。本机 HTTPS 以该域名访问返回非商城 JSON，不能用 HTTP 200 或该响应的性能指标证明商城可用。 | 确认正式域名、部署主机及证书，在真实访问路径验证商城 HTML、商品和支付渠道、首屏性能。不要直接覆盖其他站点。 |
| 支付 | 缺少生产审计导出及供应商投递记录。 | 授权运维核对真实支付、退款与回调记录，确认订单和库存一致。使用私有 `SHOPTEST_WEBHOOK_EVIDENCE_FILE`，不提交凭证或交易明细。 |
| Android | `1.0.173` 的 APK 哈希与本地发布清单一致，但 WebView 入口为 `main.50e4e637.js`，与最终隔离构建的 `main.05612d7f.js` 不符，主样式和入口清单也不同。默认移动工程目录 `/home/guhao/shoptest-mobile` 不存在。 | 提供移动工程和签名环境，使用待发布 Web 构建生成同版 APK。核对签名和资源后，用授权实体设备安装、启动并验证完整购物流程。 |

## 回归范围

- 会员与访客结账撤销需先部署 `POST /api/orders/{id}/cancel-pending` 和 `POST /api/orders/guest/{id}/cancel-pending`。不要回退到允许发起退款的通用取消接口。后端检查订单归属，非待付款订单应拒绝；最终更新仍由服务层锁定订单并校验状态。
- 支付渠道首次加载或重试时，不应出现支付故障提示或允许提交。手动重试应重新请求。创建支付后，已失效的链接不得继续打开，已付款、退款中、已退款及待核对状态不得重试支付。
- 撤销确认前不发请求。成功后清除订单恢复快照；恢复商品部分失败应提示核对购物车，不要再次取消或重复加购。
- 隔离浏览器测试使用模拟数据，数据库、真实支付供应商、移动真机及正式站点必须独立验收。容器检查仅核验机器上已有镜像，不证明已部署当前源码。
