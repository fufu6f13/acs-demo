# ACS Demo --- App.tsx 执行流程分析

> 本文按照 ACS Demo `App.tsx`
> 的业务执行顺序整理，重点说明触发条件、同步/异步执行、等待内容、Go
> 返回数据校验、判断分支以及 React 状态更新。
>
> **说明：** 本文依据当前对话中分析的 `App.tsx` 代码逻辑整理。Go
> 返回值中的具体内容以示例标注；实际字段和行为应以当前项目代码及 OpenAPI
> 契约为准。

## 一、流程总览：从启动到显示页面

``` mermaid
flowchart TD
    A["启动 Vite：npm run dev"] --> B["浏览器访问 ACS"]
    B --> C["加载 index.html"]
    C --> D["执行 main.tsx，挂载 React"]
    D --> E["React 开始渲染 App()"]
    E --> F["读取 URL、初始化/读取 State、登记 Hooks"]
    F --> G["计算 isPreview、permissions"]
    G --> H["筛选 availablePages"]
    H --> I["查找 currentPage 和 defaultPage"]
    I --> J{"session 或 isPreview 是否成立？"}
    J -->|否| K["显示登录页面 / 未登录路由处理"]
    J -->|是| L{"当前 URL 是否匹配可访问页面？"}
    L -->|是| M["渲染 AppShell、Navigation 和业务 Route"]
    L -->|否| N{"是否存在 defaultPage？"}
    N -->|是| O["Navigate 跳转默认页面"]
    O --> P["URL 更新，App 再次渲染"]
    P --> I
    N -->|否| Q["显示无可用业务页面"]
```

## 二、启动与首次渲染

### 2.1 启动 Vite

例如在 PowerShell 中设置开发环境变量并启动：

``` powershell
$env:ACS_GO_URL="https://192.168.6.5:8443"
$env:ACS_GO_TLS_INSECURE="true"
$env:VITE_PREVIEW_DEVICES="true"
$env:VITE_PREVIEW_DEVICE_WRITE="true"

npm run dev
```

这一阶段主要是启动 Vite 开发服务器。它本身不等于已经向 Go 发送登录请求。

### 2.2 浏览器加载前端入口

典型启动顺序：

``` mermaid
flowchart TD
    A["浏览器访问前端地址"] --> B["加载 index.html"]
    B --> C["执行 main.tsx"]
    C --> D["创建/挂载 React 根节点"]
    D --> E["渲染 App()"]
    E --> F["加载 App.tsx 所依赖的模块"]
```

`import DevicesPage`、`import loginAdmin`
等操作是引入模块，并不代表页面已经显示或 API 已经被调用。

### 2.3 App 首次执行

App 开始执行后，会读取当前路由，例如：

``` tsx
const location = useLocation();
```

如果浏览器当前地址为 `http://localhost:5173/`，则：

``` tsx
location.pathname === "/";
```

随后 React 读取或初始化各个 State，例如：

  State         首次初始化示例
  ------------- ----------------------------
  `theme`       `"dark"`
  `username`    `""`
  `password`    `""`
  `totp`        `""`
  `mfa`         `false`
  `busy`        `false`
  `session`     `null`
  `connected`   `null`
  `preview`     根据开发环境及环境变量计算

**注意：** App 因路由或 State
更新而再次渲染时，只要组件没有卸载，`useState`
会读取已有状态，不会每次都恢复初始值。

## 三、React 渲染与 useEffect 的执行时机

``` mermaid
flowchart TD
    A["React 开始 Render"] --> B["执行 App() 函数"]
    B --> C["读取 State、计算变量、登记 useEffect"]
    C --> D["返回 JSX"]
    D --> E["Commit：提交 DOM 更新"]
    E --> F["执行符合条件的 Effect"]
    F --> G["监听事件、启动请求或定时任务等"]
```

-   **Render 阶段：** 执行组件函数、计算变量、创建 JSX、登记 Effect。
-   **Commit 阶段：** React 将本次渲染结果提交到 DOM。
-   **Effect 阶段：** 在提交后执行相应 `useEffect` 回调。
-   `useEffect` 回调不是在组件函数执行到该行时立即运行。
-   `await` 暂停的是当前异步函数，不会冻结整个 React 应用。

## 四、Preview 模式与权限计算

