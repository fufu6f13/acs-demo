# ACS Demo

MS-5T18 门禁管理系统的 React 前端演示与接口联调项目。当前接入的业务页面为人员凭证（`/users`）和门点设备（`/doors`）。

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
| 人员接口模拟 | MSW 2.15.0 |
| 开发环境 | Node.js 24.22.2、pnpm 10.28.0 |

版本以 `package.json` 和锁定文件为准。

## 2. 当前功能

| 模块 | 已实现的前端功能 |
| --- | --- |
| 管理员登录 | 账号密码登录、TOTP 验证、退出登录、会话过期与闲置处理 |
| 后台布局 | 侧边导航、深浅色主题、移动端导航、系统状态、门点摘要及全局搜索（Ctrl+K / ⌘K） |
| 人员凭证 | 人员列表筛选与分页、查看详情、新增、编辑和停用人员、查看名册同步状态 |
| 人脸凭证 | 查看凭证、上传或替换人脸照片、撤销人脸凭证，操作入口受权限及安全策略控制 |
| 门点管理 | 查看门点列表与详情、新增和编辑门点，并从可用设备中选择绑定设备 |
| 设备管理 | 查看已纳管设备和待认领设备、筛选与分页、PIN 认领、生成批次认领及维修授权二维码 |

实时监控、权限组、考勤、系统设置和安全管理目前保留导航与占位页面。待认领设备当前通过 REST 获取候选快照。正式认证、二维码流程及实际设备联调结果以对应测试环境的验收为准。

## 3. 项目结构

```text
acs-demo/
├── openapi/
│   └── openapi.yaml            # 从 acs-contract 同步的接口契约
├── public/
│   └── mockServiceWorker.js    # MSW 浏览器 Worker
├── src/
│   ├── api/
│   │   ├── generated/
│   │   │   └── schema.ts       # 自动生成的 API 类型
│   │   ├── client.ts           # 请求客户端及错误处理
│   │   ├── authApi.ts          # 登录、会话与认证接口
│   │   ├── shellApi.ts         # 系统状态、搜索及门点摘要接口
│   │   ├── deviceApi.ts        # 门点、设备认领及二维码接口
│   │   └── userApi.ts          # 人员、凭证及同步状态接口
│   ├── assets/                 # 图片及品牌资源
│   ├── layouts/
│   │   ├── AppShell.tsx        # 后台公共布局
│   │   ├── Navigation.tsx      # 侧边导航
│   │   └── navigationConfig.ts # 菜单及权限配置
│   ├── mocks/
│   │   ├── browser.ts          # MSW 浏览器入口
│   │   └── userHandlers.ts     # 人员接口模拟
│   ├── pages/
│   │   ├── DevicesPage.tsx     # 门点设备与认领页面
│   │   └── UsersPage.tsx       # 人员凭证管理页面
│   ├── styles/
│   │   └── tokens.css          # 主题设计变量
│   ├── App.tsx                 # 登录、会话及路由管理
│   ├── App.css                 # 应用样式
│   ├── index.css               # 全局样式
│   └── main.tsx                # 前端入口
├── package.json
├── pnpm-lock.yaml
├── tailwind.config.js
└── vite.config.ts
```

以上仅列出主要文件。

## 4. 本地开发

### 4.1 安装依赖

使用 `.node-version` 和 `package.json` 中指定的 Node.js 24.22.2、pnpm 10.28.0，在项目根目录执行：

```powershell
pnpm install
```

### 4.2 启动前端

```powershell
pnpm dev
```

浏览器访问终端显示的地址，默认是 `http://localhost:5173`。Vite 将 `/api/v1` 请求转发到 `ACS_GO_URL`，默认目标为 `http://localhost:8080`。

### 4.3 管理员登录联调

保持预览和人员 Mock 关闭，启动 Go 服务后访问 `/login`。前端调用 `POST /auth/login` 获取访问令牌，按登录结果处理 TOTP 验证，并为受保护请求携带 `Authorization: Bearer <token>`。正式登录后的批次认领二维码还需要配置后端约定的 Step-up 动作码，先调用 `POST /auth/step-up`，再将返回的令牌放入 `X-Step-Up-Token`。

### 4.4 人员凭证 Mock

将以下配置写入项目根目录的 `.env.local`，启动或重启 Vite，并使用本机回环地址访问 `http://localhost:5173/users`：

```dotenv
VITE_PREVIEW_DEVICES=true
VITE_MOCK_USERS=true
```

人员模块通过浏览器 Service Worker 拦截 `/__acs_mock__/api/v1` 下的请求，模拟人员、凭证、同步状态和安全策略接口。Mock 预览会给人员页面提供测试会话，可操作人员表单和人脸凭证，无需启动 Go 服务。变更保存在 Mock 内存中，刷新页面后恢复初始数据。门点设备仍使用 Go API。

### 4.5 Go 接口预览

在同一个 PowerShell 窗口设置测试服务地址和预览开关，然后启动 Vite：

