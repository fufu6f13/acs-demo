# ACS 第一版 Demo — 人员管理文档冲突与待确认事项

- 整理日期：2026-12-04
- 范围：Web 人员管理（`/users`）、员工入职、人脸建档及设备同步。
- 基线：2026-12-02 最新可检索版本的相关规格及 Willy 确认的第一版 Demo 要求。
- 当前阶段：Go 人员 API 尚未提供，Web 使用 MSW 验证业务流程及接口契约。

## 1. 文档依据

| 编号 | 文档  | 版本 / 主要位置 |
|---|---|---|
| A | [员工入职流程.md](员工入职流程.md)  | v1.0，§0～§9 |
| B | [openapi.yaml](../../03_Software_Backend_and_Database/openapi.yaml)  | `paths`、`components.schemas` |
| C | `openapi.json`  | 对应 REST API 定义 |
| D | [schema.sql](../../03_Software_Backend_and_Database/db/schema.sql)  | §2 `users`、§3 `credentials` |
| E | [MS-5T18_Web_PACS_MVP_Functional_Specification.md](../../04_Software_Frontend_and_UI/MS-5T18_Web_PACS_MVP_Functional_Specification.md)  | v1.1.1，§2.2 |
| F | [MS-5T18_UI_UX_Design_Framework_and_Flow_Specification.md](../../04_Software_Frontend_and_UI/MS-5T18_UI_UX_Design_Framework_and_Flow_Specification.md)  | v1.1.1，流程三 |
| G | `MS-5T18_Software_Firmware_Interface_Control_Document_ICD.md` | v1.3.1，§9（名册同步，待进一步核对） |
| H |  ACS 第一版 Demo 要求 | 本次沟通提供 | 员工建档、特征提取、设备同步、刷脸开门及事件回传 |

> 链接说明：A 为随附原文件名；B、D、E、F 的相对路径取自 A 的附录，需在原资料库对应目录中打开，未验证其在下载目录下可访问。未取得可核实的 Git/网页地址，不编造 URL。A 的行号已按上传原文件复核；其他文档以实际检索到的章节、表名和 API 路径定位。

## 2. 文档冲突及描述不一致

### 2.1 新增人员必填字段不一致

- **A，§3.1，第127行：**“校验工号/姓名/类型必填；`emp_no` 撞全局 UNIQUE 回 `409`”。
- **A，§6，第230行：**“必填 `user_id`、`name`、`user_type`；选填 `emp_no`、`dept_id`、`subcon_id`、`email`、`phone`、`shift_id`、`valid_until`”。
- **B，`components.schemas.CreateUserRequest`：** `required: [user_id, user_type]`；“emp_no 与 name 均可省略：无工号场域留 null、无姓名场域留 null”。
- **D，§2 `users`：** `user_id TEXT PRIMARY KEY`，`emp_no TEXT`，`name TEXT`，`user_type TEXT NOT NULL DEFAULT 'EMPLOYEE'`。

| 字段 | A §3.1 | A §6 | B |
|---|---|---|---|
| user_id | 未明确 | 必填 | 必填 |
| emp_no | 必填 | 选填 | 选填，可为 null |
| name | 必填 | 必填 | 选填，可为 null |
| user_type | 必填 | 必填 | 必填 |

**待确认：** 第一版 Demo 的 EMPLOYEE 是否额外要求工号、姓名必填？普通新增人员是否仍按 OpenAPI？

**Web 建议：** 暂按接口契约，仅 `user_id`、`user_type` 必填；不要未经确认扩大必填范围。

### 2.2 人脸 1:N 碰撞检测的执行端不一致

- **A，§0，第38行：**“服务器不跑模型、不做 1:N 比对”。
- **A，§3，第98、105行；§4.1，第157行：** `Go->>Go: 1:N 碰撞检测`。
- **B，`paths./users/{user_id}/credentials.post.description`：**“服务端只加密存储供同步（不跑模型、不做 1:N 比对）”；同时规定“录入人脸时同步做 1:N 自碰撞检测，命中相似面孔回 409 (`2008 ERR_BIOMETRIC_AMBIGUITY_DETECTED`)”。