### 4.1 判断是否进入 Preview

示意代码：

``` tsx
const isPreview =
  import.meta.env.DEV &&
  preview &&
  !session;
```

三个条件必须同时满足：

1.  当前为 Vite 开发环境；
2.  Preview 开关已开启；
3.  当前没有正式 Session。

``` mermaid
flowchart TD
    A["读取 DEV、preview、session"] --> B{"DEV 为 true？"}
    B -->|否| X["isPreview = false"]
    B -->|是| C{"preview 为 true？"}
    C -->|否| X
    C -->|是| D{"session 不存在？"}
    D -->|否| X
    D -->|是| Y["isPreview = true"]
```

### 4.2 计算 permissions

示意代码：

``` tsx
const permissions =
  session?.permissions ??
  (isPreview ? ["ALL_PERMISSIONS"] : []);
```

  状态                           permissions 来源
  ------------------------------ -----------------------
  有正式 Session                 `session.permissions`
  没有 Session，但处于 Preview   `["ALL_PERMISSIONS"]`
  未登录且没有 Preview           `[]`

这里的 `permissions`
是根据现有状态计算出的派生数据，不一定需要再单独创建一个 State。

### 4.3 筛选可访问页面

示意代码：

``` tsx
const availablePages = navigationConfig.filter(
  (item) => item.enabled && canViewPage(item, permissions),
);
```

``` mermaid
flowchart TD
    A["读取 navigationConfig"] --> B["filter 遍历每个页面 item"]
    B --> C{"item.enabled 是否为 true？"}
    C -->|否| X["排除该页面"]
    C -->|是| D["调用 canViewPage(item, permissions)"]
    D --> E{"是否有页面访问权限？"}
    E -->|否| X
    E -->|是| F["保留页面"]
    F --> G["遍历下一个 item"]
    X --> G
    G --> H["生成 availablePages"]
```

页面必须同时满足"已启用"和"当前权限允许访问"，才会进入
`availablePages`。

## 五、查找当前页面与默认页面

### 5.1 查找 currentPage

示意代码：

``` tsx
const currentPage = availablePages.find((item) =>
  matchPath(
    { path: item.path, end: true },
    location.pathname,
  ),
);
```

``` mermaid
flowchart TD
    A["读取 availablePages"] --> B["find 逐项查找"]
    B --> C["matchPath 比较 item.path 与 location.pathname"]
    C --> D{"路径是否匹配？"}
    D -->|是| E["返回第一个匹配页面作为 currentPage"]
    D -->|否| F["继续检查下一个页面"]
    F --> G{"还有页面吗？"}
    G -->|是| B
    G -->|否| H["currentPage = undefined"]
```

`end: true` 表示要求路径匹配到末尾。若未来需要 `/doors/123`
这样的子路由，应结合路由设计重新确认匹配规则。

### 5.2 查找 defaultPage

示意代码：

``` tsx
const defaultPage =
  availablePages.find((item) => pageComponents[item.id]) ??
  availablePages[0];
```

``` mermaid
flowchart TD
    A["读取 availablePages"] --> B["find 查找已注册实际组件的页面"]
    B --> C{"找到 pageComponents[item.id]？"}
    C -->|是| D["选择该页面作为 defaultPage"]
    C -->|否| E{"availablePages 是否有页面？"}
    E -->|是| F["选择 availablePages[0]"]
    E -->|否| G["defaultPage = undefined"]
```

当前分析版本中，`pageComponents` 至少包含：

``` tsx
const pageComponents = {
  doors: DevicesPage,
};
```

因此，在门点设备页面启用且用户有访问权限的情况下，它可能被选为默认页面。默认页面并不是单纯写死为
`/doors`，而是由可访问页面及组件注册情况共同决定。

## 六、未登录路由处理与 Navigate

未登录时，若当前路径不是 `/login`，代码会通过 `Navigate`
跳转到登录页，并将原路径写入路由状态：

``` tsx
<Navigate
  to="/login"
  replace
  state={{ from: location.pathname }}
/>
```

``` mermaid
flowchart TD
    A["App 计算 session 和 isPreview"] --> B{"session 或 isPreview 成立？"}
    B -->|是| C["进入后台路由逻辑"]
    B -->|否| D{"当前路径是否为 /login？"}
    D -->|否| E["Navigate 到 /login"]
    E --> F["state.from 保存原 pathname"]
    D -->|是| G["渲染登录页面"]
```

