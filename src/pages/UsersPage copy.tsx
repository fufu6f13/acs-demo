import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { ApiError } from "../api/client";
import {
  listUsers,
  getUser,
  createUser,
  updateUser,
  disableUser,
  listCredentials,
  uploadFace,
  revokeCredential,
  getSecurityPolicy,
  type User,
  type UserDetail,
  type UserQuery,
  type CreateUserRequest,
  type Credential,
  type SecurityPolicy,
} from "../api/userApi";

type Props = {
  token?: string;
  preview?: boolean;
  permissions?: string[];
  onUnauthorized?: () => void;
};
const types = {
  EMPLOYEE: "员工",
  CONTRACTOR: "承包商",
  VISITOR: "访客",
  VIP: "VIP",
};
const statuses = { ACTIVE: "启用", SUSPENDED: "停用", BLACKLIST: "黑名单" };
const credentialStatuses = {
  ACTIVE: "有效",
  REVOKED: "已撤销",
  EXPIRED: "已过期",
};
const show = (v: unknown) => (v == null || v === "" ? "—" : String(v));
const time = (v?: string | null) =>
  v && Number.isFinite(Date.parse(v))
    ? new Date(v).toLocaleString("zh-CN")
    : "—";
const message = (e: unknown) => (e instanceof Error ? e.message : "操作失败。");
const unauthorized = (e: unknown, cb?: () => void) => {
  if (e instanceof ApiError && e.status === 401) cb?.();
};
const dateInput = (v?: string | null) => {
  if (!v || !Number.isFinite(Date.parse(v))) return "";
  const d = new Date(v);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};