**待确认：** 正式方案由哪个端执行碰撞检测？Demo 的 ONNX/InsightFace 提取后是否同时进行碰撞检测并返回 2008？

**Web 建议：** 不实现比对算法，仅按约定响应提示；MSW 可模拟 2008。

### 2.3 原始照片是否保存的口径差异

- **A，§3，第99行；§4.1，第158行：**“照片/特征 AES-256-GCM 信封加密存储”；“照片与特征 AES-256-GCM 信封加密存储（留存与多机同步）”。§4.2 第188行称后台上传落库同路径 A。
- **B，`paths./users/{user_id}/credentials.post.description`：**“原图不落库”。
- **D，§3 `credentials`：** FACE 使用 `feature_fingerprint`、`feature_ciphertext`、`feature_key_version` 等特征字段；不能据此断言其他存储位置绝无原图。

**待确认：** 现场拍照与后台上传是否采用不同保留规则？Demo 是否只保存特征，是否需要原图回显？

**Web 建议：** 保留上传前本地预览；未定义照片查询接口前不增加已建档原图回显。

### 2.4 人员搜索是否支持卡号

- **E，§2.2 ASCII 线框：**“搜尋: [輸入工號/姓名/卡號...]”。
- **B，`paths./users.get.parameters`；C，同位置：** `keyword` 的描述为“工号或姓名模糊查询”。

**待确认：** `GET /users?keyword=xxx` 是否支持通过卡号反查人员？

**Web 建议：** Demo 暂保留工号、姓名搜索，不添加未定义的 `card_no` 参数。

### 2.5 人员分页响应描述不一致

- **A，§6，第237行：** 分页查询 `GET /users`，回 `UserSummary[]`。
- **B，`paths./users.get.responses.200`；C，同位置：** `data` 是包含 `total: integer`、`items: UserSummary[]` 的对象。

**待确认：** A 是否只是简写？建议文档明确分页对象结构。

**Web 建议：** 继续使用 `data.total` 与 `data.items`，当前分页无需因 A 的简写而修改。

### 2.6 拒绝生物特征时的签署时间语义

- **A，§5，第216行：** “置 `1` + `consent_signed_at`；改以 `credentials` 的 `CARD` + `MFA_PIN` 通行”。
- **D，§2 `users.consent_signed_at`：** “生物特征告知同意签署时间戳 (UTC)：NULL=未签署/未要求；可回填纸本签署日”。`biometric_opt_out INTEGER NOT NULL DEFAULT 0`。
- **B，`components.schemas.CreateUserRequest` / `UserDetail`：** `consent_signed_at` 为 nullable date-time；`biometric_opt_out` 为 boolean。

**待确认：** `consent_signed_at` 是否也表示拒绝告知确认时间？已同意后改为拒绝，历史签署时间及已有 FACE 凭证如何处理？

**Web 建议（未定案）：** 未选择：签署时间 null，拒绝标记省略或 false；同意：真实签署时间、false；首次拒绝：null、true。不要自动伪造签署时间，不将 `biometric_opt_out` 传 null。已有签署记录是否保留及凭证联动作废需确认。

## 3. 业务规则及接口待确认事项

### 3.1 是否允许先创建人员、再上传照片

- **B，`components.schemas.SecurityPolicy.properties.privacy_enable_opt_out`：** “`false` 时表单不显示该选项，所有人必须提供人脸”。
- **B，`paths./users.post` 与 `paths./users/{user_id}/credentials.post`：** 人员创建、人脸上传是两个独立接口。
- **A，§3，第89～106行：** 先创建人员，再录入人脸。

