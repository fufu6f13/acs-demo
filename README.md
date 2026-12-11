# ACS Demo

MS-5T18 门禁管理系统的 React 前端演示与接口联调项目。当前接入的业务页面为实时中控（`/monitor`）、人员凭证（`/users`）、门点设备（`/doors`）和考勤报表（`/attendance`）。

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
| 国际化 | i18next 27.2.11、react-i18next 18.0.3 |
| 开发环境 | Node.js 24.22.2、pnpm 10.28.0 |

版本以 `package.json` 和锁定文件为准。

## 2. 当前功能

| 模块 | 已实现的前端功能 |
| --- | --- |
| 管理员登录 | 保留 `/login` 页面，当前暂停认证与会话流程 |
| 后台布局 | 侧边导航、深浅色主题、移动端导航、系统状态、门点摘要及全局搜索（Ctrl+K / ⌘K） |
| 实时中控 | 查看最近通行记录和门点状态，接收 WebSocket 实时更新，支持心跳与断线重连 |
| 考勤报表 | 按工作日期和部门查询、分页、查看详情，按日期区间导出 Excel |
| 语言切换 | 简体中文和繁体中文，浏览器保存语言偏好 |
| 人员凭证 | 人员列表筛选与分页、查看详情、新增、编辑和停用人员、查看名册同步状态 |
| 人脸凭证 | 查看凭证、上传或替换人脸照片、撤销人脸凭证，上传和替换受安全策略约束 |
| 门点管理 | 查看门点列表与详情、新增和编辑门点，并从可用设备中选择绑定设备 |
| 设备管理 | 查看已纳管设备和待认领设备、筛选与分页、PIN 认领、生成批次认领及维修授权二维码 |

权限组、系统设置和安全管理目前保留导航与占位页面。待认领设备当前通过 REST 获取候选快照。

## 3. 项目结构

```text
acs-demo/
├── openapi/
│   └── openapi.yaml            # 从 acs-contract 同步的接口契约
├── public/
│   └── favicon.svg            # 站点图标
├── src/
│   ├── api/
│   │   ├── generated/
│   │   │   └── schema.ts       # 自动生成的 API 类型
│   │   ├── client.ts           # 请求客户端及错误处理
│   │   ├── authApi.ts          # 登录、会话与认证接口
│   │   ├── shellApi.ts         # 系统状态、搜索及门点摘要接口
│   │   ├── deviceApi.ts        # 门点、设备认领及二维码接口
│   │   ├── monitorApi.ts       # 通行记录及实时 WebSocket
│   │   ├── attendanceApi.ts    # 日考勤及 Excel 导出
│   │   └── userApi.ts          # 人员、凭证及同步状态接口
│   ├── assets/                 # 图片及品牌资源
│   ├── layouts/
│   │   ├── AppShell.tsx        # 后台公共布局
│   │   ├── Navigation.tsx      # 侧边导航
│   │   ├── Pagination.tsx      # 业务页面共用的分页组件
│   │   └── navigationConfig.ts # 菜单及权限配置
│   ├── i18n/
│   │   ├── index.ts           # 国际化初始化及语言偏好
│   │   └── locales/           # 简体中文和繁体中文资源
│   ├── pages/
│   │   ├── DevicesPage.tsx     # 门点设备与认领页面
│   │   ├── AttendancePage.tsx  # 考勤报表页面
│   │   ├── MonitorDashboard.tsx # 实时中控页面
│   │   └── UsersPage.tsx       # 人员凭证管理页面
│   ├── styles/
│   │   └── tokens.css          # 主题设计变量
│   ├── App.tsx                 # 应用路由、后台入口及登录界面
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

### 4.3 当前登录状态

打开前端根路径默认进入 `/monitor`。直接访问 `/login` 可查看登录界面，提交时会提示登录接口暂不可用。业务页面直接请求 Go 接口，当前前端不发送管理员访问令牌。人员模块也使用 Go 接口。

### 4.4 Go 后端联调

在同一个 PowerShell 窗口配置 Go 测试服务并启动 Vite：

```powershell
$env:ACS_GO_URL = "http://localhost:8080"
pnpm dev
```

将代理地址替换为实际服务地址。Vite 通过 `/api/v1` 转发 REST 和 WebSocket 请求，接口与握手是否允许由 Go 服务决定。若测试服务使用自签名 HTTPS 证书，可设置 `ACS_GO_TLS_INSECURE=true` 后重启 Vite。

### 4.5 环境变量

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `ACS_GO_URL` | `http://localhost:8080` | Vite 开发代理目标 |
| `ACS_GO_TLS_INSECURE` | 关闭 | 设为 `true` 时，开发代理跳过 Go 服务的 TLS 证书校验 |

修改 `.env.local` 后重启 Vite。同名的 shell 环境变量优先于该文件。

## 5. 接口契约与数据流

接口类型由 `acs-contract` 同步到本地 OpenAPI 契约后生成。页面经 API 模块调用 Go 服务，实时中控还通过 WebSocket 接收通行事件与门点状态更新。

下表路径相对于 `/api/v1`。

| 模块 | 主要接口 |
| --- | --- |
| 认证（接口封装保留，当前页面流程已暂停） | `POST /auth/login`、`GET /auth/me`、`POST /auth/logout`、`POST /auth/step-up` |
| 公共布局 | `GET /system/status`、`GET /monitor/doors/summary`、`GET /search` |
| 实时中控 | `GET /events`、WebSocket `/ws/live-events` |
| 考勤 | `GET /attendance/daily`、`GET /attendance/export` |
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

当前 Demo 按 `navigationConfig.ts` 中的 `enabled` 显示菜单并挂载路由，基于 JWT 的会话和前端 RBAC 判断已暂停。设备批次认领当前也未启用前端 Step-up 流程。接口授权由 Go 后端校验。

## 8. 构建与部署

```powershell
pnpm lint
pnpm api:lint
pnpm api:check
pnpm build
```

独立部署 `dist/` 时，托管服务需将前端路由回退到 `index.html`，并将 `/api/v1` 转发到 Go 服务，代理需支持 WebSocket Upgrade。Go embed 集成以 ACS Server 的发布配置为准。

## 9. 当前限制与后续工作

- 正式登录、TOTP、会话管理、RBAC 和 Step-up 仍待恢复联调。二维码流程以 Go 后端和现场设备验收为准。
- 待认领设备当前通过 REST 获取候选快照，SSE 增量更新与断线恢复仍待联调。
- 权限组、系统设置和安全管理仍待接入业务页面。