登录成功后，可以读取
`location.state.from`，但还需要检查该路径是否属于当前用户的
`availablePages`。只有仍然有权限访问的页面，才应作为返回目标；否则使用默认页面。

## 七、用户点击登录：前端同步检查

**触发条件：** 用户填写账号、密码（以及 MFA 场景下的验证码）并提交表单。

示意代码：

``` tsx
async function submit(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();

  if (pending.current) return;

  if (!username.trim() || !password || (mfa && !/^\d{6}$/.test(totp))) {
    setError("请完整填写登录信息。");
    return;
  }

  pending.current = true;
  setBusy(true);
  setError("");

  // 后续登录请求
}
```

``` mermaid
flowchart TD
    A["用户提交登录表单"] --> B["preventDefault 阻止原生表单提交"]
    B --> C{"pending.current 为 true？"}
    C -->|是| D["return，阻止重复提交"]
    C -->|否| E["检查用户名、密码、TOTP 格式"]
    E --> F{"输入是否符合要求？"}
    F -->|否| G["setError 显示错误并结束"]
    F -->|是| H["pending.current = true"]
    H --> I["setBusy(true)"]
    I --> J["清空旧错误"]
    J --> K["准备调用 loginAdmin"]
```

以上检查是本地同步逻辑，不需要等待 Go。

## 八、第一次异步请求：loginAdmin

示意代码：

``` tsx
const result = await loginAdmin({
  username: username.trim(),
  password,
  ...(mfa ? { totp_code: totp } : {}),
});
```

``` mermaid
sequenceDiagram
    participant U as 用户
    participant R as React / submit
    participant API as 前端 API 封装
    participant GO as Go 后端
    U->>R: 点击登录
    R->>API: loginAdmin(账号、密码、可选 TOTP)
    API->>GO: 发送 HTTP 登录请求
    Note over R: await 等待响应，当前 submit 暂停
    GO-->>API: 返回登录响应
    API-->>R: result
    Note over R: 继续执行后续判断
```

等待的是 Go 的 HTTP 响应。等待期间，浏览器和 React
应用仍可处理其他工作。

## 九、收到登录响应后判断 MFA

示意代码：

``` tsx
if (result?.mfa_required === true) {
  setMfa(true);
  setTotp("");
  setShow(false);
  return;
}
```

``` mermaid
flowchart TD
    A["收到 loginAdmin 返回的 result"] --> B["读取 mfa_required"]
    B --> C{"mfa_required === true？"}
    C -->|是| D["setMfa(true)"]
    D --> E["清空 TOTP 输入"]
    E --> F["重置密码显示状态"]
    F --> G["return，结束本次 submit"]
    G --> H["React 重新渲染，显示 MFA 输入"]
    H --> I["等待用户输入验证码并再次提交"]
    C -->|否| J["继续检查 Token 和权限字段"]
```

需要 MFA 时，第一次 `submit()`
会结束。用户输入验证码后再次提交，才会重新执行 `submit()` 并再次调用登录
API。

## 十、检查 Token 和登录返回字段

登录响应不需要再次请求 Go
就可以检查。前端会对刚返回的数据进行同步校验，例如：

-   `access_token` 是否为非空字符串；
-   `token_type` 转换为小写后是否为 `bearer`；
-   `expires_in` 是否为有效的正数；
-   `role_code` 是否为非空字符串；
-   `session_version` 是否为整数；
-   `permissions` 是否为数组；
-   `permissions` 中每个元素是否为非空字符串。

``` mermaid
flowchart TD
    A["读取登录响应字段"] --> B{"access_token 合法？"}
    B -->|否| X["抛出异常，进入 catch"]
    B -->|是| C{"token_type 为 Bearer？"}
    C -->|否| X
    C -->|是| D{"expires_in 为有效正数？"}
    D -->|否| X
    D -->|是| E{"role_code 和 session_version 合法？"}
    E -->|否| X
    E -->|是| F{"permissions 是字符串数组？"}
    F -->|否| X
    F -->|是| G["保存 token、role、权限等临时变量"]
    G --> H["继续请求管理员资料"]
```