function Overlay({
  title,
  children,
  close,
  busy = false,
  dialog = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
  dialog?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none bg-transparent p-0 text-primary backdrop:bg-black/50"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div
        className={`flex h-full ${dialog ? "items-center justify-center" : "justify-end"}`}
      >
        <section className={dialog ? "acs-dialog" : "acs-drawer"}>
          <header className="mb-4 flex items-center justify-between border-b border-border pb-3">
            <h2 className="text-lg font-semibold">{title}</h2>
            <button
              type="button"
              className="acs-btn-outline"
              disabled={busy}
              onClick={close}
            >
              X
            </button>
          </header>
          {children}
        </section>
      </div>
    </dialog>
  );
}
function Detail({ fields }: { fields: [string, unknown][] }) {
  return (
    <dl className="acs-detail-grid">
      {fields.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{show(v)}</dd>
        </div>
      ))}
    </dl>
  );
}
function FacePicker({
  file,
  change,
  disabled,
}: {
  file: File | null;
  change: (file: File | null) => void;
  disabled?: boolean;
}) {
  const imageRef = useRef<HTMLImageElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const image = imageRef.current;
    if (!file || !image) return;
    const next = URL.createObjectURL(file);
    image.src = next;
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return (
    <div className="space-y-2 border border-border p-3">
      <label className="acs-label">
        人脸照片
        <input
          type="file"
          accept="image/jpeg,image/png"
          disabled={disabled}
          className="acs-control"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            setError("");
            if (!f) return;
            if (
              !["image/jpeg", "image/png"].includes(f.type) ||
              f.size > 5 * 1024 * 1024 ||
              f.size === 0
            ) {
              change(null);
              setError("请选择不超过 5 MB 的 JPG 或 PNG 照片。");
              return;
            }
            change(f);
          }}
        />
      </label>
      {file && (
        <>
          <img
            ref={imageRef}
            alt="待上传人脸照片预览"
            className="mx-auto max-h-48 max-w-full object-contain"
            onError={() => {
              change(null);
              setError("照片无法解码，请重新选择。");
            }}
          />
          <p className="break-all text-sm">{file.name}</p>
          <button
            type="button"
            className="acs-btn-outline"
            disabled={disabled}
            onClick={() => change(null)}
          >
            移除照片
          </button>
        </>
      )}
      <p className="text-sm text-secondary">JPG / PNG，单张不超过 5 MB。</p>
      {error && (
        <p role="alert" className="acs-alert-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function UserForm({
  token,
  user,
  canFace,
  policy,
  close,
  completed,
  onUnauthorized,
}: {
  token: string;
  user: UserDetail | null;
  canFace: boolean;
  policy: SecurityPolicy | null;
  close: () => void;
  completed: (id: string, notice: string) => void;
  onUnauthorized?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [opt, setOpt] = useState(user?.biometric_opt_out ?? false);
  const [consent, setConsent] = useState(dateInput(user?.consent_signed_at));
  const [createdId, setCreatedId] = useState("");
  const faceAllowed =
    canFace &&
    policy?.privacy_require_consent_checkbox !== undefined &&
    policy?.privacy_enable_opt_out !== undefined &&
    !opt &&
    (!policy.privacy_require_consent_checkbox || !!consent);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (lock.current || conflict) return;
    const data = new FormData(e.currentTarget);
    const str = (k: string) => String(data.get(k) ?? "").trim();
    const num = (k: string) => (str(k) ? Number(str(k)) : null);
    const id = createdId || user?.user_id || str("user_id");
    if (!id) {
      setError("请输入人员 ID。");
      return;
    }
    if (file && !faceAllowed) {
      setError("请确认人脸录入权限及隐私策略。");
      return;
    }
    if (
      !user &&
      !createdId &&
      policy?.privacy_require_consent_checkbox &&
      !opt &&
      !consent
    ) {
      setError("请填写实际同意书签署时间。");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    let saved = Boolean(createdId);
    try {
      if (!saved) {
        const body: CreateUserRequest = {
          user_id: id,
          emp_no: str("emp_no") || null,
          name: str("name") || null,
          user_type: str("user_type") as CreateUserRequest["user_type"],
          dept_id: num("dept_id"),
          shift_id: num("shift_id"),
          email: str("email"),
          phone: str("phone"),
          valid_until: str("valid_until")
            ? new Date(str("valid_until")).toISOString()
            : null,
        };
        if (policy?.privacy_require_consent_checkbox || consent)
          body.consent_signed_at = consent
            ? new Date(consent).toISOString()
            : null;
        if (policy?.privacy_enable_opt_out) body.biometric_opt_out = opt;
        if (user) {
          if (user.version == null)
            throw new Error("缺少人员版本，请重新打开编辑。");
          await updateUser(token, id, { ...body, version: user.version });
        } else {
          await createUser(token, body);
          saved = true;
          setCreatedId(id);
        }
      }
      if (!user && file) {
        await uploadFace(token, id, file);
        completed(id, "人员创建及人脸建档成功。");
      } else completed(id, user ? "人员资料已更新。" : "人员已创建。");
    } catch (e) {
      unauthorized(e, onUnauthorized);
      if (user && e instanceof ApiError && e.status === 409) setConflict(true);
      if (!user && !saved && !(e instanceof ApiError)) setConflict(true);
      setError(
        saved
          ? `人员已创建；人脸录入未确认：${message(e)} 请先查看凭证状态，再决定是否重试。`
          : message(e),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Overlay
      title={user ? "编辑人员" : "新增人员"}
      close={() =>
        createdId
          ? completed(createdId, "人员已创建，请查看凭证状态。")
          : close()
      }
      busy={busy}
    >
      <form className="acs-form" onSubmit={submit}>
        <fieldset
          disabled={busy || !!createdId || conflict}
          className="space-y-3"
        >
          <label className="acs-label">
            人员 ID <span className="text-danger">*</span>
            <input
              className="acs-control"
              name="user_id"
              required
              defaultValue={user?.user_id}
              disabled={!!user}
            />
          </label>
          <label className="acs-label">
            员工工号
            <input
              className="acs-control"
              name="emp_no"
              defaultValue={user?.emp_no ?? ""}
            />
          </label>
          <label className="acs-label">
            姓名
            <input
              className="acs-control"
              name="name"
              defaultValue={user?.name ?? ""}
            />
          </label>
          <label className="acs-label">
            人员类型 <span className="text-danger">*</span>
            <select
              className="acs-control"
              name="user_type"
              defaultValue={user?.user_type ?? "EMPLOYEE"}
            >
              {Object.entries(types).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          {(
            [
              ["dept_id", "部门 ID", user?.dept_id],
              ["shift_id", "班次 ID", user?.shift_id],
            ] as const
          ).map(([k, label, v]) => (
            <label key={k} className="acs-label">
              {label}
              <input
                className="acs-control"
                type="number"
                min={1}
                step={1}
                name={k}
                defaultValue={v ?? ""}
              />
            </label>
          ))}
          <label className="acs-label">
            电子邮箱
            <input
              className="acs-control"
              type="email"
              name="email"
              defaultValue={user?.email ?? ""}
            />
          </label>
          <label className="acs-label">
            手机号码
            <input
              className="acs-control"
              type="tel"
              name="phone"
              defaultValue={user?.phone ?? ""}
            />
          </label>
          <label className="acs-label">
            人员有效期（留空为长期）
            <input
              className="acs-control"
              type="datetime-local"
              name="valid_until"
              defaultValue={dateInput(user?.valid_until)}
            />
          </label>
          {(policy?.privacy_require_consent_checkbox ||
            user?.consent_signed_at) && (
            <label className="acs-label">
              生物特征同意书实际签署时间
              <input
                className="acs-control"
                type="datetime-local"
                value={consent}
                onChange={(e) => setConsent(e.target.value)}
              />
            </label>
          )}
          {policy?.privacy_enable_opt_out && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={opt}
                onChange={(e) => {
                  setOpt(e.target.checked);
                  if (e.target.checked) setFile(null);
                }}
              />
              拒绝使用生物特征
            </label>
          )}
        </fieldset>
        {!user && canFace && !createdId && (
          <FacePicker
            file={file}
            change={setFile}
            disabled={!faceAllowed || busy}
          />
        )}
        {!user && canFace && !faceAllowed && (
          <p className="text-sm text-secondary">
            人脸上传需满足隐私策略；策略无法读取时暂不开放上传。
          </p>
        )}
        {error && (
          <p role="alert" className="acs-alert-danger">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="acs-btn-outline"
            disabled={busy}
            onClick={() =>
              createdId
                ? completed(createdId, "人员已创建，请查看凭证状态。")
                : close()
            }
          >
            {createdId ? "查看人员详情" : "取消"}
          </button>
          {!createdId && (
            <button className="acs-btn-primary" disabled={busy || conflict}>
              {busy ? "正在保存…" : "保存"}
            </button>
          )}
        </div>
        {conflict && (
          <p className="text-sm text-secondary">
            请关闭并重新查询人员资料，确认实际保存结果后再操作。
          </p>
        )}
      </form>
    </Overlay>
  );
}

function UserDetails({
  token,
  user,
  canWrite,
  canFace,
  policy,
  close,
  edit,
  changed,
  onUnauthorized,
}: {
  token: string;
  user: UserDetail;
  canWrite: boolean;
  canFace: boolean;
  policy: SecurityPolicy | null;
  close: () => void;
  edit: () => void;
  changed: (notice: string, close?: boolean) => void;
  onUnauthorized?: () => void;
}) {
  const [tab, setTab] = useState<"base" | "face">("base");
  const [faces, setFaces] = useState<Credential[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [action, setAction] = useState<"upload" | "disable" | "revoke" | null>(
    null,
  );
  const [credId, setCredId] = useState<number | undefined>();
  const [file, setFile] = useState<File | null>(null);
  const lock = useRef(false);
  const id = user.user_id!;
  const faceAllowed =
    canFace &&
    user.status === "ACTIVE" &&
    user.biometric_opt_out === false &&
    policy?.privacy_require_consent_checkbox !== undefined &&
    policy?.privacy_enable_opt_out !== undefined &&
    (!policy.privacy_require_consent_checkbox || !!user.consent_signed_at);
  useEffect(() => {
    if (tab !== "face") return;
    const c = new AbortController();
    listCredentials(token, id, c.signal)
      .then((r) => {
        if (!c.signal.aborted) {
          if (!Array.isArray(r)) throw new Error("凭证响应格式异常。");
          setFaces(r);
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) {
          setError(message(e));
          unauthorized(e, onUnauthorized);
        }
      });
    return () => c.abort();
  }, [token, id, tab, revision, onUnauthorized]);
  async function execute() {
    if (lock.current || !action) return;
    if (action === "upload" && (!file || !faceAllowed)) return;
    if (
      (action === "disable" && !canWrite) ||
      (action === "revoke" && (!canFace || credId == null))
    )
      return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (action === "disable") {
        await disableUser(token, id);
        changed("人员已停用。", true);
        return;
      }
      if (action === "revoke") await revokeCredential(token, id, credId!);
      else await uploadFace(token, id, file!, credId);
      changed(
        action === "revoke" ? "人脸凭证已撤销。" : "人脸建档成功（Server）。",
      );
      setAction(null);
      setFile(null);
      setFaces(null);
      setRevision((v) => v + 1);
    } catch (e) {
      unauthorized(e, onUnauthorized);
      setError(`${message(e)} 请刷新凭证确认实际结果后再操作。`);
      setAction(null);
      setFile(null);
      setFaces(null);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Overlay title="人员详情" close={close} busy={busy}>
      <div className="flex gap-2 border-b border-border pb-2 mb-3">
        <button
          className={tab === "base" ? "acs-btn-primary" : "acs-btn-outline"}
          disabled={busy}
          onClick={() => {
            setTab("base");
            setAction(null);
            setError("");
          }}
        >
          基本信息
        </button>
        <button
          className={tab === "face" ? "acs-btn-primary" : "acs-btn-outline"}
          disabled={busy}
          onClick={() => {
            if (tab !== "face") {
              setFaces(null);
              setTab("face");
            }
            setAction(null);
            setError("");
          }}
        >
          人脸凭证
        </button>
      </div>
      {tab === "base" ? (
        <>
          <Detail
            fields={[
              ["人员 ID", id],
              ["工号", user.emp_no],
              ["姓名", user.name],
              ["显示名称", user.display_name],
              ["人员类型", user.user_type && types[user.user_type]],
              ["部门", user.dept_name ?? user.dept_id],
              ["班次 ID", user.shift_id],
              ["邮箱", user.email],
              ["手机", user.phone],
              ["状态", user.status && statuses[user.status]],
              ["生效时间", time(user.valid_from)],
              [
                "有效期",
                user.valid_until === null ? "长期有效" : time(user.valid_until),
              ],
              ["同意书签署时间", time(user.consent_signed_at)],
              [
                "拒绝生物特征",
                user.biometric_opt_out == null
                  ? "—"
                  : user.biometric_opt_out
                    ? "是"
                    : "否",
              ],
            ]}
          />
          {canWrite && (
            <div className="mt-4 flex justify-end gap-2">
              <button
                className="acs-btn-outline"
                disabled={busy || user.status !== "ACTIVE"}
                onClick={() => setAction("disable")}
              >
                停用人员
              </button>
              <button
                className="acs-btn-primary"
                disabled={busy}
                onClick={edit}
              >
                编辑
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="space-y-3">
          <button
            className="acs-btn-outline"
            disabled={busy}
            onClick={() => {
              setAction(null);
              setFaces(null);
              setError("");
              setRevision((v) => v + 1);
            }}
          >
            刷新凭证
          </button>
          {faces === null && !error && (
            <p className="text-secondary">正在读取人脸凭证…</p>
          )}
          {faces?.length === 0 && (
            <p className="text-secondary">未录入人脸凭证。</p>
          )}
          {faces?.map((f, i) => (
            <div
              key={f.cred_id ?? i}
              className="border border-border p-3 space-y-2"
            >
              <Detail
                fields={[
                  ["凭证 ID", f.cred_id],
                  ["凭证类型", "人脸"],
                  ["状态", f.status && credentialStatuses[f.status]],
                  ["生效时间", time(f.valid_start)],
                  ["失效时间", time(f.valid_end)],
                ]}
              />
              {canFace && f.cred_id != null && f.status === "ACTIVE" && (
                <div className="flex justify-end gap-2">
                  <button
                    className="acs-btn-outline"
                    disabled={busy}
                    onClick={() => {
                      setCredId(f.cred_id);
                      setAction("revoke");
                    }}
                  >
                    撤销凭证
                  </button>
                  <button
                    className="acs-btn-primary"
                    disabled={busy || !faceAllowed}
                    onClick={() => {
                      setCredId(f.cred_id);
                      setFile(null);
                      setAction("upload");
                    }}
                  >
                    重新录入
                  </button>
                </div>
              )}
            </div>
          ))}
          {faces &&
            faces.every(
              (f) => f.status === "REVOKED" || f.status === "EXPIRED",
            ) && (
              <button
                className="acs-btn-primary"
                disabled={busy || !faceAllowed}
                onClick={() => {
                  setCredId(undefined);
                  setFile(null);
                  setAction("upload");
                }}
              >
                录入人脸
              </button>
            )}
          {canFace && !faceAllowed && (
            <p className="text-sm text-secondary">
              人员状态、同意书或隐私策略尚不满足录入条件。
            </p>
          )}
        </div>
      )}
      {action && (
        <div className="mt-4 space-y-3 border-t border-border pt-3">
          {action === "upload" ? (
            <FacePicker file={file} change={setFile} disabled={busy} />
          ) : (
            <p>
              {action === "disable"
                ? "确定停用该人员并连动作废凭证？"
                : "确定撤销该人脸凭证？"}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              className="acs-btn-outline"
              disabled={busy}
              onClick={() => {
                setAction(null);
                setFile(null);
              }}
            >
              取消
            </button>
            <button
              className="acs-btn-primary"
              disabled={busy || (action === "upload" && !file)}
              onClick={() => void execute()}
            >
              {busy ? "正在处理…" : action === "upload" ? "上传并录入" : "确认"}
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="acs-alert-danger mt-3">
          {error}
        </p>
      )}
    </Overlay>
  );
}

export default function UsersPage(props: Props) {
  // Reset all person-specific state when authentication or permissions change.
  const scope = JSON.stringify([
    props.token,
    props.preview,
    [...(props.permissions ?? [])].sort(),
  ]);
  return <UsersPageContent key={scope} {...props} />;
}

function UsersPageContent({
  token,
  preview = false,
  permissions = [],
  onUnauthorized,
}: Props) {
  const has = (p: string) =>
    permissions.includes("ALL_PERMISSIONS") || permissions.includes(p);
  const previewRead =
    !token &&
    import.meta.env.DEV &&
    preview &&
    ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
  const canRead = Boolean(token && has("USER_READ")) || previewRead;
  const canWrite = Boolean(token && has("USER_WRITE"));
  const canFace = Boolean(token && has("CREDENTIAL_WRITE"));
  const [policy, setPolicy] = useState<SecurityPolicy | null>(null);
  const [listResult, setListResult] = useState<{
    key: string;
    users: User[];
    total: number;
    error: string;
  } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filters, setFilters] = useState<UserQuery>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [revision, setRevision] = useState(0);
  const [detail, setDetail] = useState<UserDetail | null>(null);
  const [form, setForm] = useState<UserDetail | null | undefined>(undefined);
  const [detailLoading, setDetailLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  const listKey = JSON.stringify([filters, page, pageSize, revision]);
  const currentList =
    canRead && listResult?.key === listKey ? listResult : null;
  const users = currentList?.users ?? [];
  const total = currentList?.total ?? 0;
  const loading = canRead && currentList === null;
  const listError = currentList?.error ?? "";
  useEffect(() => () => request.current?.abort(), [token]);
  useEffect(() => {
    if (!token || !canRead || !(canWrite || canFace)) return;
    const c = new AbortController();
    getSecurityPolicy(token, c.signal)
      .then((r) => {
        if (!c.signal.aborted) setPolicy(r);
      })
      .catch((e) => {
        if (!c.signal.aborted) unauthorized(e, onUnauthorized);
      });
    return () => c.abort();
  }, [token, canRead, canWrite, canFace, onUnauthorized]);
  useEffect(() => {
    if (!canRead) return;
    const c = new AbortController();
    listUsers(token, { ...filters, page, page_size: pageSize }, c.signal)
      .then((r) => {
        if (c.signal.aborted) return;
        if (
          !Array.isArray(r?.items) ||
          typeof r.total !== "number" ||
          r.total < 0
        )
          throw new Error("人员列表响应格式异常。");
        const last = Math.max(1, Math.ceil(r.total / pageSize));
        if (page > last) {
          setPage(last);
          return;
        }
        setListResult({
          key: listKey,
          users: r.items,
          total: r.total,
          error: "",
        });
      })
      .catch((e) => {
        if (!c.signal.aborted) {
          setListResult({
            key: listKey,
            users: [],
            total: 0,
            error: message(e),
          });
          if (token) unauthorized(e, onUnauthorized);
        }
      });
    return () => c.abort();
  }, [token, canRead, filters, page, pageSize, listKey, onUnauthorized]);
  async function openUser(id: string, edit = false) {
    if (!token || !canRead || !id || (edit && !canWrite)) return;
    request.current?.abort();
    const c = new AbortController();
    request.current = c;
    setDetailLoading(true);
    setError("");
    try {
      const r = await getUser(token, id, c.signal);
      if (c.signal.aborted) return;
      if (!r || r.user_id !== id) throw new Error("人员详情响应不匹配。");
      if (edit) {
        setDetail(null);
        setForm(r);
      } else setDetail(r);
    } catch (e) {
      if (!c.signal.aborted) {
        setError(message(e));
        unauthorized(e, onUnauthorized);
      }
    } finally {
      if (!c.signal.aborted) setDetailLoading(false);
    }
  }
  function query(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const d = new FormData(e.currentTarget);
    const val = (k: string) => String(d.get(k) ?? "").trim();
    setFilters({
      keyword: val("keyword") || undefined,
      dept_id: val("dept_id") ? Number(val("dept_id")) : undefined,
      user_type: (val("user_type") || undefined) as UserQuery["user_type"],
      status: (val("status") || undefined) as UserQuery["status"],
    });
    setPage(1);
    setRevision((v) => v + 1);
  }
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  return (
    <section aria-label="人员凭证" className="acs-panel p-4">
      <div className="flex items-center gap-3 border-b border-border pb-2">
        <h2 className="text-lg font-semibold">人员凭证</h2>
        <button
          type="button"
          className="acs-refresh-btn ml-auto"
          title="刷新列表"
          aria-label="刷新列表"
          disabled={!canRead || loading}
          onClick={() => {
            setError("");
            setRevision((v) => v + 1);
          }}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={loading ? "animate-spin" : ""}
            aria-hidden="true"
          >
            <path d="M20 7v5h-5M4 17v-5h5M6 7a8 8 0 0 1 13 1l1 4M18 17a8 8 0 0 1-13-1l-1-4" />
          </svg>
        </button>
      </div>
      <form
        className="acs-filter-bar xl:!grid-cols-[repeat(4,220px)_minmax(0,1fr)]"
        onSubmit={query}
        onReset={() => {
          setError("");
          setFilters({});
          setPage(1);
          setRevision((v) => v + 1);
        }}
      >
        <input
          className="acs-control"
          name="keyword"
          aria-label="关键词"
          placeholder="工号 / 姓名"
        />
        <input
          className="acs-control"
          name="dept_id"
          type="number"
          min={1}
          step={1}
          aria-label="部门 ID"
          placeholder="部门 ID"
        />
        <select className="acs-control" name="user_type" aria-label="人员类型">
          <option value="">全部类型</option>
          {Object.entries(types).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select className="acs-control" name="status" aria-label="人员状态">
          <option value="">全部状态</option>
          {Object.entries(statuses).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <div className="acs-filter-actions xl:!col-span-1 xl:justify-self-end whitespace-nowrap">
          <button className="acs-btn-primary" disabled={!canRead}>
            查询
          </button>
          <button type="reset" className="acs-btn-outline">
            重置
          </button>
          {canWrite && (
            <button
              type="button"
              className="acs-btn-primary"
              onClick={() => setForm(null)}
            >
              新增人员
            </button>
          )}
        </div>
      </form>
      {/* {previewRead && (
        <p className="text-sm text-secondary">
          开发预览：仅允许人员列表查询，详情及写入需正式登录。
        </p>
      )} */}
      {notice && (
        <p role="status" className="py-2 text-sm text-success">
          {notice}
        </p>
      )}
      {listError && (
        <p role="alert" className="acs-alert-danger">
          {listError}
        </p>
      )}
      {error && (
        <p role="alert" className="acs-alert-danger">
          {error}
        </p>
      )}
      {!canRead ? (
        <p className="py-5 text-secondary">
          请正式登录并取得人员读取权限后操作。
        </p>
      ) : loading ? (
        <p role="status" className="py-5 text-secondary">
          正在读取人员…
        </p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="acs-data-table">
              <thead>
                <tr>
                  {[
                    "工号",
                    "姓名",
                    "所属部门",
                    "人员类型",
                    "人员状态",
                    "操作",
                  ].map((h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {users.map((u, i) => (
                  <tr key={u.user_id ?? i}>
                    <td>{show(u.emp_no)}</td>
                    <td>{show(u.name ?? u.display_name)}</td>
                    <td>{show(u.dept_name ?? u.dept_id)}</td>
                    <td>{show(u.user_type && types[u.user_type])}</td>
                    <td>
                      <span
                        className={`acs-status ${u.status === "ACTIVE" ? "text-success" : "text-secondary"}`}
                      >
                        {show(u.status && statuses[u.status])}
                      </span>
                    </td>
                    <td className="whitespace-nowrap">
                      <button
                        className="acs-btn-outline"
                        disabled={!token || !u.user_id || detailLoading}
                        onClick={() => void openUser(u.user_id!)}
                      >
                        详情
                      </button>
                      {canWrite && (
                        <button
                          className="acs-btn-outline ml-2"
                          disabled={!token || !u.user_id || detailLoading}
                          onClick={() => void openUser(u.user_id!, true)}
                        >
                          编辑
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!users.length && !listError && (
            <p className="py-5 text-center text-sm text-secondary">
              暂无人员数据
            </p>
          )}
          <div className="mt-3 overflow-x-auto p-1">
            <div className="flex min-w-max items-center justify-between gap-3 whitespace-nowrap text-sm">
              <div className="flex shrink-0 items-center gap-2">
                <select
                  aria-label="每页数量"
                  className="acs-control !h-9 !w-[120px] shrink-0 !py-1"
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                >
                  {[10, 20, 50, 100].map((n) => (
                    <option key={n} value={n}>
                      {n}条/页
                    </option>
                  ))}
                </select>
                <span className="whitespace-nowrap text-secondary tabular-nums">
                  {total ? (page - 1) * pageSize + 1 : 0} to{" "}
                  {Math.min(page * pageSize, total)} of {total}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1 tabular-nums">
                <button
                  type="button"
                  className="acs-btn-outline !h-9 !min-h-9 !w-8 !p-0"
                  aria-label="上一页"
                  disabled={page <= 1}
                  onClick={() => setPage((v) => v - 1)}
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                </button>
                <span aria-current="page" className="min-w-6 text-center">
                  {page}
                </span>
                <button
                  type="button"
                  className="acs-btn-outline !h-9 !min-h-9 !w-8 !p-0"
                  aria-label="下一页"
                  disabled={page >= pageCount}
                  onClick={() => setPage((v) => v + 1)}
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </>
      )}
      {detailLoading && (
        <p role="status" className="text-sm text-secondary">
          正在读取人员详情…
        </p>
      )}
      {token && form !== undefined && canWrite && (
        <UserForm
          token={token}
          user={form}
          canFace={canFace}
          policy={policy}
          close={() => setForm(undefined)}
          onUnauthorized={onUnauthorized}
          completed={(id, msg) => {
            setForm(undefined);
            setNotice(msg);
            setRevision((v) => v + 1);
            void openUser(id);
          }}
        />
      )}
      {token && detail && canRead && (
        <UserDetails
          key={detail.user_id}
          token={token}
          user={detail}
          canWrite={canWrite}
          canFace={canFace}
          policy={policy}
          close={() => setDetail(null)}
          edit={() => void openUser(detail.user_id!, true)}
          onUnauthorized={onUnauthorized}
          changed={(msg, close) => {
            setNotice(msg);
            setRevision((v) => v + 1);
            if (close) setDetail(null);
          }}
        />
      )}
    </section>
  );
}
