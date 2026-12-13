# 商城发布核验记录

2026-12-13，当前结论：**暂不发布**。本记录不替代 [商用发布验证](commercial-verification.md) 中的验收步骤。

## 本轮核验

基线 `4f18b401`，仅做本地验证，未发布到生产。首轮全量测试后对组合包和登录合并分别做专项回归。不同批次的测试数有重叠，不累加。

| 检查 | 结果 | 范围 |
| --- | --- | --- |
| 前端 Jest | 330 组、2663 项通过 | 工具、API、入口及语言包 88 组 1039 项，组件和 hooks 109 组 541 项，页面三批分别为 53 组 412 项、53 组 482 项和 27 组 189 项。 |
| 前端 Jest 追加回归 | 31 组、327 项通过 | 商品列表、详情、组合包、购物车、抽屉，含新增 3 项；与首轮用例有重叠，不累加。 |
| 登录合并 Jest | 25 组、412 项通过 | 登录、请求序列化、访客合并、库存、稍后购买和三语词条同步。 |
| 套装 Jest | 33 组 489 项、4 组 180 项、10 组 194 项分别通过 | 规格与购物车、三语错误提示及后台编辑。覆盖自定义扣库存件数、清空恢复自动计算和保留关联商品 ID。各批有重叠。 |
| 商品规格 Jest | 10 组 365 项通过 | 保存 100 项规格、1000 字符翻译，超限拒绝提交；重复和不完整的规格修正后只保存一次。覆盖三语导入报错及顾客套装变更提示。 |
| 登录合并 Maven | 5 组、35 项通过，0 跳过 | H2 MySQL 模式运行 V25 与实际 MyBatis 映射，覆盖两次并发登录、账号隔离、数量增量、库存恢复、删除后重放、事务回滚及写入失败。未验证生产 MySQL。 |
| 结账 Jest | 14 组 347 项、5 组 228 项分别通过 | 结账总额变化、旧单重放、配送报价与三语提示。首页等页面批次中 21 组通过，另 1 组源码规范初测失败，修正两个错误绑定后在 5 组回归中通过。 |
| 首页预览 Jest | 4 组 18 项通过 | 点击折扣商品预览并选规格，检查访客加购函数收到仅序列化一次的选项，未调用实际写入。 |
| 快速加购 Jest | 16 组 374 项、5 组 217 项分别通过 | 首页预览提交规格价、库存、图片和 SKU，列表单件和套装切换、库存不足、切换后折扣、重置规格还原基础价，以及仅提供 SKU 时推导规格组。各批有重叠。 |
| TypeScript | 80 个文件，0 项错误 | 对累计改动的 TS 和 TSX 文件单独执行语法和语义检查。低内存生产构建本身不执行类型检查。 |
| 后端 Maven | 339 组、1840 项通过，0 跳过 | 按本次全量及独立凭证检查生成的 XML 汇总。覆盖结账改价、运费策略、套装导入、商品列表与详情、收藏和浏览记录。H2 退出时有连接释放告警，无失败用例。套装退货使用 H2 和实际 MyBatis 映射，未在 MySQL 执行 V26，未连接生产库。 |
| 基础设施 | 3 个镜像校验、11 项 Nginx 测试通过 | 仅检查本机已有镜像和容器配置，不证明正式域名已切换。 |
| 隔离生产构建 | 通过，入口 `main.54fac6ff.js` | 包体积强制检查通过，初始 JS 144.1 KB gzip、CSS 18.9 KB gzip。 |
| Chromium 列表快速加购 | 西语 320×568、英语 390×844、中文 1280×800 通过 | 规格 M 单件价 140、库存 1 件，切到两件套不可提交；改选 L 重新打开默认单件价 155，切换套装后显示 210，购物车实际保存 SKU L1、套装模式、数量 1、可售 1。检查弹窗和按钮横向裁切。模拟商品接口，本地访客购物车。 |
| WebView 文件比对 | 校验脚本测试通过，旧 APK 不通过 | 本次构建的 185 个资源在临时 ZIP 中逐字节比对通过；测试覆盖清单相同但缺文件、同长度的旧 JS 或 CSS、入口顺序改变。临时归档不是可安装 APK。 |
| Chromium 结账改价 | 西语 320×568、英语 390×844、中文 1280×800 通过 | 停用全店免邮，实点提交两件共 1000 加运费 30，模拟 409，弹窗对比 MXN 1030 和 1040，英文同时显示换算价。核对横向裁切、返回购物车仍有两件、地址草稿保留、无待付款快照和支付请求。网络拦截，未人工审图。 |
| Chromium 规格编辑 | 西语 320×568、英语 390×844、中文 1280×800 通过 | 同名规格提示在视口内且未裁切，无保存请求。修正后仅一次 PUT，保留两项规格、719 字符的西语描述和编辑区未展示的法语名称。只检查模拟接口请求体，不证明后端已落库。 |
| Chromium 套装后台 | 西语 320×568、英语 390×844、中文 1280×800 通过 | 模拟 18 件库存，自定义每套 2 件改为 4 件，可售数由 9 变 4。移动端清空后按清单 3 件恢复 6 套。检查输入区横向溢出及浏览器发出的 PUT，桌面提交 4，移动端不提交覆盖值，均保留关联商品 ID。请求由本地拦截，未做人工视觉评审。 |
| Chromium 登录重试 | 西语 320×568、英语 390×844、中文 1280×800 通过 | 结账恢复与换规格后，模拟第一次登录合并已提交但响应中断，第二次登录传入相同源行号及规格。本地购物车只在确认后清空，模拟账户仍为两件，登录按钮未超出屏幕。未调用真实登录服务。 |
| Chromium 本地交互 | 西语 320×568、英语 390×844、中文 1280×800 通过 | 加载最终压缩产物验证结账按钮文字、44 px 最小高度、无横向溢出、确认前不提交、仅一次撤销、恢复两件商品并清除快照。验证库存不足禁用保存、写入失败保留原规格、重试后数量与价格正确、抽屉双向换规格。两包各两件时，三件库存不可保存，五件库存可保存，小计 420，保存后仍是两包，库存提示和小计未裁切。模拟 API，未做人工视觉评审。 |
| 发布证据脚本 | 本地断言通过，严格检查未通过 | 仅 4/25 项通过，均为原安卓包本地文件、完整性或元数据检查。其余含跳过、不可达及未提供证据，不能视作通过。 |