**待确认：** 强制人脸是在创建人员时校验，还是入职完成时校验？`privacy_require_consent_checkbox=true` 是否也阻止不上传照片的普通人员创建？

**Web 建议：** 保留顺序调用，区分人员创建成功、人脸建档成功及设备同步成功；人脸上传失败不重复创建人员。

### 3.2 实时人脸质量评分

- **F，流程三：**“自帶人臉品質即時評分條，評分門檻以 `ai_threshold.yaml` 為準（達標轉綠才允許存檔）”。
- **A，§4.2，第177～188行：** FQA 质检；失败回 `ERR_FACE_QUALITY_FAIL`，不落库。
- **B，`paths./users/{user_id}/credentials.post.responses`：** 200 `OkEmpty`、400 `Err400`、409 `ApiResponse`，该接口未定义质量分数。

**待确认：** Demo 是否做质量检查？返回成功/失败还是评分？是否需要独立预检测 API？

**Web 建议：** 保留格式、大小、解码检查及上传失败提示，不伪造质量评分。

### 3.3 相似脸提示的响应字段

- **A，§4.3，第197～198行：** `409 (2008)`；黄色警告“与 EMP-0099 高度相似，强制建议启用双因子 MFA（刷脸+PIN）”。
- **B，`paths./users/{user_id}/credentials.post.responses.409` 与对应凭证 PUT 409：** 返回通用 `ApiResponse`，该处未明确相似人员 ID、相似度等结构化字段。

**待确认：** Demo 是否支持 2008？是否返回相似人员标识及 MFA 建议，是否允许前端展示？

**Web 建议：** 先支持 2008 通用提示，不自行添加 `matched_user_id`、`similarity` 等正式字段。

### 3.4 设备整体名册同步与个人级人脸同步

- **H：** Web 需展示人脸特征值在设备上的同步状态。
- **A，§7.1，第271～278行：** MQTT `/sync` 通知、HTTPS 领包、MQTT `/sync/res {version, imported, ok}`；默认广播间隔 30 秒。
- **B，`paths./sync/status.get.responses.200`：** `data.current_version`；`data.devices[]` 内含 `device_mac`、`synced_version`、`last_sync_at`（可为 null）。
- **B，`paths./sync/trigger.post`：** 主动下发增量同步通知，`device_mac` 省略则广播全部设备。

**待确认：** Demo 只需显示设备整体名册同步，还是精确到员工/凭证/设备？若为后者，如何获得该次建档目标版本及目标设备范围？是否有手动触发同步需求？

**Web 建议：** 先按 `/sync/status` 显示整体名册版本，不把设备版本落后直接解释为某员工未同步；不自行增加 API 字段。正常自动同步不强制调用 `/sync/trigger`。

### 3.5 员工权限组指派及 HR 权限

- **A，§1，第50行：** HR 职责包括绑权限组，列出的权限为 `USER_WRITE`、`USER_IMPORT`、`CREDENTIAL_WRITE`、`GROUP_READ`、`SCHEDULE_READ`。
- **A，§3.1，第130行：** 全量替换 `user_access_groups`，OCC 冲突回 409。
- **B，`paths./access-groups/{group_id}.put`：** “更新权限组（必须带 version 做 OCC；绑定关系为全量替换）”。

**待确认：** Demo 由 Server 默认配置测试通行权限，还是 Web 指派权限组？HR 使用什么写入权限及接口？最新 RBAC 完整规则尚未核对，不能断言 HR 无权操作。

**Web 建议：** 不立即扩展完整权限组页面；如使用现有 PUT，先读取绑定及 version，避免覆盖其他成员。

### 3.6 一个员工是否允许多张人脸

- **A，§2，第70行：** “一人可多卡/多脸/多车牌/多 PIN”。
- **D，§3 `idx_credentials_global_unique`：** `ACTIVE` 且非 MFA_PIN 时 `(cred_type, cred_value)` 全局唯一，并非每人仅一张脸。
- **A，§7.2，第286～299行：** 每笔记录中含一个 2048B `face_feature`。