## 十一、第二次异步请求：getCurrentAdmin

示意代码：

``` tsx
const profile = await getCurrentAdmin(token);
```

这一步必须等第一次登录请求返回 Token
并完成必要校验后才能执行，因为它需要使用该 Token。

``` mermaid
sequenceDiagram
    participant R as submit()
    participant API as API 封装
    participant GO as Go 后端
    R->>API: getCurrentAdmin(token)
    API->>GO: 携带 Token 请求管理员资料
    Note over R: await 等待 Go 返回
    GO-->>API: 返回 profile
    API-->>R: profile
    Note over R: 继续同步检查
```

## 十二、比较两次请求返回的角色及资料

第一次登录响应中的角色：

``` tsx
const role = result.role_code;
```

第二次管理员资料响应中的角色：

``` tsx
profile.role_code
```

示意判断：

``` tsx
profile.role_code !== role
```

``` mermaid
flowchart TD
    A["取得 loginAdmin 的 role"] --> C["取得 getCurrentAdmin 的 profile.role_code"]
    B["取得 getCurrentAdmin 返回的 profile"] --> C
    C --> D{"profile.role_code 与 role 是否相同？"}
    D -->|否| E["抛出异常，进入 catch"]
    D -->|是| F["检查 username"]
    F --> G{"用户名符合要求？"}
    G -->|否| E
    G -->|是| H["检查 data_scopes"]
    H --> I{"数据范围符合要求？"}
    I -->|否| E
    I -->|是| J["继续请求安全策略"]
```

这属于对两次 Go
返回数据的同步比较。只有比较和其他资料检查通过，才会继续执行后续请求。

## 十三、第三次异步请求：getSecurityPolicy

示意代码：

``` tsx
const policy = await getSecurityPolicy(token);
```

该请求等待 Go 返回安全策略，再检查 `idle_timeout_min`：

``` mermaid
flowchart TD
    A["调用 getSecurityPolicy(token)"] --> B["等待 Go 返回"]
    B --> C{"请求是否异常？"}
    C -->|是| D{"异常是否为 401？"}
    D -->|是| X["向外抛出异常，登录失败"]
    D -->|否| E["idleMinutes 保持 null"]
    C -->|否| F["读取 idle_timeout_min"]
    F --> G{"是否为有效正数？"}
    G -->|是| H["保存 idleMinutes"]
    G -->|否| E
    H --> I["继续检查 Token 有效期"]
    E --> I
```

当前分析的代码中，非 401 的安全策略请求异常会被容许继续，`idleMinutes`
保持 `null`；401 则继续向外抛出。

## 十四、建立 Session 并触发 React 更新

当必要检查全部通过后，代码会计算并检查 Token 到期时间，然后更新状态：

``` tsx
setConnected(null);
setPreview(false);

setSession({
  token,
  profile,
  permissions: result.permissions,
  expiresAt,
  sessionVersion: result.session_version,
  idleMinutes,
});

resetMfa();
```

最后执行 `finally`，恢复提交状态：

``` tsx
finally {
  pending.current = false;
  setBusy(false);
}
```

``` mermaid
flowchart TD
    A["完成登录资料及安全策略检查"] --> B{"Date.now() 是否已达到 expiresAt？"}
    B -->|是| X["抛出异常，登录失败"]
    B -->|否| C["setConnected(null)"]
    C --> D["setPreview(false)"]
    D --> E["setSession 保存登录会话"]
    E --> F["保存 Token、profile、permissions"]
    F --> G["保存过期时间、版本及闲置策略"]
    G --> H["resetMfa()"]
    H --> I["finally：pending.current = false"]
    I --> J["setBusy(false)"]
    J --> K["React 根据新 Session 重新渲染 App()"]
```

`setSession()` 是状态更新调度，不会同步等待 React 完成页面渲染。React
会在后续更新中读取新的 Session。

## 十五、登录后筛选权限并生成路由

