import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import Pagination from "../layouts/Pagination";
import { ApiError } from "../api/client";
import {
  isUserPreviewEnabled,
  listUsers,
  getUser,
  createUser,
  updateUser,
  disableUser,
  listCredentials,
  uploadFace,
  revokeCredential,
  getSecurityPolicy,
  getSyncStatus,
  type SyncStatus,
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
const readSubconId = (user: UserDetail | null): number | null | undefined => {
  if (!user || !("subcon_id" in user)) return undefined;
  const value = user.subcon_id;
  return value === null ||
    (typeof value === "number" && Number.isSafeInteger(value) && value > 0)
    ? value
    : undefined;
};
const show = (v: unknown) => (v == null || v === "" ? "—" : String(v));
const time = (v?: string | null) =>
  v && Number.isFinite(Date.parse(v))
    ? new Date(v).toLocaleString("zh-CN")
    : "—";
const message = (e: unknown) => (e instanceof Error ? e.message : "操作失败。");
const faceError = (e: unknown) => {
  if (e instanceof ApiError && e.status === 409) {
    if (e.code === 2008)
      return `检测到相似人脸，请确认后重新录入。${message(e)}`;
    if (e.code === 9006) return `凭证冲突，请确认已有凭证。${message(e)}`;
  }
  return message(e);
};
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
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none bg-transparent p-0 text-primary backdrop:bg-overlay"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (dialog && !busy && e.target === e.currentTarget) close();
      }}
    >
      <div
        className={`flex h-full ${dialog ? "items-center justify-center" : "justify-end"}`}
      >
        <section className={dialog ? "acs-dialog" : "acs-drawer"}>
          <header className="acs-drawer-header">
            <h2 className="acs-title">{title}</h2>
            <button
              type="button"
              className="acs-btn-outline !bg-transparent"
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
  beforePick,
}: {
  file: File | null;
  change: (file: File | null) => void;
  disabled?: boolean;
  beforePick?: () => boolean;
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
        人脸建档照片
        <input
          type="file"
          accept="image/jpeg,image/png"
          disabled={disabled}
          className="acs-control"
          onClick={(e) => {
            if (beforePick && !beforePick()) e.preventDefault();
          }}
          onChange={(e) => {
            if (beforePick && !beforePick()) {
              e.target.value = "";
              return;
            }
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

// 隐私策略未返回完整布尔值时，不允许修改授权或录入人脸。
function isPolicyReady(policy: SecurityPolicy | null) {
  return (
    typeof policy?.privacy_require_consent_checkbox === "boolean" &&
    typeof policy?.privacy_enable_opt_out === "boolean"
  );
}

function UserForm({
  token,
  user,
  canFace,
  policy,
  policyError,
  retryPolicy,
  close,
  completed,
  onUnauthorized,
}: {
  token: string | undefined;
  user: UserDetail | null;
  canFace: boolean;
  policy: SecurityPolicy | null;
  policyError: string;
  retryPolicy: () => void;
  close: () => void;
  completed: (id: string, notice: string) => void;
  onUnauthorized?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [authorization, setAuthorization] = useState<"" | "agree" | "reject">(
    user?.biometric_opt_out ? "reject" : user?.consent_signed_at ? "agree" : "",
  );
  const [authorizationWarning, setAuthorizationWarning] = useState(false);
  const [authorizationDialog, setAuthorizationDialog] = useState(false);
  const [consent, setConsent] = useState(dateInput(user?.consent_signed_at));
  // 编辑资料保存成功后，仅重试人脸上传，避免重复更新人员版本。
  const [profileSaved, setProfileSaved] = useState(false);
  const [createdId, setCreatedId] = useState("");
  const subconId = readSubconId(user);
  const [userType, setUserType] = useState<CreateUserRequest["user_type"]>(
    user?.user_type ?? "EMPLOYEE",
  );
  const policyReady = isPolicyReady(policy);
  const consentRequired = policy?.privacy_require_consent_checkbox === true;
  const faceAllowed =
    canFace &&
    policyReady &&
    authorization !== "reject" &&
    (!user || typeof user.biometric_opt_out === "boolean") &&
    (!consentRequired || (authorization === "agree" && !!consent)) &&
    (!user || user.status === "ACTIVE");

  function beforePick() {
    if (faceAllowed) return true;
    if (
      canFace &&
      policyReady &&
      consentRequired &&
      authorization !== "reject"
    ) {
      setAuthorizationWarning(true);
      setAuthorizationDialog(true);
    }
    return false;
  }

  function changeAuthorization(value: "agree" | "reject") {
    if (!policyReady || (value === "reject" && !policy?.privacy_enable_opt_out))
      return;
    if (value === "agree" && authorization === "reject") setConsent("");
    setAuthorization(value);
    setAuthorizationWarning(false);
    if (value === "reject") setFile(null);
  }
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
    if (
      data.has("subcon_id") &&
      str("subcon_id") &&
      (!Number.isSafeInteger(num("subcon_id")) || Number(num("subcon_id")) <= 0)
    ) {
      setError("请输入有效的外包厂商 ID。");
      return;
    }
    if (
      policyReady &&
      authorization === "agree" &&
      !Number.isFinite(Date.parse(consent))
    ) {
      setError("请填写实际同意书签署时间。");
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
      authorization !== "reject" &&
      authorization !== "agree"
    ) {
      setError("请填写实际同意书签署时间。");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    let saved = Boolean(createdId);
    let updated = profileSaved;
    try {
      if (!saved && !updated) {
        const body: CreateUserRequest = {
          user_id: id,
          emp_no: str("emp_no") || null,
          name: str("name") || null,
          user_type: str("user_type") as CreateUserRequest["user_type"],
          dept_id: num("dept_id"),
          ...(data.has("subcon_id") ? { subcon_id: num("subcon_id") } : {}),
          shift_id: num("shift_id"),
          email: str("email"),
          phone: str("phone"),
          valid_until: str("valid_until")
            ? new Date(str("valid_until")).toISOString()
            : null,
        };
        // 未选择授权时，新建人员仅传空签署时间，不默认记为拒绝。
        if (!user) {
          body.consent_signed_at = null;
          body.biometric_opt_out = false;
        }
        if (authorization === "agree" && policyReady) {
          body.consent_signed_at =
            user?.consent_signed_at &&
            !user.biometric_opt_out &&
            consent === dateInput(user.consent_signed_at)
              ? user.consent_signed_at
              : new Date(consent).toISOString();
          body.biometric_opt_out = false;
        } else if (
          authorization === "reject" &&
          policy?.privacy_enable_opt_out
        ) {
          // 已有签署记录保留，不能因拒绝而清除历史签署时间。
          body.biometric_opt_out = true;
        }
        if (user) {
          if (user.version == null)
            throw new Error("缺少人员版本，请重新打开编辑。");
          await updateUser(token, id, { ...body, version: user.version });
          updated = true;
          setProfileSaved(true);
        } else {
          await createUser(token, body);
          saved = true;
          setCreatedId(id);
        }
      }
      if (file) {
        await uploadFace(token, id, file);

        completed(
          id,
          user
            ? "人员资料更新及人脸建档成功，请查看设备名册同步状态。"
            : "人员创建及人脸建档成功，请查看设备名册同步状态。",
        );
      } else {
        completed(id, user ? "人员资料已更新。" : "人员已创建。");
      }
    } catch (e) {
      unauthorized(e, onUnauthorized);

      // 只有人员资料更新阶段发生版本冲突时，才锁定表单。
      if (user && !updated && e instanceof ApiError && e.status === 409) {
        setConflict(true);
      }
      if (!user && !saved && !(e instanceof ApiError)) {
        setConflict(true);
      }

      setError(
        updated
          ? `人员资料已更新；人脸录入未完成：${faceError(e)}`
          : saved
            ? `人员已创建；人脸录入未确认：${faceError(e)} 请先查看凭证状态，再决定是否重试。`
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
          disabled={busy || !!createdId || conflict || profileSaved}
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
              value={userType}
              onChange={(e) =>
                setUserType(e.target.value as CreateUserRequest["user_type"])
              }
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
              ["subcon_id", "外包厂商 ID", subconId],
              ["shift_id", "班次 ID", user?.shift_id],
            ] as const
          ).map(([k, label, v]) => (
            <label
              key={k}
              className={
                k === "subcon_id" && userType !== "CONTRACTOR"
                  ? "hidden"
                  : "acs-label"
              }
              hidden={k === "subcon_id" && userType !== "CONTRACTOR"}
            >
              {label}
              <input
                className="acs-control"
                type="number"
                min={1}
                step={1}
                name={k}
                defaultValue={v ?? ""}
                disabled={
                  k === "subcon_id" &&
                  (userType !== "CONTRACTOR" ||
                    (!!user && subconId === undefined))
                }
              />
              {k === "subcon_id" && user && subconId === undefined && (
                <span className="text-xs text-secondary">
                  人员详情未返回外包厂商 ID，暂不可编辑。
                </span>
              )}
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
          <fieldset
            className="space-y-2"
            disabled={!policyReady || !!createdId}
          >
            <legend className="acs-label">
              生物特征授权{" "}
              {(consentRequired || authorizationWarning) && (
                <span className="text-danger">*</span>
              )}
            </legend>
            <div className="flex items-center gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="biometric_authorization"
                  checked={authorization === "agree"}
                  onChange={() => changeAuthorization("agree")}
                />
                同意
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="biometric_authorization"
                  checked={authorization === "reject"}
                  disabled={!policyReady || !policy?.privacy_enable_opt_out}
                  onChange={() => changeAuthorization("reject")}
                />
                拒绝
              </label>
            </div>
            {authorization === "agree" &&
              !user?.consent_signed_at &&
              !user?.biometric_opt_out &&
              !consentRequired && (
                <button
                  type="button"
                  className="acs-btn-outline"
                  onClick={() => {
                    setAuthorization("");
                    setConsent("");
                    setAuthorizationWarning(false);
                    setError("");
                  }}
                >
                  取消选择
                </button>
              )}
            {authorizationWarning && consentRequired && !faceAllowed && (
              <p role="alert" className="text-sm text-danger">
                请先完成生物特征同意书签署。
              </p>
            )}
            <label className="acs-label">
              同意书实际签署时间{" "}
              {authorization === "agree" && (
                <span className="text-danger">*</span>
              )}
              <input
                className="acs-control"
                type="datetime-local"
                required={authorization === "agree"}
                disabled={authorization !== "agree"}
                value={consent}
                onChange={(e) => setConsent(e.target.value)}
              />
            </label>
          </fieldset>
          {!policyReady && (
            <div className="space-y-2 text-sm text-secondary">
              <p>{policyError || "正在读取隐私策略…"}</p>
              {policyError && (
                <button
                  type="button"
                  className="acs-btn-outline"
                  onClick={retryPolicy}
                >
                  重试读取隐私策略
                </button>
              )}
            </div>
          )}
        </fieldset>
        {canFace && !createdId && (
          <FacePicker
            file={file}
            change={setFile}
            disabled={
              !policyReady ||
              authorization === "reject" ||
              busy ||
              conflict ||
              (!!user && user.status !== "ACTIVE")
            }
            beforePick={beforePick}
          />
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
              createdId || profileSaved
                ? completed(
                    createdId || user!.user_id!,
                    "人员资料已保存，请查看人脸凭证状态。",
                  )
                : close()
            }
          >
            {createdId || profileSaved ? "查看人员详情" : "取消"}
          </button>
          <button
            className="acs-btn-primary"
            disabled={busy || conflict || (profileSaved && !file)}
          >
            {busy ? "正在保存…" : profileSaved ? "重新上传" : "保存"}
          </button>
        </div>
        {conflict && (
          <p className="text-sm text-secondary">
            请关闭并重新查询人员资料，确认实际保存结果后再操作。
          </p>
        )}
      </form>
      {authorizationDialog && (
        <Overlay
          title="提示"
          dialog
          close={() => setAuthorizationDialog(false)}
        >
          <p className="text-sm">
            请先完成生物特征同意书签署，再上传人脸照片。
          </p>
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              className="acs-btn-primary"
              onClick={() => setAuthorizationDialog(false)}
            >
              确定
            </button>
          </div>
        </Overlay>
      )}
    </Overlay>
  );
}

function UserDetails({
  token,
  user,
  canWrite,
  canFace,
  policy,
  policyError,
  retryPolicy,
  close,
  edit,
  changed,
  onUnauthorized,
}: {
  token: string | undefined;
  user: UserDetail;
  canWrite: boolean;
  canFace: boolean;
  policy: SecurityPolicy | null;
  policyError: string;
  retryPolicy: () => void;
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
  const policyReady = isPolicyReady(policy);
  const faceBlockedReason = !canFace
    ? "没有人脸凭证写入权限。"
    : user.status !== "ACTIVE"
      ? "人员未启用，暂不可录入人脸。"
      : !policyReady
        ? policyError || "正在读取隐私策略…"
        : user.biometric_opt_out === true
          ? "该人员已拒绝生物特征授权，暂不可录入人脸。"
          : user.biometric_opt_out !== false
            ? "无法确认人员的生物特征授权状态，请刷新人员详情。"
            : policy?.privacy_require_consent_checkbox === true &&
                !user.consent_signed_at
              ? "请先编辑人员，保存实际生物特征授权后再录入人脸。"
              : "";
  const faceAllowed = !faceBlockedReason;
  useEffect(() => {
    if (tab !== "face") return;
    const c = new AbortController();
    listCredentials(token, id, { cred_type: "FACE" }, c.signal)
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
        action === "revoke"
          ? "人脸凭证已撤销。"
          : "人脸建档成功，请查看设备名册同步状态。",
      );
      setAction(null);
      setFile(null);
      setFaces(null);
      setRevision((v) => v + 1);
    } catch (e) {
      unauthorized(e, onUnauthorized);
      setError(
        `${action === "upload" ? faceError(e) : message(e)} 请刷新凭证确认实际结果后再操作。`,
      );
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
      <div className="mb-3 flex flex-wrap items-center gap-3 border-b border-border">
        <button
          type="button"
          aria-pressed={tab === "base"}
          className={`acs-tab ${tab === "base" ? "acs-tab-active" : ""}`}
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
          type="button"
          aria-pressed={tab === "face"}
          className={`acs-tab ${tab === "face" ? "acs-tab-active" : ""}`}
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
        {tab === "face" && (
          <button
            type="button"
            className="acs-refresh-btn ml-auto"
            title="刷新凭证"
            aria-label="刷新凭证"
            disabled={busy || (faces === null && !error)}
            onClick={() => {
              setAction(null);
              setFaces(null);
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
              className={faces === null && !error ? "animate-spin" : ""}
              aria-hidden="true"
            >
              <path d="M20 7v5h-5M4 17v-5h5M6 7a8 8 0 0 1 13 1l1 4M18 17a8 8 0 0 1-13-1l-1-4" />
            </svg>
          </button>
        )}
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
              [
                "外包厂商 ID",
                readSubconId(user) === undefined
                  ? "未返回"
                  : readSubconId(user),
              ],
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
                "生物特征授权",
                user.biometric_opt_out === true
                  ? "已拒绝"
                  : user.biometric_opt_out !== false
                    ? "未返回"
                    : user.consent_signed_at
                      ? "已同意"
                      : "未签署",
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
          {faces === null && !error && (
            <p className="text-secondary">正在读取人脸凭证…</p>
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
                  {faceAllowed && (
                    <button
                      className="acs-btn-primary"
                      disabled={busy}
                      onClick={() => {
                        setCredId(f.cred_id);
                        setFile(null);
                        setAction("upload");
                      }}
                    >
                      重新录入
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
          <div className="flex flex-col items-center gap-3 py-8 text-center empty:hidden">
            {faces?.length === 0 && (
              <>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-12 w-12 text-secondary"
                  aria-hidden="true"
                >
                  <path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m13-5v3a2 2 0 0 1-2 2h-3M9 10h.01M15 10h.01M9 15a4 4 0 0 0 6 0" />
                </svg>
                <p className="text-secondary">未录入人脸凭证</p>
              </>
            )}
            {canFace && !faceAllowed && (
              <div className="flex flex-col items-center gap-3 text-sm text-secondary">
                <p>{faceBlockedReason}</p>
                {user.status === "ACTIVE" && !policyReady && policyError && (
                  <button
                    type="button"
                    className="acs-btn-outline"
                    disabled={busy}
                    onClick={retryPolicy}
                  >
                    重试读取隐私策略
                  </button>
                )}
                {canWrite &&
                  user.status === "ACTIVE" &&
                  policyReady &&
                  (user.biometric_opt_out === true ||
                    !user.consent_signed_at) && (
                    <button
                      type="button"
                      className="acs-btn-outline"
                      disabled={busy}
                      onClick={edit}
                    >
                      编辑授权
                    </button>
                  )}
              </div>
            )}
          </div>
          {faceAllowed && faces && !action && (
            <button
              type="button"
              className="flex w-full items-center justify-center gap-2 border border-border py-3 text-sm text-accent"
              disabled={busy}
              onClick={() => {
                setCredId(undefined);
                setFile(null);
                setAction("upload");
              }}
            >
              <span aria-hidden="true" className="text-lg leading-none">
                +
              </span>
              新增人脸
            </button>
          )}
        </div>
      )}
      {action && (
        <div
          className={
            action === "upload"
              ? "mt-3 space-y-3"
              : "mt-4 space-y-3 border-t border-border pt-3"
          }
        >
          {action === "upload" ? (
            <FacePicker
              file={file}
              change={(nextFile) => {
                setFile(nextFile);
                setError("");
              }}
              disabled={busy || !faceAllowed}
            />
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

function RosterSync({
  token,
  close,
  onUnauthorized,
}: {
  token: string | undefined;
  close: () => void;
  onUnauthorized?: () => void;
}) {
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    getSyncStatus(token, c.signal)
      .then((r) => {
        if (c.signal.aborted) return;
        if (
          !r ||
          !Number.isInteger(r.current_version) ||
          !Array.isArray(r.devices)
        )
          throw new Error("名册同步响应格式异常。");
        setSync(r);
      })
      .catch((e) => {
        if (!c.signal.aborted) {
          setError(message(e));
          unauthorized(e, onUnauthorized);
        }
      });
    return () => c.abort();
  }, [token, revision, onUnauthorized]);
  return (
    <Overlay title="设备名册同步状态" close={close}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-medium">名册版本</h3>
          <button
            type="button"
            className="acs-refresh-btn ml-auto"
            title="刷新同步状态"
            aria-label="刷新同步状态"
            disabled={sync === null && !error}
            onClick={() => {
              setSync(null);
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
              className={sync === null && !error ? "animate-spin" : ""}
              aria-hidden="true"
            >
              <path d="M20 7v5h-5M4 17v-5h5M6 7a8 8 0 0 1 13 1l1 4M18 17a8 8 0 0 1-13-1l-1-4" />
            </svg>
          </button>
        </div>
        <p className="text-sm text-secondary">显示各设备已同步的名册版本。</p>
        {sync === null && !error && (
          <p role="status" className="text-secondary">
            正在读取同步状态…
          </p>
        )}
        {sync && (
          <>
            <Detail fields={[["当前名册版本", sync.current_version]]} />
            {sync.devices?.length === 0 && (
              <p className="text-secondary">暂无设备同步记录。</p>
            )}
            {sync.devices?.map((d, i) => {
              const valid =
                Number.isInteger(d.synced_version) &&
                Number.isInteger(sync.current_version);
              const equal = valid && d.synced_version === sync.current_version;
              const pending =
                valid && d.synced_version! < sync.current_version!;
              return (
                <div
                  key={d.device_mac ?? i}
                  className="border border-border p-3 space-y-2"
                >
                  <Detail
                    fields={[
                      ["设备 MAC", d.device_mac],
                      ["已同步版本", d.synced_version],
                      ["最后同步时间", time(d.last_sync_at)],
                    ]}
                  />
                  <p
                    className={`text-sm ${equal ? "text-success" : "text-secondary"}`}
                  >
                    {equal
                      ? "已同步至当前名册版本"
                      : pending
                        ? "待同步至当前版本"
                        : "同步状态未知"}
                  </p>
                </div>
              );
            })}
          </>
        )}
      </div>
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
  onUnauthorized: handleUnauthorized,
}: Props) {
  // App 在预览模式下未传入 session.permissions，仅本地预览管理员使用完整 UI 权限。
  const previewAdmin = !token && preview && isUserPreviewEnabled();
  // 临时人脸联调配置，Go 隐私策略接口实现后移除。
  const previewFacePolicy =
    import.meta.env.DEV &&
    previewAdmin &&
    import.meta.env.VITE_PREVIEW_FACE_POLICY === "true";
  const has = (p: string) =>
    previewAdmin ||
    permissions.includes("ALL_PERMISSIONS") ||
    permissions.includes(p);
  const canOperate = Boolean(token) || previewAdmin;
  const canRead = canOperate && has("USER_READ");
  const canWrite = canOperate && has("USER_WRITE");
  const canFace = canOperate && has("CREDENTIAL_WRITE");
  // 预览请求若返回 401，显示真实错误，不触发正式会话失效处理。
  const onUnauthorized = token ? handleUnauthorized : undefined;
  const [serverPolicy, setPolicy] = useState<SecurityPolicy | null>(null);
  const [serverPolicyError, setPolicyError] = useState("");
  const [policyRevision, setPolicyRevision] = useState(0);

  // 临时人脸联调策略，Go 隐私策略接口实现后移除。
  const policy = previewFacePolicy
    ? ({
        privacy_require_consent_checkbox: false,
        privacy_enable_opt_out: false,
      } as SecurityPolicy)
    : serverPolicy;

  const policyError = previewFacePolicy ? "" : serverPolicyError;
  const retryPolicy = () => {
    setPolicy(null);
    setPolicyError("");
    setPolicyRevision((v) => v + 1);
  };
  const [listResult, setListResult] = useState<{
    key: string;
    users: User[];
    total: number;
    error: string;
  } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // 操作成功提示在 3 秒后自动清除。
  useEffect(() => {
    if (!notice) return;

    const timer = window.setTimeout(() => {
      setNotice("");
    }, 3000);

    return () => window.clearTimeout(timer);
  }, [notice]);
  const [filters, setFilters] = useState<UserQuery>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [revision, setRevision] = useState(0);
  const [detail, setDetail] = useState<UserDetail | null>(null);
  const [syncOpen, setSyncOpen] = useState(false);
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
    if (!canRead || !(canWrite || canFace) || previewFacePolicy) return;
    const c = new AbortController();
    getSecurityPolicy(token, c.signal)
      .then((r) => {
        if (c.signal.aborted) return;
        if (!isPolicyReady(r)) throw new Error("隐私策略响应缺少必要字段。");
        setPolicy(r);
        setPolicyError("");
      })
      .catch((e) => {
        if (c.signal.aborted) return;
        setPolicy(null);
        setPolicyError(
          `无法读取隐私策略，暂不可修改授权或录入人脸：${message(e)}`,
        );
        unauthorized(e, onUnauthorized);
      });
    return () => c.abort();
    // }, [token, canRead, canWrite, canFace, onUnauthorized, policyRevision]);
  }, [
    token,
    canRead,
    canWrite,
    canFace,
    onUnauthorized,
    policyRevision,
    previewFacePolicy,
  ]);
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
    if (!canRead || !id || (edit && !canWrite)) return;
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
  return (
    <section aria-label="人员凭证" className="acs-panel acs-page">
      <div className="acs-panel-header">
        <h2 className="acs-title">人员凭证</h2>
        {canRead && (
          <button
            type="button"
            className="acs-btn-outline ml-auto"
            onClick={() => setSyncOpen(true)}
          >
            设备名册同步
          </button>
        )}
        <button
          type="button"
          className={`acs-refresh-btn ${canRead ? "" : "ml-auto"}`}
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
        className="acs-filter-bar"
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
        <div className="acs-filter-actions xl:justify-self-end whitespace-nowrap">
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
                        className="acs-btn-outline !bg-transparent"
                        disabled={!canRead || !u.user_id || detailLoading}
                        onClick={() => void openUser(u.user_id!)}
                      >
                        详情
                      </button>
                      {canWrite && (
                        <button
                          className="acs-btn-outline !bg-transparent ml-2"
                          disabled={!canRead || !u.user_id || detailLoading}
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
          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </>
      )}
      {detailLoading && (
        <p role="status" className="text-sm text-secondary">
          正在读取人员详情…
        </p>
      )}
      {canRead && syncOpen && (
        <RosterSync
          token={token}
          close={() => setSyncOpen(false)}
          onUnauthorized={onUnauthorized}
        />
      )}
      {form !== undefined && canWrite && (
        <UserForm
          token={token}
          user={form}
          canFace={canFace}
          policy={policy}
          policyError={policyError}
          retryPolicy={retryPolicy}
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
      {detail && canRead && (
        <UserDetails
          key={detail.user_id}
          token={token}
          user={detail}
          canWrite={canWrite}
          canFace={canFace}
          policy={policy}
          policyError={policyError}
          retryPolicy={retryPolicy}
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
