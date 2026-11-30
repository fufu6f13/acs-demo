# ACS Demo

**MS-5T18 门禁管理系统 · React 前端演示与接口联调项目**

当前设备功能通过无 Token 的开发预览模式连接 Go 测试服务，正式认证联调尚未完成。

本项目基于 `acs-contract` 提供的 OpenAPI 接口契约，用于 ACS Web 前端页面开发、UI/UX 验证及 Go 后端接口联调。当前重点为管理员登录、后台公共布局、门点设备管理及设备发现与认领流程，尚非完整产品版本。

## 1. 技术栈

| 项目 | 技术 / 版本 |
| --- | --- |
| 前端框架 | React 18.3.1 |
| 开发语言 | TypeScript 6.0.3 |
| 构建工具 | Vite 6.4.6 |
| 路由 | React Router DOM 6.30.1 |
| 样式 | Tailwind CSS 3.4.19、CSS Design Tokens |
| API 客户端 | openapi-fetch 0.17.0 |
| API 类型生成 | openapi-typescript 7.13.0 |
| 契约检查 | Redocly CLI 2.79.0 |
| 二维码 | qrcode.react 4.2.0 |
| 开发环境 | Node.js 24.22.2、pnpm 10.28.0 |

版本以 `package.json` 和锁定文件为准。

## 2. 当前功能

| 模块 | 当前开发内容 |
| --- | --- |
| 登录 | 管理员账号密码登录、TOTP 双因素验证流程、退出登录 |
| 会话与权限 | JWT、permissions、会话过期与闲置处理、菜单及页面访问控制 |
| 公共布局 | 顶部状态栏、侧边导航、深浅色主题、移动端布局 |
| 全局搜索 | Ctrl+K 搜索入口及后端搜索接口封装 |
| 系统状态 | 后端服务状态查询、门点摘要接口封装 |
| 门点设备 | 已纳管设备、待认领设备、查询筛选、分页、设备详情 |
| 设备认领 | 候选设备查询、PIN 认领、批次认领二维码、Step-up 二次认证流程 |
| 维修二维码 | 已有 API 封装，完整页面流程与联调结果待确认 |

上述内容表示当前代码包含相应界面或接口逻辑，不代表所有功能已通过实际后端及设备验收。当前仅门点设备（`/doors`）接入实际业务页面组件，监控、人员、权限组、考勤、设置及安全等模块的页面仍待完善。

## 3. 项目结构

```text
acs-demo/
├── openapi/
│   └── openapi.yaml          # 从 acs-contract 同步的接口契约
├── src/
│   ├── api/
│   │   ├── generated/
│   │   │   └── schema.ts     # 自动生成的 API 类型
│   │   ├── client.ts         # 请求客户端及错误处理
│   │   ├── authApi.ts        # 登录、会话与认证接口
│   │   ├── shellApi.ts       # 系统状态、搜索及门点摘要接口
│   │   └── deviceApi.ts      # 设备查询、认领及二维码接口
│   ├── assets/              # 图片及品牌资源
│   ├── layouts/
│   │   ├── AppShell.tsx      # 后台公共布局
│   │   ├── Navigation.tsx    # 侧边导航
│   │   └── navigationConfig.ts # 菜单及权限配置
│   ├── pages/
│   │   └── DevicesPage.tsx  # 门点设备与认领页面
│   ├── styles/
│   │   └── tokens.css       # 主题设计变量
│   ├── App.tsx              # 登录、会话及路由管理
│   ├── App.css              # 应用样式
│   ├── index.css            # 全局样式
│   └── main.tsx             # 前端入口
├── package.json
├── pnpm-lock.yaml
├── tailwind.config.js
└── vite.config.ts
```

以上仅列出主要文件，并非完整目录树。

## 4. 本地开发

### 4.1 安装依赖

确认 Node.js 和 pnpm 版本：

```powershell
node -v
pnpm -v
```

在项目根目录执行：

```powershell
pnpm install
```

### 4.2 启动前端

```powershell
pnpm dev
```

浏览器访问 Vite 终端显示的地址，通常为 `http://localhost:5173`。

### 4.3 当前 Go 后端联调（无 Token）

当前设备页面采用开发预览模式，未执行管理员登录，也未获取 JWT access_token。现阶段对接的 Go 服务为 `https://192.168.6.5:8443`。

在项目根目录打开 PowerShell，执行：

```powershell
$env:ACS_GO_URL="https://192.168.6.5:8443"
$env:ACS_GO_TLS_INSECURE="true"
$env:VITE_PREVIEW_DEVICES="true"
$env:VITE_PREVIEW_DEVICE_WRITE="true"
pnpm dev
```

访问 `http://localhost:5173`（以终端实际地址为准），直接进入设备页面。

```text
浏览器 → React → Vite Proxy → HTTPS Go API (192.168.6.5:8443)
```

### 4.4 开发预览模式

| 环境变量 | 当前值 | 作用 |
| --- | --- | --- |
| `ACS_GO_URL` | `https://192.168.6.5:8443` | Go 服务代理目标 |
| `ACS_GO_TLS_INSECURE` | `true` | 开发代理跳过后端 TLS 证书校验 |
| `VITE_PREVIEW_DEVICES` | `true` | 开发模式跳过登录进入设备页面 |
| `VITE_PREVIEW_DEVICE_WRITE` | `true` | 允许本机预览调用设备认领写接口 |