```powershell
$env:ACS_GO_URL = "https://192.168.6.5:8443"
$env:ACS_GO_TLS_INSECURE = "true"
$env:VITE_PREVIEW_DEVICES = "true"
$env:VITE_MOCK_USERS = "false"
pnpm dev
```

将示例地址替换为实际 Go 服务地址。通过 `/doors` 查看门点和设备，通过本机回环地址访问 `/users` 可发起无 Token 的人员列表查询，人员详情、写入和同步状态仍需会话。预览请求能否成功取决于后端授权。

如需在授权测试环境联调 PIN 认领或批次认领二维码，在启动前设置 `$env:VITE_PREVIEW_DEVICE_WRITE = "true"`，并通过本机回环地址访问前端。新增或编辑门点及生成维修授权二维码需要正式登录。

### 4.6 环境变量

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `ACS_GO_URL` | `http://localhost:8080` | Vite 开发代理目标 |
| `ACS_GO_TLS_INSECURE` | 关闭 | 设为 `true` 时，开发代理跳过 Go 服务的 TLS 证书校验 |
| `VITE_PREVIEW_DEVICES` | 关闭 | 设为 `true` 时，开发模式可跳过登录进入后台预览 |
| `VITE_PREVIEW_DEVICE_WRITE` | 关闭 | 与预览开关同时开启时，允许从本机回环地址发起设备认领预览写入 |
| `VITE_MOCK_USERS` | 关闭 | 设为 `true` 时，在开发模式且通过本机回环地址访问时启用人员 Mock |
| `VITE_BATCH_CLAIM_STEP_UP_ACTION` | 空 | 正式登录后生成批次认领二维码所用的 Step-up 动作码，由后端约定 |

修改 `.env.local` 后重启 Vite。同名的 shell 环境变量优先于该文件。

## 5. 接口契约与数据流

接口类型由 `acs-contract` 同步到本地 OpenAPI 契约后生成。页面经 API 模块调用 Go 服务，启用人员 Mock 时人员模块使用 MSW。

下表路径相对于 `/api/v1`。

| 模块 | 主要接口 |
| --- | --- |
| 认证 | `POST /auth/login`、`GET /auth/me`、`POST /auth/logout`、`POST /auth/step-up` |
| 公共布局 | `GET /system/status`、`GET /monitor/doors/summary`、`GET /search` |
| 人员 | `GET /users`、`POST /users`、`GET /users/{user_id}`、`PUT /users/{user_id}`、`DELETE /users/{user_id}` |
| 凭证 | `GET /users/{user_id}/credentials`、`POST /users/{user_id}/credentials`、`PUT /users/{user_id}/credentials/{cred_id}`、`DELETE /users/{user_id}/credentials/{cred_id}` |
| 同步与安全策略 | `GET /sync/status`、`GET /security/policy` |
| 门点 | `GET /doors`、`POST /doors`、`GET /doors/{door_id}`、`PUT /doors/{door_id}` |
| 设备 | `GET /devices`、`GET /devices/candidates`、`POST /devices/{device_mac}/claim`、`POST /devices/batch-claim-qr`、`POST /devices/{device_mac}/maintenance-qr` |

### 更新 API 契约

从 `acs-contract` 同步 `openapi/openapi.yaml` 后，用 `pnpm api:generate` 重新生成 `src/api/generated/schema.ts`。字段、状态枚举及错误码以同步的契约为准。

## 6. 常用命令

| 命令 | 用途 |
| --- | --- |
| `pnpm dev` | 启动开发服务器 |
| `pnpm lint` | 运行 ESLint |
| `pnpm api:lint` | 检查 OpenAPI 契约 |
| `pnpm api:generate` | 重新生成 API 类型 |
| `pnpm api:check` | 检查已生成类型是否与契约一致 |
| `pnpm build` | 运行 TypeScript 检查并构建到 `dist/` |
| `pnpm preview` | 本地预览构建产物 |

## 7. 权限模型

正式登录后，前端按会话中的 `permissions` 控制路由和操作入口。`USER_READ` 控制人员页面访问，`USER_WRITE` 控制人员写入，`CREDENTIAL_WRITE` 控制凭证写入。`DOOR_READ` 控制门点设备页面访问。当前门点和设备模块的正式写入入口使用 `ALL_PERMISSIONS`。接口授权由 Go 后端校验。

## 8. 构建与部署

```powershell
pnpm lint
pnpm api:lint
pnpm api:check
pnpm build
```

独立部署 `dist/` 时，托管服务需将前端路由回退到 `index.html`，并将 `/api/v1` 转发到 Go 服务。Go embed 集成以 ACS Server 的发布配置为准。

## 9. 当前限制与后续工作

- 正式登录、TOTP、RBAC、Step-up 和二维码流程仍需在目标 Go 服务及设备上验收。
- 待认领设备当前通过 REST 获取候选快照，SSE 增量更新与断线恢复仍待联调。
- 实时监控、权限组、考勤、系统设置和安全管理保留导航与占位页面。