``` mermaid
flowchart TD
    A["React 再次执行 App()"] --> B["读取 session.permissions"]
    B --> C["读取 navigationConfig"]
    C --> D["filter 遍历页面"]
    D --> E{"页面 enabled？"}
    E -->|否| H["排除页面"]
    E -->|是| F["canViewPage(item, permissions)"]
    F --> G{"有访问权限？"}
    G -->|否| H
    G -->|是| I["保留页面"]
    I --> J["生成 availablePages"]
    H --> J
    J --> K["find + matchPath 查找 currentPage"]
    K --> L["find 查找 defaultPage"]
    L --> M{"当前 URL 是否匹配授权页面？"}
    M -->|否| N["Navigate 跳转授权默认页面"]
    N --> O["URL 更新，App 再次渲染"]
    O --> K
    M -->|是| P["渲染 AppShell"]
    P --> Q["渲染 Navigation"]
    P --> R["Routes + map 生成路由"]
    R --> S{"pageComponents 是否有实际组件？"}
    S -->|是| T["渲染对应业务页面，例如 DevicesPage"]
    S -->|否| U["显示占位区域"]
```

当前分析版本中，`pageComponents` 只明确注册了
`doors: DevicesPage`。其他导航项是否有页面组件，应以当前代码中的映射为准。

## 十六、三个 Go 请求的顺序关系

当前登录流程中，三个请求按顺序执行：

``` mermaid
flowchart TD
    A["loginAdmin()"] --> B["等待登录响应并检查 Token、权限"]
    B --> C["getCurrentAdmin(token)"]
    C --> D["等待管理员资料并比较角色、用户名、数据范围"]
    D --> E["getSecurityPolicy(token)"]
    E --> F["等待安全策略并检查闲置时间"]
    F --> G["检查 Token 有效期"]
    G --> H["setSession()"]
```

  -----------------------------------------------------------------------------------------------
  顺序              操作                         类型              继续条件
  ----------------- ---------------------------- ----------------- ------------------------------
  1                 `loginAdmin()`               异步              Go 返回登录响应

  2                 检查 MFA、Token、角色及权限  同步              字段符合要求，且不需要停留在
                                                                   MFA 步骤

  3                 `getCurrentAdmin(token)`     异步              Go 返回管理员资料

  4                 比较角色、用户名、数据范围   同步              资料检查通过

  5                 `getSecurityPolicy(token)`   异步              请求完成；401 除外

  6                 检查闲置时间和 Token         同步              Token 尚未过期
                    到期时间                                       

  7                 `setSession()`               状态更新调度      React 后续重新渲染
  -----------------------------------------------------------------------------------------------

## 十七、同步、异步、等待与 React 更新的区别

  -----------------------------------------------------------------------------------------
  类型                    典型代码                             含义
  ----------------------- ------------------------------------ ----------------------------
  同步计算                `filter()`、`find()`、`includes()`   当前调用中直接执行

  同步判断                `if`、`===`、`every()`               立即得到判断结果

  异步请求                `await loginAdmin()`                 等待请求完成

  用户等待                TOTP 输入、再次提交                  等待用户操作

  定时等待                `setTimeout()`                       等待指定时间

  React 状态更新          `setSession()`、`setBusy()`          调度状态更新，后续重新渲染

  Effect                  `useEffect()`                        在对应渲染提交后执行副作用
  -----------------------------------------------------------------------------------------

## 十八、分析结论

1.  ACS Demo 启动时，先由 Vite 提供开发服务，再由浏览器加载 React
    应用，执行 `App()`。
2.  Preview
    模式、权限集合、可访问页面和默认页面主要通过前端同步计算得到，不需要为了这些计算请求
    Go。
3.  用户点击登录后，前端先同步检查输入及重复提交，再异步调用 Go
    登录接口。
4.  Go 返回登录结果后，前端同步检查 MFA、Token、角色和权限数组。
5.  管理员资料和安全策略通过后续异步请求取得；每次 `await`
    都要等对应请求完成，之后才能执行依赖其结果的代码。
6.  角色等字段的比较属于同步操作；不符合条件时会抛出异常并进入错误处理。
7.  登录成功后，`setSession()` 更新 React
    状态，触发后续渲染，再按权限筛选页面并生成路由。
8.  React 前端的页面和按钮控制不能替代 Go 后端对 API
    的身份认证与权限校验。

------------------------------------------------------------------------

**后续分析建议沿用同一格式：**
每个业务部分独立成章，包含触发条件、代码位置、同步/异步标识、等待的数据、比较条件、成功与失败分支，以及对应
Mermaid 流程图。