**待确认：** Demo 是否只支持一张人脸？正式多脸如何映射至设备记录？单个记录有一个特征并不证明设备只能保存一张脸，仍需核对 ICD。

**Web 建议：** 可暂保留单脸 UI 作为 Demo 范围限制，但不要将其视为正式 API 的唯一性约束。

### 3.7 普通新增与 CSV 导入的 user_id 来源

- **A，§6.1，第258行：** “`user_id` 由后端按工号自动生成（`EMP-{工号}`），CSV 无需填写”。
- **B，`components.schemas.CreateUserRequest.properties.user_id`：** “客户端提供的稳定业务键（如 EMP-10023）；须全局唯一；后端不假设其等于工号”。

**判断：** 不一定冲突，属于不同入口的生成规则。需确认 Demo 普通新增是否继续由客户端提供稳定业务键。

**Web 建议：** 保留 `user_id` 输入及 `emp_no` 独立字段；不自行生成 `user_uuid`。

## 4. Demo 特征提取方案（不属于 Web 文档冲突）

- **H：** 人脸特征值提取暂时用轻量提取器（ONNX/InsightFace）把照片转成特征再存，可先使用 Python 版本。
- **A，§4，第140～141行；B，addCredential 描述：** 正式方案由设备端 NPU 抽取，Server 加密存储。
- 第一版 Demo 以 Willy 确认的临时方案为准。Web 负责授权、选择照片、格式大小检查、预览、`multipart/form-data` 上传、结果提示和同步状态展示；Server 负责模型推理、加密存储及同步编排，Device 负责接收名册及事件回传。
- 现有 `POST /users/{user_id}/credentials` 上传 `cred_type=FACE`、`file` 的方式无需因提取位置不同而改变；前提是 Server 保持该 API 契约。
- 不需要 React/MSW 实现 ONNX、InsightFace、AES-256-GCM 或 MQTT 设备下发。

## 5. 第一版 Demo 优先确认清单

| 优先级（建议） | 待确认问题 | 涉及方 |
|---|---|---|
| P0 | 工号、姓名是否必填，普通新增与员工入职是否区分？ | PM / Server / Web |
| P0 | 未选授权、拒绝授权及已有授权修改时如何提交和保存？ | PM / Server / Web |
| P0 | 是否允许先建人员、后录脸？强制授权策略何时校验？ | PM / Server / Web |
| P0 | 同步状态是整体名册还是指定员工级？后者如何取得目标版本？ | PM / Server / Device / Web |
| P0 | 测试员工通行权限由 Server 默认分配还是 Web 指派？ | PM / Server / Web |
| P1 | 是否执行质量检查及相似脸检测，返回哪些错误码与字段？ | Server / Web |
| P1 | 原图是否保留，是否需要 Web 回显？ | PM / Server / Web |
| P1 | Demo 是否仅允许单脸？ | PM / Server / Device / Web |
| P2 | 卡号查询、CSV ID 生成、分页文档描述是否需要修订？ | PM / Server / Web |

## 6. 当前开发口径及核查限制

- 请求路径、方法、类型及响应结构优先按最新 OpenAPI；数据库约束按最新 schema.sql；阶段功能范围按 Willy 的 Demo 要求。
- 尚无 Go 人员 API 不构成 Web 不符合项；MSW 应准确模拟已定义的契约，不虚构正式字段。
- 上述优先级、临时 Web 处理方式均为建议，不是已确认的新规格。正式文档与 Demo 差异不等于正式文档错误。
- 本文基于当前上传的入职流程全文及此前检索到的 1202 相关规格片段；未完成整个资料库的全量差异审计、YAML/JSON 全文比较、RBAC/ICD 全文核对或代码编译运行。接口缺项结论限于已核查的接口定义。
