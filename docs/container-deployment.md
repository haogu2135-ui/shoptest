# 容器化部署与模块边界

商城目前包含独立的 React 前端、Spring Boot 商城 API 和可选的 Spring Cloud Gateway。后端正在采用模块化单体边界：商品、分类和品牌能力通过 `CatalogModule`、购物车通过 `CartModule`、愿望清单通过 `WishlistModule`、通知通过 `NotificationModule`、优惠券钱包通过 `CouponModule`、评价通过 `ReviewModule`、物流查询通过 `LogisticsModule`、用户账户通过 `UserModule`、地址簿通过 `AddressModule`、客服通过 `SupportModule`、结算能力通过 `CheckoutModule`、订单门面通过 `OrderModule`、支付能力通过 `PaymentModule` 暴露，库存等领域仍在同一进程和数据库事务内；网关的领域路由目前都指向该 API，并不代表这些领域已经拆成独立微服务。新部署方案将前端和 API 分别构建为镜像，使用外部 MySQL、Redis；它不依赖 Nacos，也不修改现有线上部署文件。需要服务发现时，继续使用 `docs/nacos-gateway-setup.md` 中的网关方案。

## 准备与启动

需要 Docker Engine、Compose v2、可访问的 MySQL 8 和 Redis。数据库应提前创建，确保账号有 Flyway 迁移和应用运行所需权限，生产连接应启用并验证 TLS。按 `deploy/backend.container.env.example` 创建 `deploy/backend.container.env`，填写数据库、Redis、独立随机密钥和实际 HTTPS 域名。该文件被 Git 和 Docker 构建上下文忽略，不要放入镜像或提交仓库。首次管理员初始化使用临时 `ADMIN_BOOTSTRAP_TOKEN`，完成后清空并重建 API 容器；支付渠道、邮件和其他生产配置参见 `deploy/backend.env.example` 和支付部署文档。

Java 后端和 Gateway 镜像使用支持 ARM64 与 AMD64 的 Debian Temurin 11 JRE 基础镜像，并以非 root 的 `shoptest` 用户运行。部署到 ARM64 主机时，至少验证 `docker image inspect` 的 `Architecture` 为 `arm64`，以及容器配置的运行用户为 `shoptest`；不要改回不提供 ARM64 manifest 的 Alpine Java 标签。

```sh
cp deploy/backend.container.env.example deploy/backend.container.env
# 编辑 deploy/backend.container.env

docker compose -f deploy/docker-compose.container.yml config -q
docker compose -f deploy/docker-compose.container.yml up -d --build
docker compose -f deploy/docker-compose.container.yml ps
curl -fsS http://127.0.0.1:8088/healthz
curl -fsS http://127.0.0.1:8088/api/actuator/health
```

构建镜像后、启动生产服务前，可用只读检查确认三个镜像的架构、Java 容器非 root 用户和前端 `/healthz` 健康检查：

```sh
./scripts/verify-container-images.sh \
  --backend shoptest-backend:verification \
  --gateway shop-gateway:verification \
  --frontend shoptest-frontend:verification \
  --compose deploy/docker-compose.container.yml
```

脚本不会构建或启动容器；部署到其他架构时用 `--arch amd64` 或 `--arch arm64` 明确目标架构。

默认仅监听本机 `127.0.0.1:8088`，供已有 HTTPS 反向代理接入；可通过 `SHOP_BIND_IP` 和 `SHOP_HTTP_PORT` 修改。容器本身不终止 TLS；公开销售前应在可信代理配置有效证书、HTTPS 跳转、请求体大小、WebSocket 升级及超时，确保代理覆盖客户端传入的 `X-Forwarded-Proto` 和 `X-Forwarded-For`，且容器端口不可绕过该代理直接访问。根据实际 Docker 网络和可信代理地址配置 API 的 `TRUSTED_PROXY_IPS`，否则限流和审计可能将代理当成客户端；不要信任互联网来源的转发头。

前端以 `/api`、`/ws` 和 `/uploads` 同源访问 API；静态资源打包进镜像，API 上传文件保存在 `uploads` 命名卷。备份数据库与该卷，并测试恢复；更新镜像不会删除上传文件，`docker compose down -v` 会删除它。多实例部署需要共享文件存储和粘性 WebSocket 路由，并验证邮件、限流、支付回调和数据库事务；不要仅增加副本数就认定支持水平扩容。

```sh
docker compose -f deploy/docker-compose.container.yml logs -f backend
docker compose -f deploy/docker-compose.container.yml up -d --build frontend
docker compose -f deploy/docker-compose.container.yml down
```

生产环境应先在隔离环境执行前后端测试、类型检查、镜像构建及真实支付沙箱、订单、退款、上传和 WebSocket 回归，并检查数据库迁移与备份。镜像构建不运行测试；前端构建跳过 webpack 内置 TypeScript 检查，CI 必须独立运行 `npx tsc --noEmit`。新方案不自动发布，也不包含数据库、Redis 的高可用和备份策略。

不依赖 Docker 的代理路由回归可运行 `scripts/run-bounded-task.sh python3 scripts/test-container-nginx.py`，需要本机安装 nginx。该检查使用临时端口和模拟 API，不验证镜像构建或外部服务连接。