复验前后端时在仓库根目录串行运行：

```sh
for scope in 'src/(utils/|api/|locales/|[^/]+\.test\.)' 'src/(components|hooks)/' 'src/pages/[a-iA-I]' 'src/pages/[j-pJ-P]' 'src/pages/[q-zQ-Z]'; do
  scripts/run-bounded-task.sh env CI=true NODE_OPTIONS=--max-old-space-size=610 npm --prefix frontend test -- --runInBand "$scope" --silent --no-color || break
done
scripts/run-bounded-task.sh env CI=true NODE_OPTIONS=--max-old-space-size=610 npm --prefix frontend test -- --runInBand 'src/(.*[Cc]art|.*[Bb]undle|.*[Pp]roductDetail|.*[Pp]roductList)' --silent --no-color
scripts/run-bounded-task.sh env CI=true NODE_OPTIONS=--max-old-space-size=610 npm --prefix frontend test -- --runInBand 'src/(api/index.test|utils/guestCart|pages/Login.test|hooks/useAuth.test|locales/|.*[Cc]art|.*[Ss]aveForLater)' --silent --no-color
scripts/run-bounded-task.sh env CI=true NODE_OPTIONS=--max-old-space-size=610 npm --prefix frontend test -- --runInBand 'src/(pages/ProductManagement|utils/bundle|api/index.test|locales/|utils/apiError|utils/commercial(Ux|Ops)Guard)' --silent --no-color
scripts/run-bounded-task.sh env GIT_CONFIG_COUNT=2 GIT_CONFIG_KEY_0=grep.threads GIT_CONFIG_VALUE_0=1 GIT_CONFIG_KEY_1=core.packedGitLimit GIT_CONFIG_VALUE_1=32m MAVEN_OPTS='-Xmx310m -XX:ActiveProcessorCount=1' ./mvnw -o -q -DforkCount=0 -Dmaven.test.redirectTestOutputToFile=true -Dtest=SensitiveCredentialLeakContractTest test
scripts/run-bounded-task.sh env MAVEN_OPTS='-Xmx390m -XX:ActiveProcessorCount=1 -Dspring.test.context.cache.maxSize=2' ./mvnw -o -q -DforkCount=0 -Dmaven.test.redirectTestOutputToFile=true '-Dtest=!SensitiveCredentialLeakContractTest' test
```

## 必须先解决的外部条件