- 当前设备列表、候选设备查询使用 Go REST API，而不是将预览模式等同于静态 Mock。
- `deviceApi.ts` 在没有 token 时不添加 Authorization 请求头；预览写入时批次二维码请求也不添加 X-Step-Up-Token。
- 预览写入仅在 Vite 开发模式、两个预览开关均开启且浏览器访问本机回环地址时允许发起。实际操作是否成功仍取决于 Go 后端授权及业务校验。
- 上述开关只控制前端和开发代理，不代表 Go 自动关闭鉴权。当前 Go 服务允许无 Token 请求的具体原因尚需后端源码、配置及日志确认。
- 设备认领可能改变真实设备状态，批次认领可能生成有效令牌；仅限授权测试环境。生产环境禁止使用预览写入和跳过证书校验。
- 正式联调时关闭两个预览开关，使用可信证书及管理员登录，由后端返回 JWT，按契约携带 Bearer Token 和必要的 Step-up Token。

### 4.5 环境变量

以下为关闭预览的配置参考（不是当前联调配置），代理地址、TLS 选项及 Step-up 动作码须以实际 `vite.config.ts` 和后端约定为准。

```dotenv
ACS_GO_URL=http://localhost:8080
ACS_GO_TLS_INSECURE=false
VITE_PREVIEW_DEVICES=false
VITE_PREVIEW_DEVICE_WRITE=false
VITE_BATCH_CLAIM_STEP_UP_ACTION=
```

修改 `.env.local` 后重启 Vite。生产环境应使用可信 HTTPS 证书，关闭开发预览及预览写入。

## 5. 接口契约与数据流

`acs-contract` 为接口契约的统一来源。前端不得自行修改字段、状态枚举或错误码；如需调整接口，应遵循 `acs-contract` 的变更流程。实现与契约冲突时，原则上修改实现。同步契约时应记录对应版本或 Git tag。

```text
acs-contract/openapi.yaml
          ↓ 同步
acs-demo/openapi/openapi.yaml
          ↓ openapi-typescript
src/api/generated/schema.ts
          ↓ openapi-fetch
React 页面 → API 模块 → Go 后端
```

当前主要设备及公共布局接口如下（路径相对于 API 客户端的基础地址）：

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | `/system/status` | 系统服务状态 |
| GET | `/monitor/doors/summary` | 门点摘要 |
| GET | `/search` | 全局搜索 |
| GET | `/devices` | 已纳管设备列表 |
| GET | `/devices/candidates` | 候选设备快照 |
| POST | `/devices/{device_mac}/claim` | 单台设备认领 |
| POST | `/devices/batch-claim-qr` | 批次认领二维码 |
| POST | `/devices/{device_mac}/maintenance-qr` | 维修授权二维码 |

正式认证流程：`POST /auth/login` 获取 access_token（启用 MFA 时按契约提交 TOTP），受保护的管理员 API 携带 `Authorization: Bearer <token>`；批次二维码生成先调用 `/auth/step-up`，再携带 `X-Step-Up-Token`。当前无 Token 预览并非正式接口授权方式。设备侧 mTLS 等其他认证方式以契约为准。Ctrl+K 属于前端快捷键，搜索数据由后端搜索接口提供。候选设备的 SSE 增量更新及断线续传应继续按 Contract 对齐验证。

### 更新 API 契约

同步确认版本的 `openapi.yaml` 后执行：

```powershell
pnpm api:lint
pnpm api:generate
pnpm api:check
pnpm build
```

不要手动修改 `src/api/generated/schema.ts`。

## 6. 常用命令

| 命令 | 用途 |
| --- | --- |
| `pnpm dev` | 启动开发服务器 |
| `pnpm lint` | ESLint 检查 |
| `pnpm build` | TypeScript 检查及生产构建，输出 `dist/` |
| `pnpm preview` | 本地预览构建产物 |
| `pnpm api:lint` | OpenAPI 契约检查 |
| `pnpm api:generate` | 生成 API 类型 |
| `pnpm api:check` | 检查生成类型是否与契约一致 |

## 7. 权限模型

前端根据登录会话中的 `permissions` 判断菜单及页面访问权限，`ALL_PERMISSIONS` 表示全部权限。当前权限配置以 `navigationConfig.ts` 及各业务组件为准。设备写操作当前仍存在权限粒度限制，需继续与正式 RBAC 契约对齐。

前端隐藏菜单、禁用按钮及路由保护仅用于界面控制，不能替代后端接口鉴权。敏感操作应由后端校验权限及 Step-up 令牌。

## 8. 构建与部署

```bash
pnpm lint
pnpm api:lint
pnpm api:check
pnpm build
```

构建产物位于 `dist/`。独立部署时需配置静态资源托管、`/api/v1` 反向代理及 React Router SPA fallback，并使用 HTTPS。正式 ACS 系统采用 SPA + Go embed 的部署方向：

```text
acs-demo → pnpm build → dist/ → ACS Server (go:embed) → 浏览器
```

新版 Demo 的 Go embed 集成尚未确认完成，具体构建及发布方式以 ACS Server 仓库规范为准。

## 9. 当前限制与后续工作

- 当前采用无 JWT、无 Step-up Token 的设备开发预览模式联调，正式登录、TOTP、RBAC 和 Step-up 认证尚需验证。
- 当前 Go 服务的无 Token 放行范围、鉴权中间件及测试配置未确认，需与后端负责人核对。
- 继续完善设备认领、维修二维码及 PC / 手机端交互。
- 验证候选设备 SSE 快照与增量更新、断线恢复及异常状态。
- 对齐正式 RBAC 权限粒度、Step-up 动作码及后端错误码；前端权限控制不能替代后端鉴权。
- 逐步实现其他业务页面，完成对应 API 联调及功能验收。
- 正式部署方式、后端地址、账号、契约版本及 Go embed 整合以实际发布配置为准。