| 项目 | 本次证据 | 复核条件 |
| --- | --- | --- |
| 域名和站点 | 本机解析 `petsanything.com` 返回 `ENOTFOUND`。本机 HTTPS 以该域名访问返回非商城 JSON，不能用 HTTP 200 或该响应的性能指标证明商城可用。 | 确认正式域名、部署主机及证书，在真实访问路径验证商城 HTML、商品和支付渠道、首屏性能。不要直接覆盖其他站点。 |
| 支付 | 缺少生产审计导出及供应商投递记录。 | 授权运维核对真实支付、退款与回调记录，确认订单和库存一致。使用私有 `SHOPTEST_WEBHOOK_EVIDENCE_FILE`，不提交凭证或交易明细。 |
| Android | `1.0.173` 的 APK 哈希与本地发布清单一致。SDK 36.1.0 `apksigner verify --print-certs` 通过，单张证书指纹与本地清单一致。但 WebView 入口为 `main.50e4e637.js`，与隔离构建 `main.54fac6ff.js` 不符。默认移动工程目录 `/home/guhao/shoptest-mobile` 不存在。 | 提供移动工程和签名环境，使用待发布 Web 构建生成同版 APK。独立核对受信任的发布证书和资源后，用授权实体设备安装、启动并验证完整购物流程。 |

## 回归范围

- 先部署支持 `expectedTotalAmount` 的后端，再部署前端。会员和访客提交确认的 MXN 金额，服务端仍以锁定的商品、运费和实际优惠为准。价差返回不缓存的 `409 CHECKOUT_TOTAL_CHANGED`，保留购物车和地址草稿，不创建支付。旧客户端不传金额时不受保护；旧单重放应返回原单，金额不一致时前端不得自动发起支付。访客用例通过 Spring 事务代理和模拟仓库写入 H2 标记表验证回滚；预发布仍需核对真实订单、库存、优惠券和重试结果。
- 检查全店免邮门槛为负、零、正的配置。负数停用全店满额免邮，单品包邮仍生效；零为全免，正数向上取整至分。运费非负且四舍五入至分。核对公共配置、商品页、购物车、结账和秒杀订单，确认停用时不再出现已免邮或还差零元的提示。
- 直接保存、CSV 预览和正式导入均应拒绝启用状态下无有效清单、库存单位不为正整数、单项数量超出 1 至 99、价格超限或精度不合法的套装。CSV 错误字段为 `specifications`，原始错误中的数组下标从 0 开始，页面的清单位置从 1 开始。测试走实际 CSV 解析，使用模拟仓库验证无写入；预发布还需验证真实数据持久化和重新读取。
- 登录合并发布前，先在预发布 MySQL 验证 `V25__guest_cart_merge_receipts.sql`、并发锁及回滚，再按迁移、后端、前端的次序发布。未操作线上数据库。`sourceLineId` 为可选字段；旧客户端及上线前未留记录的合并不能追溯去重。`addedQuantity` 表示本次新增件数，`merged` 包括已确认的重试行。仅保存账户、源行号、商品、规格摘要与已处理数量；与账户一起删除，不因清空购物车删除。上线前评估记录增长和保留策略。
- 手动取消和过期取消必须在锁定订单后核对支付流水。即使订单仍显示待付款，已有付款、待核对、退款中或已退款流水时也不得直接取消和释放库存。待发货的免退款取消只接受明确的零金额，锁定后再次核对。
- 预发布 MySQL 按顺序验证 V25 和 `V26__order_item_stock_units.sql`，核对列类型、空值、重复执行及大表锁耗时，再部署后端、前端。新订单记录 `stock_units_per_quantity`；旧订单无快照时沿用当前商品规则，改过套装配置的历史订单需人工核对。不能用当前配置批量回填。
- 商品接口返回 `bundle.stockUnits` 和 `bundle.stockUnitsAutomatic`。按各规格分别向下取整计算可售套数，库存流水记录实际件数。验证两包各三件、两种规格共九件时，预扣后剩三件；改为每包五件后退一包应恢复三件，重复操作不再入库，停用套装后退另一包应恢复至九件。
- 会员与访客结账撤销需先部署 `POST /api/orders/{id}/cancel-pending` 和 `POST /api/orders/guest/{id}/cancel-pending`。不要回退到允许发起退款的通用取消接口。后端检查订单归属，非待付款订单应拒绝；最终更新仍由服务层锁定订单并校验状态。
- 支付渠道首次加载或重试时，不应出现支付故障提示或允许提交。手动重试应重新请求。创建支付后，已失效的链接不得继续打开，已付款、退款中、已退款及待核对状态不得重试支付。
- 撤销确认前不发请求。成功后清除订单恢复快照；恢复商品部分失败应提示核对购物车，不要再次取消或重复加购。
- 访客购物车写入失败时不得显示成功或丢失原商品。移回稍后购买商品要同时核对两份列表，登录合并响应缺失或失败行不完整时保留本地记录。
- 更换规格前预览合并数量与小计，目标库存不足时禁止保存，不能以删除原商品或缩减数量代替更换规格。校验页面和抽屉两个入口。
- 隔离浏览器测试使用模拟数据，数据库、真实支付供应商、移动真机及正式站点必须独立验收。容器检查仅核验机器上已有镜像，不证明已部署当前源码。
