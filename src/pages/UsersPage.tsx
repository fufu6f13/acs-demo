import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { stepUpAuth } from "../api/authApi";
import Pagination from "../layouts/Pagination";
import { ApiError, LocalizedError, getErrorText } from "../api/client";
import {
  // isUserPreviewEnabled, // 【暂停登录】不再依赖 Preview。
  listUsers,
  getUser,
  createUser,
  updateUser,
  disableUser,
  listCredentials,
  uploadFace,
  importUsers,
  uploadFaceBatch,
  resetUserApb,
  exportUserPrivacy,
  type ImportResult,
  type FaceBatchEnrollResult,
  addCredential,
  updateCredential,
  type CreateCredentialRequest,
  type UpdateCredentialRequest,
  revokeCredential,
  // 【暂停生物特征授权】
  // getSecurityPolicy,
  getSyncStatus,
  triggerSync,
  type SyncStatus,
  type User,
  type UserDetail,
  type UserQuery,
  type CreateUserRequest,
  type Credential,
  // 【暂停生物特征授权】
  // type SecurityPolicy,
} from "../api/userApi";

// 【暂停登录】原页面认证参数。
type Props = {
  token?: string;
  // preview?: boolean;
  permissions?: string[];
  onUnauthorized?: () => void;
  onBreadcrumbChange?: (label: string) => void;
};
const types = {
  EMPLOYEE: "users.type.EMPLOYEE",
  CONTRACTOR: "users.type.CONTRACTOR",
  VISITOR: "users.type.VISITOR",
  VIP: "users.type.VIP",
};
const statuses = {
  ACTIVE: "users.status.ACTIVE",
  SUSPENDED: "users.status.SUSPENDED",
  BLACKLIST: "users.status.BLACKLIST",
};
const credentialStatuses = {
  ACTIVE: "users.credentialStatus.ACTIVE",
  REVOKED: "users.credentialStatus.REVOKED",
  EXPIRED: "users.credentialStatus.EXPIRED",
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
const time = (v: string | null | undefined, locale: string) =>
  v && Number.isFinite(Date.parse(v))
    ? new Date(v).toLocaleString(locale)
    : "—";
type UserMessage = string | Error | ((t: TFunction) => string);
const message = (e: unknown): UserMessage =>
  e instanceof Error ? e : "users.error.operation";
function renderMessage(t: TFunction, value: UserMessage): string {
  if (typeof value === "function") return value(t);
  if (typeof value === "string") return value ? t(value) : "";
  return getErrorText(t, value);
}
function faceError(t: TFunction, e: unknown): string {
  const detail = renderMessage(t, message(e));
  if (e instanceof ApiError && e.status === 409) {
    if (e.code === 2008) return t("users.error.similarFace", { detail });
    if (e.code === 9006) return t("users.error.credentialConflict", { detail });
  }
  return detail;
}

// 【暂停登录】原会话失效回调。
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
  const { t } = useTranslation();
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
              className="acs-icon-btn acs-close-btn"
              aria-label={t("devices.close")}
              disabled={busy}
              onClick={close}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </header>
          {children}
        </section>
      </div>
    </dialog>
  );
}
function Detail({ fields }: { fields: [string, unknown][] }) {
  const { t } = useTranslation();
  return (
    <dl className="acs-detail-grid">
      {fields.map(([k, v]) => (
        <div key={k}>
          <dt>{t(k)}</dt>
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
  const { t } = useTranslation();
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
        {t("users.facePhoto")}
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
              setError("users.error.photoFormat");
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
            alt={t("users.photoPreview")}
            className="mx-auto max-h-48 max-w-full object-contain"
            onError={() => {
              change(null);
              setError("users.error.photoDecode");
            }}
          />
          <p className="break-all text-sm">{file.name}</p>
          <button
            type="button"
            className="acs-btn-outline"
            disabled={disabled}
            onClick={() => change(null)}
          >
            {t("users.removePhoto")}
          </button>
        </>
      )}
      <p className="text-sm text-secondary">{t("users.photoLimit")}</p>
      {error && (
        <p role="alert" className="acs-alert-danger">
          {renderMessage(t, error)}
        </p>
      )}
    </div>
  );
}

// 【暂停生物特征授权】
// // 隐私策略未返回完整布尔值时，不允许修改授权或录入人脸。
// function isPolicyReady(policy: SecurityPolicy | null) {
// return (
// typeof policy?.privacy_require_consent_checkbox === "boolean" &&
// typeof policy?.privacy_enable_opt_out === "boolean"
// );
// }

function BatchImportDrawer({
  token,
  mode,
  close,
  completed,
  onUnauthorized,
}: {
  token?: string;
  mode: "csv" | "zip";
  close: () => void;
  completed: () => void;
  onUnauthorized?: () => void;
}) {
  const { t } = useTranslation();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<UserMessage>("");
  const [result, setResult] = useState<
    ImportResult | FaceBatchEnrollResult | null
  >(null);
  const [match, setMatch] = useState<"emp_no" | "user_id">("emp_no");
  const [policy, setPolicy] = useState("");
  const lock = useRef(false);
  const face = mode === "zip";
  const users = face ? null : (result as ImportResult | null);
  const photos = face ? (result as FaceBatchEnrollResult | null) : null;
  const preview = result?.dry_run === true;
  const finished = result?.dry_run === false;
  // CSV 合约没有结构化冲突码：不根据 message 猜测冲突类型。
  const conflict = face
    ? (photos?.skipped ?? 0) > 0
    : (users?.skipped ?? 0) > 0;
  const blocked =
    preview && ((result?.failed ?? 0) > 0 || !!users?.errors?.length);
  function reset() {
    setResult(null);
    setPolicy("");
    setError("");
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (
      !token ||
      !file ||
      lock.current ||
      finished ||
      blocked ||
      (preview && conflict && !policy)
    )
      return;

    lock.current = true;
    setBusy(true);
    setError("");

    try {
      // 第一次提交：自动预检。
      if (!preview) {
        const next = face
          ? await uploadFaceBatch(token, file, {
              dry_run: true,
              match_by: match,
              on_conflict: "SKIP",
            })
          : await importUsers(token, file, {
              dry_run: true,
              on_conflict: "SKIP",
            });

        if (!next || next.dry_run !== true) {
          throw new LocalizedError("api.invalidResponse");
        }

        // 存在冲突或错误时，显示预检结果，
        // 等待用户处理，不继续正式导入。
        if (
          (next.failed ?? 0) > 0 ||
          (next.skipped ?? 0) > 0 ||
          ("errors" in next && !!next.errors?.length)
        ) {
          setResult(next);
          return;
        }
      }

      // 无冲突时自动执行；
      // 存在冲突时，由用户选择处理方式后执行。
      const next = face
        ? await uploadFaceBatch(token, file, {
            dry_run: false,
            match_by: match,
            on_conflict: policy === "OVERWRITE" ? "OVERWRITE" : "SKIP",
          })
        : await importUsers(token, file, {
            dry_run: false,
            on_conflict:
              policy === "UPDATE"
                ? "UPDATE"
                : policy === "SKIP"
                  ? "SKIP"
                  : "ABORT",
          });

      if (!next || next.dry_run !== false) {
        throw new LocalizedError("api.invalidResponse");
      }

      setResult(next);
      completed();
    } catch (e) {
      unauthorized(e, onUnauthorized);
      setError(message(e));
      resetAfterFailure();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function resetAfterFailure() {
    setResult(null);
    setPolicy("");
  }
  return (
    <Overlay
      title={t(face ? "users.batch.faceTitle" : "users.batch.userTitle")}
      close={close}
      busy={busy}
    >
      <form className="acs-form" onSubmit={submit}>
        {!result ? (
          <>
            {!face && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-secondary">
                  {t("users.batch.userLimit")}
                </span>
                <a
                  className="acs-btn-outline"
                  href={`${import.meta.env.BASE_URL}templates/users_import_sample.csv`}
                  download
                >
                  {t("users.batch.downloadTemplate")}
                </a>
              </div>
            )}
            <label className="acs-label">
              {t("users.batch.file")} <span className="text-danger">*</span>
              <input
                className="acs-control"
                type="file"
                accept={face ? ".zip" : ".csv,.xlsx"}
                disabled={busy}
                onChange={(e) => {
                  const next = e.target.files?.[0];
                  e.target.value = "";
                  if (!next) return;
                  reset();
                  if (
                    !next.size ||
                    !(face ? /\.zip$/i : /\.(csv|xlsx)$/i).test(next.name)
                  ) {
                    setFile(null);
                    setError("users.batch.invalidFile");
                    return;
                  }
                  setFile(next);
                }}
              />
            </label>
            {file && (
              <div className="flex items-center justify-between gap-2">
                <span className="break-all text-sm">{file.name}</span>
                <button
                  type="button"
                  className="acs-btn-outline"
                  disabled={busy}
                  onClick={() => {
                    setFile(null);
                    reset();
                  }}
                >
                  {t("users.batch.removeFile")}
                </button>
              </div>
            )}
            {face && (
              <label className="acs-label">
                {t("users.batch.matchBy")}
                <select
                  className="acs-control"
                  disabled={busy}
                  value={match}
                  onChange={(e) =>
                    setMatch(
                      e.target.value === "user_id" ? "user_id" : "emp_no",
                    )
                  }
                >
                  <option value="emp_no">{t("users.employeeNo")}</option>
                  <option value="user_id">{t("users.userId")}</option>
                </select>
              </label>
            )}
            <p className="text-sm text-secondary">
              {t(face ? "users.batch.faceLimit" : "users.batch.previewHint")}
            </p>
          </>
        ) : (
          <>
            <p className="break-all text-sm">{file?.name}</p>
            <p className="text-sm">
              {t(
                preview
                  ? "users.batch.previewResult"
                  : "users.batch.importResult",
              )}
            </p>
            {users && (
              <Detail
                fields={[
                  ["users.batch.total", users.total_rows],
                  ["users.batch.created", users.created],
                  ["users.batch.updated", users.updated],
                  ["users.batch.skipped", users.skipped],
                  ["users.batch.failed", users.failed],
                ]}
              />
            )}
            {photos && (
              <Detail
                fields={[
                  ["users.batch.total", photos.total_entries],
                  [
                    preview ? "users.batch.passed" : "users.batch.enrolled",
                    photos.enrolled,
                  ],
                  ["users.batch.skipped", photos.skipped],
                  ["users.batch.failed", photos.failed],
                ]}
              />
            )}
            {!!users?.errors?.length && (
              <div className="acs-import-results">
                <table className="acs-data-table">
                  <thead>
                    <tr>
                      <th>{t("users.batch.row")}</th>
                      <th>{t("users.batch.field")}</th>
                      <th>{t("users.batch.message")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.errors.map((v, i) => (
                      <tr key={i}>
                        <td>{show(v.row)}</td>
                        <td>{show(v.field)}</td>
                        <td>{show(v.message)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!!photos?.results?.length && (
              <div className="acs-import-results">
                <table className="acs-data-table">
                  <thead>
                    <tr>
                      <th>{t("users.batch.file")}</th>
                      <th>{t("users.userId")}</th>
                      <th>{t("devices.statusLabel")}</th>
                      <th>{t("users.batch.message")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {photos.results.map((v, i) => (
                      <tr key={i}>
                        <td>{v.file}</td>
                        <td>{show(v.user_id)}</td>
                        <td>
                          {t(
                            `users.batch.status.${preview && v.status === "ENROLLED" ? "PASSED" : v.status}`,
                          )}
                        </td>
                        <td>{show(v.message ?? v.error_code)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {blocked && (
              <p className="acs-alert-danger">{t("users.batch.fixErrors")}</p>
            )}
            {preview && conflict && !blocked && (
              <label className="acs-label">
                {t("users.batch.selectConflictPolicy")}
                <select
                  className="acs-control"
                  value={policy}
                  disabled={busy}
                  onChange={(e) => setPolicy(e.target.value)}
                >
                  <option value="" disabled>
                    {t("users.batch.selectConflictPolicy")}
                  </option>
                  <option value="SKIP">{t("users.batch.skip")}</option>
                  <option value={face ? "OVERWRITE" : "UPDATE"}>
                    {t(face ? "users.batch.overwrite" : "users.batch.update")}
                  </option>
                </select>
              </label>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="acs-alert-danger">
            {renderMessage(t, error)}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="acs-btn-outline"
            disabled={busy}
            onClick={() => {
              if (result) {
                reset();
                if (finished) setFile(null);
              } else close();
            }}
          >
            {t(
              result
                ? finished
                  ? "users.batch.reimport"
                  : "users.batch.back"
                : "devices.cancel",
            )}
          </button>
          {finished ? (
            <button type="button" className="acs-btn-primary" onClick={close}>
              {t("users.batch.completed")}
            </button>
          ) : (
            <button
              className="acs-btn-primary"
              disabled={
                busy || !file || blocked || (preview && conflict && !policy)
              }
            >
              {t(busy ? "users.processing" : "users.batch.confirmImport")}
            </button>
          )}
        </div>
      </form>
    </Overlay>
  );
}

function UserForm({
  token,
  user,
  canFace,
  // 【暂停生物特征授权】
  // policy,
  // policyError,
  // retryPolicy,
  close,
  completed,
  onUnauthorized,
}: {
  token: string | undefined;
  user: UserDetail | null;
  canFace: boolean;
  // 【暂停生物特征授权】
  // policy: SecurityPolicy | null;
  // policyError: UserMessage;
  // retryPolicy: () => void;
  close: () => void;
  completed: (id: string, notice: string) => void;
  onUnauthorized?: () => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState<UserMessage>("");
  const [conflict, setConflict] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  // 【暂停生物特征授权】
  // const [authorization, setAuthorization] = useState<"" | "agree" | "reject">(
  // user?.biometric_opt_out ? "reject" : user?.consent_signed_at ? "agree" : "",
  // );
  // const [authorizationWarning, setAuthorizationWarning] = useState(false);
  // const [authorizationDialog, setAuthorizationDialog] = useState(false);
  // const [consent, setConsent] = useState(dateInput(user?.consent_signed_at));
  // 编辑资料保存成功后，仅重试人脸上传，避免重复更新人员版本。
  const [profileSaved, setProfileSaved] = useState(false);
  const [createdId, setCreatedId] = useState("");
  const subconId = readSubconId(user);
  const [userType, setUserType] = useState<CreateUserRequest["user_type"]>(
    user?.user_type ?? "EMPLOYEE",
  );
  // 【暂停生物特征授权】
  // const policyReady = isPolicyReady(policy);
  // const consentRequired = policy?.privacy_require_consent_checkbox === true;
  // const faceAllowed =
  // // canFace && // 【暂停登录】保留隐私策略校验。
  // policyReady &&
  // authorization !== "reject" &&
  // (!user || typeof user.biometric_opt_out === "boolean") &&
  // (!consentRequired || (authorization === "agree" && !!consent)) &&
  // (!user || user.status === "ACTIVE");

  // function beforePick() {
  // if (faceAllowed) return true;
  // if (
  // // canFace &&
  // policyReady &&
  // consentRequired &&
  // authorization !== "reject"
  // ) {
  // setAuthorizationWarning(true);
  // setAuthorizationDialog(true);
  // }
  // return false;
  // }

  // function changeAuthorization(value: "agree" | "reject") {
  // if (!policyReady || (value === "reject" && !policy?.privacy_enable_opt_out))
  // return;
  // if (value === "agree" && authorization === "reject") setConsent("");
  // setAuthorization(value);
  // setAuthorizationWarning(false);
  // if (value === "reject") setFile(null);
  // }
  // 联调期间不依赖隐私策略接口；保留已有拒绝及人员状态限制。
  const faceAllowed =
    canFace &&
    (!user || (user.status === "ACTIVE" && user.biometric_opt_out === false));
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!token || lock.current || conflict) return;
    const data = new FormData(e.currentTarget);
    const str = (k: string) => String(data.get(k) ?? "").trim();
    const num = (k: string) => (str(k) ? Number(str(k)) : null);
    const id = createdId || user?.user_id || str("user_id");
    if (!id) {
      setError("users.error.requiredId");
      return;
    }
    if (
      data.has("subcon_id") &&
      str("subcon_id") &&
      (!Number.isSafeInteger(num("subcon_id")) || Number(num("subcon_id")) <= 0)
    ) {
      setError("users.error.invalidSubcon");
      return;
    }
    // 【暂停生物特征授权】
    // if (
    // policyReady &&
    // authorization === "agree" &&
    // !Number.isFinite(Date.parse(consent))
    // ) {
    // setError("users.error.consentTime");
    // return;
    // }
    if (file && !faceAllowed) {
      setError("users.error.facePolicy");
      return;
    }
    // 【暂停生物特征授权】
    // if (
    // !user &&
    // !createdId &&
    // policy?.privacy_require_consent_checkbox &&
    // authorization !== "reject" &&
    // authorization !== "agree"
    // ) {
    // setError("users.error.consentTime");
    // return;
    // }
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
        // 【暂停生物特征授权】
        // // 未选择授权时，新建人员仅传空签署时间，不默认记为拒绝。
        // if (!user) {
        // body.consent_signed_at = null;
        // body.biometric_opt_out = false;
        // }
        // if (authorization === "agree" && policyReady) {
        // body.consent_signed_at =
        // user?.consent_signed_at &&
        // !user.biometric_opt_out &&
        // consent === dateInput(user.consent_signed_at)
        // ? user.consent_signed_at
        // : new Date(consent).toISOString();
        // body.biometric_opt_out = false;
        // } else if (
        // authorization === "reject" &&
        // policy?.privacy_enable_opt_out
        // ) {
        // // 已有签署记录保留，不能因拒绝而清除历史签署时间。
        // body.biometric_opt_out = true;
        // }
        if (user) {
          if (user.version == null)
            throw new LocalizedError("users.error.missingVersion");
          // await updateUser(token, id, { ...body, version: user.version });
          await updateUser(token, id, { ...body, version: user.version });
          updated = true;
          setProfileSaved(true);
        } else {
          // await createUser(token, body);
          await createUser(token, body);
          saved = true;
          setCreatedId(id);
        }
      }
      if (file) {
        // await uploadFace(token, id, file);
        await uploadFace(token, id, file);

        completed(id, user ? "users.updatedWithFace" : "users.createdWithFace");
      } else {
        completed(id, user ? "users.updated" : "users.created");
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

      setError(() =>
        updated
          ? (translate: TFunction) =>
              translate("users.error.updatedFace", {
                detail: faceError(translate, e),
              })
          : saved
            ? (translate: TFunction) =>
                translate("users.error.createdFace", {
                  detail: faceError(translate, e),
                })
            : message(e),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Overlay
      title={user ? t("users.editUser") : t("users.addUser")}
      close={() =>
        createdId ? completed(createdId, "users.createdCheck") : close()
      }
      busy={busy}
    >
      <form className="acs-form" onSubmit={submit}>
        <fieldset
          disabled={busy || !!createdId || conflict || profileSaved}
          className="space-y-3"
        >
          <label className="acs-label">
            {t("users.userId")} <span className="text-danger">*</span>
            <input
              className="acs-control"
              name="user_id"
              required
              defaultValue={user?.user_id}
              disabled={!!user}
            />
          </label>
          <label className="acs-label">
            {t("users.employeeNo")}
            <input
              className="acs-control"
              name="emp_no"
              defaultValue={user?.emp_no ?? ""}
            />
          </label>
          <label className="acs-label">
            {t("users.name")}
            <input
              className="acs-control"
              name="name"
              defaultValue={user?.name ?? ""}
            />
          </label>
          <label className="acs-label">
            {t("users.userType")} <span className="text-danger">*</span>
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
                  {t(v)}
                </option>
              ))}
            </select>
          </label>
          {(
            [
              ["dept_id", "users.deptId", user?.dept_id],
              ["subcon_id", "users.subconId", subconId],
              ["shift_id", "users.shiftId", user?.shift_id],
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
              {t(label)}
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
                  {t("users.subconUnavailable")}
                </span>
              )}
            </label>
          ))}
          <label className="acs-label">
            {t("users.email")}
            <input
              className="acs-control"
              type="email"
              name="email"
              defaultValue={user?.email ?? ""}
            />
          </label>
          <label className="acs-label">
            {t("users.phone")}
            <input
              className="acs-control"
              type="tel"
              name="phone"
              defaultValue={user?.phone ?? ""}
            />
          </label>
          <label className="acs-label">
            {t("users.validUntilOptional")}
            <input
              className="acs-control"
              type="datetime-local"
              name="valid_until"
              defaultValue={dateInput(user?.valid_until)}
            />
          </label>
          {/* 【暂停生物特征授权】
          <fieldset
            className="space-y-2"
            disabled={!policyReady || !!createdId}
          >
            <legend className="acs-label">
              {t("users.biometricAuthorization")}{" "}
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
                {t("users.agree")}
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="biometric_authorization"
                  checked={authorization === "reject"}
                  disabled={!policyReady || !policy?.privacy_enable_opt_out}
                  onChange={() => changeAuthorization("reject")}
                />
                {t("users.reject")}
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
                  {t("users.clearSelection")}
                </button>
              )}
            {authorizationWarning && consentRequired && !faceAllowed && (
              <p role="alert" className="text-sm text-danger">
                {t("users.signFirst")}
              </p>
            )}
            <label className="acs-label">
              {t("users.consentActual")}{" "}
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
              <p>{renderMessage(t, policyError || "users.loadingPolicy")}</p>
              {policyError && (
                <button
                  type="button"
                  className="acs-btn-outline"
                  onClick={retryPolicy}
                >
                  {t("users.retryPolicy")}
                </button>
              )}
            </div>
          )}
          */}
        </fieldset>
        {/* {canFace && !createdId && ( */}
        {canFace && !createdId && (
          <FacePicker
            file={file}
            change={setFile}
            disabled={
              // 【暂停生物特征授权】
              // !policyReady ||
              // authorization === "reject" ||
              !faceAllowed ||
              busy ||
              conflict ||
              (!!user && user.status !== "ACTIVE")
            }
            // 【暂停生物特征授权】
            // beforePick={beforePick}
          />
        )}
        {error && (
          <p role="alert" className="acs-alert-danger">
            {renderMessage(t, error)}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="acs-btn-outline"
            disabled={busy}
            onClick={() =>
              createdId || profileSaved
                ? completed(createdId || user!.user_id!, "users.savedCheck")
                : close()
            }
          >
            {createdId || profileSaved
              ? t("users.viewDetail")
              : t("devices.cancel")}
          </button>
          <button
            className="acs-btn-primary"
            disabled={busy || conflict || (profileSaved && !file)}
          >
            {busy
              ? t("devices.saving")
              : profileSaved
                ? t("users.retryUpload")
                : t("users.save")}
          </button>
        </div>
        {conflict && (
          <p className="text-sm text-secondary">{t("users.conflictHint")}</p>
        )}
      </form>
      {/* 【暂停生物特征授权】
      {authorizationDialog && (
        <Overlay
          title={t("users.hint")}
          dialog
          close={() => setAuthorizationDialog(false)}
        >
          <p className="text-sm">{t("users.signBeforeUpload")}</p>
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              className="acs-btn-primary"
              onClick={() => setAuthorizationDialog(false)}
            >
              {t("users.ok")}
            </button>
          </div>
        </Overlay>
      )}
      */}
    </Overlay>
  );
}

const otherCredentialTypes = [
  "CARD",
  "LICENSE_PLATE",
  "STANDALONE_PIN",
  "MFA_PIN",
  "DYNAMIC_QR",
] as const;
const cardTechnologies = [
  "NONE",
  "MIFARE_CLASSIC_1K",
  "MIFARE_DESFIRE_EV3",
] as const;

function CredentialForm({
  credential,
  busy,
  cancel,
  submit,
}: {
  credential?: Credential;
  busy: boolean;
  cancel: () => void;
  submit: (body: CreateCredentialRequest | UpdateCredentialRequest) => void;
}) {
  const { t } = useTranslation();
  const [type, setType] = useState<NonNullable<Credential["cred_type"]>>(
    credential?.cred_type ?? "CARD",
  );
  const [tech, setTech] = useState<string>(credential?.card_tech ?? "NONE");
  const [error, setError] = useState("");
  const face = type === "FACE";
  const pin = type === "STANDALONE_PIN" || type === "MFA_PIN";
  const secret = pin || type === "DYNAMIC_QR";
  const desfire = type === "CARD" && tech === "MIFARE_DESFIRE_EV3";
  const originalStart = dateInput(credential?.valid_start);
  const originalEnd = dateInput(credential?.valid_end);
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const value = String(data.get("cred_value") ?? "").trim();
    const key = String(data.get("desfire_key_hex") ?? "").trim();
    const start = String(data.get("valid_start") ?? "");
    const end = String(data.get("valid_end") ?? "");
    if (start && end && Date.parse(start) >= Date.parse(end))
      return setError("users.error.credentialDates");
    if (!face && (!credential || !secret) && !value)
      return setError("users.error.credentialValue");
    if (pin && value && !/^[0-9]{6}$/.test(value))
      return setError("users.error.credentialPin");
    if (
      desfire &&
      (!credential || tech !== credential.card_tech || key) &&
      !/^[0-9a-fA-F]{32}$/.test(key)
    )
      return setError("users.error.desfireKey");
    const body: UpdateCredentialRequest = {};
    if (
      !face &&
      (!credential || (value && (secret || value !== credential.cred_value)))
    )
      body.cred_value = value;
    if (credential ? start !== originalStart : !!start)
      body.valid_start = start ? new Date(start).toISOString() : null;
    if (credential ? end !== originalEnd : !!end)
      body.valid_end = end ? new Date(end).toISOString() : null;
    if (
      type === "CARD" &&
      tech !== credential?.card_tech &&
      cardTechnologies.some((v) => v === tech)
    )
      body.card_tech = tech as NonNullable<Credential["card_tech"]>;
    if (desfire && key) body.desfire_key_hex = key;
    setError("");
    if (credential) {
      if (!Object.keys(body).length) return cancel();
      submit(body);
    } else {
      submit({
        ...body,
        cred_type: type,
        cred_value: value,
        card_tech: body.card_tech ?? "NONE",
      });
    }
  }
  return (
    <form
      className={
        credential ? "acs-form" : "acs-form mt-4 border-t border-border pt-3"
      }
      onSubmit={save}
    >
      <fieldset disabled={busy} className="space-y-3">
        <label className="acs-label">
          {t("users.credentialType")} <span className="text-danger">*</span>
          <select
            className="acs-control"
            value={type}
            disabled={!!credential}
            onChange={(e) => {
              setType(e.target.value as typeof type);
              setTech("NONE");
              setError("");
            }}
          >
            {face && (
              <option value="FACE">{t("monitor.credentials.FACE")}</option>
            )}
            {otherCredentialTypes.map((v) => (
              <option key={v} value={v}>
                {t(`monitor.credentials.${v}`)}
              </option>
            ))}
          </select>
        </label>
        {!face && (
          <label className="acs-label">
            {t(`users.credentialValueLabels.${type}`)}{" "}
            {(!credential || !secret) && <span className="text-danger">*</span>}
            <input
              key={type}
              className="acs-control"
              name="cred_value"
              type={secret ? "password" : "text"}
              autoComplete="off"
              required={!credential || !secret}
              defaultValue={secret ? "" : (credential?.cred_value ?? "")}
              placeholder={
                credential && secret
                  ? t("users.keepCredentialValue")
                  : undefined
              }
              inputMode={pin ? "numeric" : undefined}
              pattern={pin ? "[0-9]{6}" : undefined}
              maxLength={pin ? 6 : undefined}
            />
          </label>
        )}
        {type === "CARD" && (
          <label className="acs-label">
            {t("users.cardTech")}
            <select
              className="acs-control"
              value={tech}
              disabled={
                !!credential &&
                !cardTechnologies.some((v) => v === credential.card_tech)
              }
              onChange={(e) => setTech(e.target.value)}
            >
              {!cardTechnologies.some((v) => v === tech) && (
                <option value={tech}>{tech}</option>
              )}
              {cardTechnologies.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        )}
        {desfire && (
          <label className="acs-label">
            {t("users.desfireKey")}{" "}
            {(!credential || tech !== credential.card_tech) && (
              <span className="text-danger">*</span>
            )}
            <input
              className="acs-control"
              type="password"
              name="desfire_key_hex"
              autoComplete="off"
              required={!credential || tech !== credential.card_tech}
              pattern="[0-9a-fA-F]{32}"
              maxLength={32}
              placeholder={
                credential && tech === credential.card_tech
                  ? t("users.keepCredentialValue")
                  : undefined
              }
            />
          </label>
        )}
        {(
          [
            ["valid_start", "users.validFrom", originalStart],
            ["valid_end", "users.validEnd", originalEnd],
          ] as const
        ).map(([name, label, value]) => (
          <label key={name} className="acs-label">
            {t(label)}
            <input
              className="acs-control"
              type="datetime-local"
              name={name}
              defaultValue={value}
            />
          </label>
        ))}
      </fieldset>
      {error && (
        <p role="alert" className="acs-alert-danger">
          {t(error)}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          className="acs-btn-outline"
          disabled={busy}
          onClick={cancel}
        >
          {t("devices.cancel")}
        </button>
        <button className="acs-btn-primary" disabled={busy}>
          {t(busy ? "users.processing" : "users.save")}
        </button>
      </div>
    </form>
  );
}

function UserDetails({
  token,
  user,
  canWrite,
  canFace,
  canSensitive,
  // 【暂停生物特征授权】
  // policy,
  // policyError,
  // retryPolicy,
  close,
  edit,
  changed,
  onUnauthorized,
}: {
  token: string | undefined;
  user: UserDetail;
  canWrite: boolean;
  canFace: boolean;
  canSensitive: boolean;
  // 【暂停生物特征授权】
  // policy: SecurityPolicy | null;
  // policyError: UserMessage;
  // retryPolicy: () => void;
  close: () => void;
  edit: () => void;
  changed: (notice: string, close?: boolean) => void;
  onUnauthorized?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage || i18n.language;
  const [tab, setTab] = useState<"base" | "face" | "other">("base");
  const [faces, setFaces] = useState<Credential[] | null>(null);
  const [error, setError] = useState<UserMessage>("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [action, setAction] = useState<
    | "upload"
    | "disable"
    | "revoke"
    | "add"
    | "edit"
    | "resetApb"
    | "privacy"
    | null
  >(null);
  const [reason, setReason] = useState("");
  const [credId, setCredId] = useState<number | undefined>();
  const [file, setFile] = useState<File | null>(null);
  const lock = useRef(false);
  const id = user.user_id!;
  // 【暂停生物特征授权】
  // const policyReady = isPolicyReady(policy);
  // // const faceBlockedReason = !canFace
  // //   ? "没有人脸凭证写入权限。"
  // //   : user.status !== "ACTIVE"
  // const faceBlockedReason =
  // user.status !== "ACTIVE"
  // ? "users.faceInactive"
  // : !policyReady
  // ? policyError || "users.loadingPolicy"
  // : user.biometric_opt_out === true
  // ? "users.faceRejected"
  // : user.biometric_opt_out !== false
  // ? "users.faceUnknown"
  // : policy?.privacy_require_consent_checkbox === true &&
  // !user.consent_signed_at
  // ? "users.faceNeedConsent"
  // : "";
  // 不依赖策略加载；保留人员状态和已记录的拒绝/未知状态。
  const faceBlockedReason =
    user.status !== "ACTIVE"
      ? "users.faceInactive"
      : user.biometric_opt_out === true
        ? "users.faceRejected"
        : user.biometric_opt_out !== false
          ? "users.faceUnknown"
          : "";
  const faceAllowed = canFace && !faceBlockedReason;
  useEffect(() => {
    if (tab === "base" || !token) return;
    const c = new AbortController();
    // listCredentials(token, id, { cred_type: "FACE" }, c.signal)
    listCredentials(
      token,
      id,
      tab === "face" ? { cred_type: "FACE" } : undefined,
      c.signal,
    )
      .then((r) => {
        if (!c.signal.aborted) {
          if (!Array.isArray(r))
            throw new LocalizedError("users.error.invalidCredentials");
          setFaces(
            tab === "face" ? r : r.filter((v) => v.cred_type !== "FACE"),
          );
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) {
          setError(message(e));
          unauthorized(e, onUnauthorized);
        }
      });
    return () => c.abort();
    // }, [token, id, tab, revision, onUnauthorized]);
  }, [token, id, tab, revision, onUnauthorized]);
  async function execute() {
    if (!token || lock.current || !action) return;
    if (
      action !== "disable" &&
      action !== "revoke" &&
      action !== "upload" &&
      action !== "resetApb"
    )
      return;
    if (action === "disable" && (!canWrite || user.status !== "ACTIVE")) return;
    if (action === "upload" && (!file || !faceAllowed)) return;
    // 【暂停登录】原权限条件，凭证 ID 校验仍保留。
    // if (
    //   (action === "disable" && !canWrite) ||
    //   (action === "revoke" && (!canFace || credId == null))
    // )
    //   return;
    if (action === "revoke" && (!canFace || credId == null)) return;
    if (action === "resetApb" && (!canSensitive || !reason.trim())) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (action === "resetApb") {
        await resetUserApb(token, id, reason.trim());
        changed("users.apb.resetSuccess");
        setAction(null);
        setReason("");
        return;
      }
      if (action === "disable") {
        // await disableUser(token, id);
        await disableUser(token, id);
        changed("users.disabled", true);
        return;
      }
      // if (action === "revoke") await revokeCredential(token, id, credId!);
      if (action === "revoke") await revokeCredential(token, id, credId!);
      // else await uploadFace(token, id, file!, credId);
      else await uploadFace(token, id, file!, credId);
      changed(
        action === "revoke"
          ? tab === "other"
            ? "users.credentialRevoked"
            : "users.faceRevoked"
          : "users.faceCreated",
      );
      setAction(null);
      setFile(null);
      setFaces(null);
      setRevision((v) => v + 1);
    } catch (e) {
      unauthorized(e, onUnauthorized);
      if (action === "resetApb") {
        setError(message(e));
        return;
      }
      setError(
        () => (translate: TFunction) =>
          translate("users.error.checkCredential", {
            detail:
              action === "upload"
                ? faceError(translate, e)
                : renderMessage(translate, message(e)),
          }),
      );
      setAction(null);
      setFile(null);
      setFaces(null);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function saveCredential(
    body: CreateCredentialRequest | UpdateCredentialRequest,
  ) {
    if (
      !token ||
      !canFace ||
      lock.current ||
      user.status !== "ACTIVE" ||
      (action !== "add" && action !== "edit")
    )
      return;
    if (action === "edit" && credId == null) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (action === "add")
        await addCredential(token, id, body as CreateCredentialRequest);
      else await updateCredential(token, id, credId!, body);
      changed("users.credentialSaved");
      setAction(null);
      setFaces(null);
      setRevision((v) => v + 1);
    } catch (e) {
      unauthorized(e, onUnauthorized);
      setError(message(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function renderCredentialForm(credential?: Credential) {
    return (
      <>
        {credential && (
          <Detail
            fields={[
              ["users.credentialId", credential.cred_id],
              [
                "devices.statusLabel",
                credential.status && t(credentialStatuses[credential.status]),
              ],
            ]}
          />
        )}
        <CredentialForm
          key={credential?.cred_id ?? "new"}
          credential={credential}
          busy={busy}
          cancel={() => {
            setAction(null);
            setError("");
          }}
          submit={(body) => void saveCredential(body)}
        />
        {credential && error && (
          <p role="alert" className="acs-alert-danger">
            {renderMessage(t, error)}
          </p>
        )}
      </>
    );
  }
  return (
    <Overlay title={t("users.userDetail")} close={close} busy={busy}>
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
          {t("users.baseInfo")}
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
          {t("users.faceCredential")}
        </button>
        <button
          type="button"
          aria-pressed={tab === "other"}
          className={`acs-tab ${tab === "other" ? "acs-tab-active" : ""}`}
          disabled={busy}
          onClick={() => {
            if (tab !== "other") {
              setFaces(null);
              setTab("other");
            }
            setAction(null);
            setError("");
          }}
        >
          {t("users.otherCredentials")}
        </button>
        {tab !== "base" && (
          <button
            type="button"
            className="acs-refresh-btn ml-auto"
            title={t("users.refreshCredentials")}
            aria-label={t("users.refreshCredentials")}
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
              ["users.userId", id],
              ["users.empNo", user.emp_no],
              ["users.name", user.name],
              ["users.displayName", user.display_name],
              ["users.userType", user.user_type && t(types[user.user_type])],
              ["users.dept", user.dept_name ?? user.dept_id],
              [
                "users.subconId",
                readSubconId(user) === undefined
                  ? t("users.notReturned")
                  : readSubconId(user),
              ],
              ["users.shiftId", user.shift_id],
              ["users.emailShort", user.email],
              ["users.phoneShort", user.phone],
              ["devices.statusLabel", user.status && t(statuses[user.status])],
              ["users.validFrom", time(user.valid_from, locale)],
              [
                "users.validUntil",
                user.valid_until === null
                  ? t("users.permanent")
                  : time(user.valid_until, locale),
              ],
              ["users.consentTime", time(user.consent_signed_at, locale)],
              [
                "users.biometricAuthorization",
                user.biometric_opt_out === true
                  ? t("users.rejected")
                  : user.biometric_opt_out !== false
                    ? t("users.notReturned")
                    : user.consent_signed_at
                      ? t("users.agreed")
                      : t("users.unsigned"),
              ],
            ]}
          />
          {canWrite && (
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              {canSensitive && (
                <button
                  className="acs-btn-outline"
                  disabled={busy}
                  onClick={() => {
                    setReason("");
                    setError("");
                    setAction("resetApb");
                  }}
                >
                  {t("users.apb.reset")}
                </button>
              )}
              {canSensitive && (
                <button
                  className="acs-btn-outline"
                  disabled={busy}
                  onClick={() => {
                    setError("");
                    setAction("privacy");
                  }}
                >
                  {t("users.privacy.export")}
                </button>
              )}
              <button
                className="acs-btn-outline"
                disabled={busy || user.status !== "ACTIVE"}
                onClick={() => setAction("disable")}
              >
                {t("users.disableUser")}
              </button>
              <button
                className="acs-btn-primary"
                disabled={busy}
                onClick={edit}
              >
                {t("devices.edit")}
              </button>
            </div>
          )}
        </>
      ) : tab === "other" ? (
        <div className="space-y-3">
          {faces === null && !error && (
            <p className="text-secondary">{t("users.loadingCredentials")}</p>
          )}
          {faces?.map((f, i) => (
            <div
              key={f.cred_id ?? i}
              className="border border-border p-3 space-y-2"
            >
              {canFace &&
              action === "edit" &&
              f.cred_id != null &&
              credId === f.cred_id ? (
                renderCredentialForm(f)
              ) : (
                <>
                  <Detail
                    fields={[
                      ["users.credentialId", f.cred_id],
                      [
                        "users.credentialType",
                        f.cred_type &&
                          t(`monitor.credentials.${f.cred_type}`, {
                            defaultValue: f.cred_type,
                          }),
                      ],
                      [
                        "users.credentialValue",
                        f.cred_type === "CARD" ||
                        f.cred_type === "LICENSE_PLATE"
                          ? f.cred_value
                          : "******",
                      ],
                      [
                        "devices.statusLabel",
                        f.status && t(credentialStatuses[f.status]),
                      ],
                      ["users.validFrom", time(f.valid_start, locale)],
                      ["users.validEnd", time(f.valid_end, locale)],
                      ...(f.cred_type === "CARD"
                        ? ([
                            ["users.cardTech", f.card_tech],
                            ["users.keyVersion", f.key_version],
                          ] as [string, unknown][])
                        : []),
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
                          setError("");
                        }}
                      >
                        {t("users.revoke")}
                      </button>
                      {user.status === "ACTIVE" &&
                        otherCredentialTypes.some((v) => v === f.cred_type) && (
                          <button
                            className="acs-btn-primary"
                            disabled={busy}
                            onClick={() => {
                              setCredId(f.cred_id);
                              setAction("edit");
                              setError("");
                            }}
                          >
                            {t("devices.edit")}
                          </button>
                        )}
                    </div>
                  )}
                </>
              )}
            </div>
          ))}
          {faces?.length === 0 && (
            <p className="py-8 text-center text-secondary">
              {t("users.noCredentials")}
            </p>
          )}
          {canFace && user.status === "ACTIVE" && faces && !action && (
            <button
              type="button"
              className="flex w-full items-center justify-center gap-2 border border-border py-3 text-sm text-accent"
              disabled={busy}
              onClick={() => {
                setCredId(undefined);
                setAction("add");
                setError("");
              }}
            >
              <span aria-hidden="true" className="text-lg leading-none">
                +
              </span>
              {t("users.addCredential")}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {faces === null && !error && (
            <p className="text-secondary">{t("users.loadingFaces")}</p>
          )}
          {faces?.map((f, i) => (
            <div
              key={f.cred_id ?? i}
              className="border border-border p-3 space-y-2"
            >
              {canFace &&
              action === "edit" &&
              f.cred_id != null &&
              credId === f.cred_id ? (
                renderCredentialForm(f)
              ) : (
                <>
                  <Detail
                    fields={[
                      ["users.credentialId", f.cred_id],
                      ["users.credentialType", t("monitor.credentials.FACE")],
                      [
                        "devices.statusLabel",
                        f.status && t(credentialStatuses[f.status]),
                      ],
                      ["users.validFrom", time(f.valid_start, locale)],
                      ["users.validEnd", time(f.valid_end, locale)],
                    ]}
                  />
                  {/* {canFace && f.cred_id != null && f.status === "ACTIVE" && ( */}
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
                        {t("users.revoke")}
                      </button>
                      {user.status === "ACTIVE" && (
                        <button
                          className="acs-btn-primary"
                          disabled={busy}
                          onClick={() => {
                            setCredId(f.cred_id);
                            setAction("edit");
                            setError("");
                          }}
                        >
                          {t("devices.edit")}
                        </button>
                      )}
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
                          {t("users.reenroll")}
                        </button>
                      )}
                    </div>
                  )}
                </>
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
                <p className="text-secondary">{t("users.noFaces")}</p>
              </>
            )}
            {/* {canFace && !faceAllowed && ( */}
            {canFace && !faceAllowed && (
              <div className="flex flex-col items-center gap-3 text-sm text-secondary">
                <p>{renderMessage(t, faceBlockedReason)}</p>
                {/* 【暂停生物特征授权】
                {user.status === "ACTIVE" && !policyReady && policyError && (
                  <button
                    type="button"
                    className="acs-btn-outline"
                    disabled={busy}
                    onClick={retryPolicy}
                  >
                    {t("users.retryPolicy")}
                  </button>
                )}
                */}
                {/* {canWrite && */}
                {/* 【暂停生物特征授权】
                {user.status === "ACTIVE" &&
                  policyReady &&
                  (user.biometric_opt_out === true ||
                    !user.consent_signed_at) && (
                    <button
                      type="button"
                      className="acs-btn-outline"
                      disabled={busy}
                      onClick={edit}
                    >
                      {t("users.editAuthorization")}
                    </button>
                  )}
                */}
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
              {t("users.addFace")}
            </button>
          )}
        </div>
      )}
      {canFace && action === "add" && renderCredentialForm()}
      {((action === "disable" && canWrite) ||
        (action === "revoke" && canFace) ||
        (action === "upload" && faceAllowed) ||
        (action === "resetApb" && canSensitive)) && (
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
          ) : action === "resetApb" ? (
            <>
              <p className="text-sm">{t("users.apb.confirmReset")}</p>
              <label className="acs-label">
                {t("users.apb.reason")} <span className="text-danger">*</span>
                <textarea
                  className="acs-control"
                  rows={3}
                  value={reason}
                  disabled={busy}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
            </>
          ) : (
            <p>
              {action === "disable"
                ? t("users.confirmDisable")
                : t(
                    tab === "other"
                      ? "users.confirmCredentialRevoke"
                      : "users.confirmRevoke",
                  )}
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
              {t("devices.cancel")}
            </button>
            <button
              className="acs-btn-primary"
              disabled={
                busy ||
                (action === "upload" && (!file || !faceAllowed)) ||
                (action === "resetApb" && !reason.trim())
              }
              onClick={() => void execute()}
            >
              {busy
                ? t("users.processing")
                : action === "upload"
                  ? t("users.upload")
                  : t("users.confirm")}
            </button>
          </div>
        </div>
      )}
      {action === "privacy" && canSensitive && (
        <form
          className="acs-form mt-4 border-t border-border pt-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!token || lock.current) return;
            const form = e.currentTarget;
            const data = new FormData(form);
            const credential = String(data.get("credential") ?? "");
            const type = data.get("type") === "TOTP" ? "TOTP" : "PASSWORD";
            const format = data.get("format") === "csv" ? "csv" : "json";
            const from = String(data.get("from") ?? "");
            const to = String(data.get("to") ?? "");
            lock.current = true;
            setBusy(true);
            setError("");
            try {
              const auth = await stepUpAuth(token, {
                target_action: "exportUserPrivacyData",
                reauth_credential: { type, value: credential },
              });
              if (!auth?.step_up_token)
                throw new LocalizedError("api.invalidResponse");
              const blob = await exportUserPrivacy(
                token,
                id,
                auth.step_up_token,
                {
                  format,
                  ...(from ? { from: new Date(from).toISOString() } : {}),
                  ...(to ? { to: new Date(to).toISOString() } : {}),
                },
              );
              const url = URL.createObjectURL(blob);
              const link = document.createElement("a");
              link.href = url;
              link.download = `privacy-${id.replace(/[^a-zA-Z0-9_-]/g, "_")}.${format}`;
              document.body.appendChild(link);
              link.click();
              link.remove();
              window.setTimeout(() => URL.revokeObjectURL(url), 1000);
              changed("users.privacy.exportSuccess");
              setAction(null);
            } catch (e) {
              setError(message(e));
            } finally {
              form.reset();
              lock.current = false;
              setBusy(false);
            }
          }}
        >
          <fieldset disabled={busy} className="space-y-3">
            <p className="text-sm text-secondary">
              {t("users.privacy.stepUpRequired")}
            </p>
            <label className="acs-label">
              {t("users.privacy.format")}
              <select className="acs-control" name="format">
                <option value="json">JSON</option>
                <option value="csv">CSV</option>
              </select>
            </label>
            <label className="acs-label">
              {t("users.privacy.from")}
              <input
                className="acs-control"
                type="datetime-local"
                name="from"
              />
            </label>
            <label className="acs-label">
              {t("users.privacy.to")}
              <input className="acs-control" type="datetime-local" name="to" />
            </label>
            <label className="acs-label">
              {t("users.privacy.method")}
              <select className="acs-control" name="type">
                <option value="PASSWORD">{t("users.privacy.password")}</option>
                <option value="TOTP">TOTP</option>
              </select>
            </label>
            <label className="acs-label">
              {t("users.privacy.credential")}
              <input
                className="acs-control"
                type="password"
                name="credential"
                autoComplete="off"
                required
              />
            </label>
          </fieldset>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="acs-btn-outline"
              disabled={busy}
              onClick={() => {
                setAction(null);
                setError("");
              }}
            >
              {t("devices.cancel")}
            </button>
            <button className="acs-btn-primary" disabled={busy}>
              {t(busy ? "users.processing" : "users.privacy.verifyAndExport")}
            </button>
          </div>
        </form>
      )}
      {error && action !== "edit" && (
        <p role="alert" className="acs-alert-danger mt-3">
          {renderMessage(t, error)}
        </p>
      )}
    </Overlay>
  );
}

// 名册同步使用同级页签，复用人员列表的表格、筛选和分页样式。
function RosterSync({
  token,
  canSync,
  onUnauthorized,
  sync,
  error,
  refresh,
}: {
  token: string | undefined;
  canSync: boolean;
  onUnauthorized?: () => void;
  sync: SyncStatus | null;
  error: UserMessage;
  refresh: () => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage || i18n.language;
  const [filters, setFilters] = useState({ keyword: "", status: "" });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  // null 表示关闭抽屉，空字符串表示全部设备，其余为指定设备 MAC。
  const [target, setTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<UserMessage>("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;

    const timer = window.setTimeout(() => {
      setNotice("");
    }, 3000);

    return () => window.clearTimeout(timer);
  }, [notice]);
  const lock = useRef(false);
  const devices = sync?.devices ?? [];
  const syncState = (version?: number) => {
    const current = sync?.current_version;
    if (!Number.isInteger(version) || !Number.isInteger(current))
      return "unknown";
    if (version === current) return "synced";
    return version! < current! ? "pending" : "unknown";
  };
  const synced = devices.filter(
    (d) => syncState(d.synced_version) === "synced",
  ).length;
  const pending = devices.filter(
    (d) => syncState(d.synced_version) === "pending",
  ).length;
  const filtered = devices.filter(
    (d) =>
      (d.device_mac ?? "")
        .toLowerCase()
        .includes(filters.keyword.toLowerCase()) &&
      (!filters.status || syncState(d.synced_version) === filters.status),
  );
  const currentPage = Math.min(
    page,
    Math.max(1, Math.ceil(filtered.length / pageSize)),
  );
  const labels = {
    synced: "users.sync.synced",
    pending: "users.sync.pending",
    unknown: "users.sync.unknown",
  };
  const selectedDevice = devices.find((d) => d.device_mac === target);
  function openSync(mac: string) {
    setTarget(mac);
    setActionError("");
    setNotice("");
  }
  async function submitSync() {
    if (
      !token ||
      !canSync ||
      lock.current ||
      target === null ||
      !sync ||
      error ||
      (target !== "" && !selectedDevice) ||
      !devices.length
    )
      return;
    lock.current = true;
    setBusy(true);
    setActionError("");
    try {
      await triggerSync(token, target === "" ? undefined : target);
      setTarget(null);
      setNotice("users.sync.requestSent");
      refresh();
    } catch (e) {
      unauthorized(e, onUnauthorized);
      setActionError(message(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <form
        className="acs-filter-bar"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          setFilters({
            keyword: String(data.get("keyword") ?? "").trim(),
            status: String(data.get("status") ?? ""),
          });
          setPage(1);
        }}
        onReset={() => {
          setFilters({ keyword: "", status: "" });
          setPage(1);
        }}
      >
        <input
          className="acs-control"
          name="keyword"
          aria-label={t("devices.deviceMac")}
          placeholder={t("devices.deviceMac")}
        />
        <select
          className="acs-control"
          name="status"
          aria-label={t("users.sync.status")}
        >
          <option value="">{t("users.sync.allStatuses")}</option>
          {Object.entries(labels).map(([key, label]) => (
            <option key={key} value={key}>
              {t(label)}
            </option>
          ))}
        </select>
        <div className="acs-filter-actions col-span-full xl:col-span-3 xl:col-start-3 xl:justify-self-end whitespace-nowrap">
          <button className="acs-btn-primary">{t("devices.query")}</button>
          <button type="reset" className="acs-btn-outline">
            {t("devices.reset")}
          </button>
          <button
            type="button"
            className="acs-btn-primary"
            disabled={!canSync || !sync || !!error || !devices.length || busy}
            onClick={() => openSync("")}
          >
            {t("users.sync.triggerAll")}
          </button>
        </div>
      </form>
      {notice && (
        <p role="status" className="py-2 text-sm text-success">
          {t(notice)}
        </p>
      )}
      {error && (
        <p role="alert" className="acs-alert-danger">
          {renderMessage(t, error)}
        </p>
      )}
      {!sync && !error && (
        <p role="status" className="py-5 text-secondary">
          {t("users.sync.loading")}
        </p>
      )}
      {sync && (
        <>
          <div className="flex flex-wrap gap-x-6 gap-y-2 pb-3 text-sm text-secondary">
            <span>
              {t("users.sync.currentVersion")}：
              <span className="text-primary">{show(sync.current_version)}</span>
            </span>
            <span>
              {t("users.sync.deviceTotal")}：
              <span className="text-primary">{devices.length}</span>
            </span>
            <span>
              {t("users.sync.synced")}：
              <span className="text-success">{synced}</span>
            </span>
            <span>
              {t("users.sync.pending")}：
              <span className="text-primary">{pending}</span>
            </span>
            {devices.length > synced + pending && (
              <span>
                {t("users.sync.unknown")}：{devices.length - synced - pending}
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="acs-data-table">
              <thead>
                <tr>
                  {[
                    "devices.deviceMac",
                    "users.sync.syncedVersion",
                    "users.sync.lastSync",
                    "users.sync.status",
                    "devices.actions",
                  ].map((h) => (
                    <th key={h} scope="col">
                      {t(h)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered
                  .slice((currentPage - 1) * pageSize, currentPage * pageSize)
                  .map((d, i) => {
                    const state = syncState(d.synced_version);
                    return (
                      <tr key={d.device_mac ?? i}>
                        <td>{show(d.device_mac)}</td>
                        <td>
                          {show(d.synced_version)} /{" "}
                          {show(sync.current_version)}
                        </td>
                        <td>{time(d.last_sync_at, locale)}</td>
                        <td>
                          <span
                            className={`acs-status ${state === "synced" ? "text-success" : "text-secondary"}`}
                          >
                            {t(labels[state])}
                          </span>
                        </td>
                        <td className="whitespace-nowrap">
                          <button
                            type="button"
                            className="acs-btn-outline !bg-transparent"
                            disabled={
                              !canSync ||
                              !d.device_mac?.trim() ||
                              !!error ||
                              busy
                            }
                            onClick={() => openSync(d.device_mac!)}
                          >
                            {t("users.sync.trigger")}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
          {!filtered.length && (
            <p className="py-5 text-center text-sm text-secondary">
              {t("users.sync.empty")}
            </p>
          )}
          <Pagination
            page={currentPage}
            pageSize={pageSize}
            total={filtered.length}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </>
      )}
      {target !== null && sync && (
        <Overlay
          title={t(
            target === ""
              ? "users.sync.triggerAll"
              : "users.sync.triggerDevice",
          )}
          close={() => {
            if (!lock.current) setTarget(null);
          }}
          busy={busy}
        >
          <Detail
            fields={
              target === ""
                ? [
                    ["users.sync.target", t("users.sync.allDevices")],
                    ["users.sync.currentVersion", sync.current_version],
                    ["users.sync.deviceTotal", devices.length],
                    ["users.sync.pending", pending],
                  ]
                : [
                    ["devices.deviceMac", target],
                    ["users.sync.currentVersion", sync.current_version],
                    [
                      "users.sync.syncedVersion",
                      selectedDevice?.synced_version,
                    ],
                    [
                      "users.sync.status",
                      t(labels[syncState(selectedDevice?.synced_version)]),
                    ],
                  ]
            }
          />
          {actionError && (
            <p role="alert" className="acs-alert-danger mt-3">
              {renderMessage(t, actionError)}
            </p>
          )}
          <button
            type="button"
            className="acs-btn-primary mt-4 w-full"
            disabled={
              !canSync ||
              busy ||
              !!error ||
              !devices.length ||
              (target !== "" && !selectedDevice)
            }
            onClick={() => void submitSync()}
          >
            {t(busy ? "users.processing" : "users.sync.confirmTrigger")}
          </button>
        </Overlay>
      )}
    </>
  );
}

// 【暂停登录】原身份范围重置及权限判断，保留供后续恢复。
// export default function UsersPage(props: Props) {
//   // Reset all person-specific state when authentication or permissions change.
//   const scope = JSON.stringify([
//     props.token,
//     props.preview,
//     [...(props.permissions ?? [])].sort(),
//   ]);
//   return <UsersPageContent key={scope} {...props} />;
// }
//
// function UsersPageContent({
//   // token, // 【暂停登录】
//   preview = false,
//   permissions = [],
//   onUnauthorized: handleUnauthorized,
// }: Props) {
//   // App 在预览模式下未传入 session.permissions，仅本地预览管理员使用完整 UI 权限。
//   const previewAdmin = !token && preview && isUserPreviewEnabled();
//   // 临时人脸联调配置，Go 隐私策略接口实现后移除。
//   const previewFacePolicy =
//     import.meta.env.DEV &&
//     previewAdmin &&
//     import.meta.env.VITE_PREVIEW_FACE_POLICY === "true";
//   const has = (p: string) =>
//     previewAdmin ||
//     permissions.includes("ALL_PERMISSIONS") ||
//     permissions.includes(p);
//   const canOperate = Boolean(token) || previewAdmin;
//   const canRead = canOperate && has("USER_READ");
//   const canWrite = canOperate && has("USER_WRITE");
//   const canFace = canOperate && has("CREDENTIAL_WRITE");
//   // 预览请求若返回 401，显示真实错误，不触发正式会话失效处理。
//   const onUnauthorized = token ? handleUnauthorized : undefined;

const pageTabs = [
  ["users", "navigation.users"],
  ["sync", "users.sync.tab"],
] as const;

export default function UsersPage(props: Props = {}) {
  // 认证身份或权限变化时重置人员数据，避免复用上一个会话的状态。
  const scope = JSON.stringify([
    props.token,
    [...(props.permissions ?? [])].sort(),
  ]);
  return <UsersPageContent key={scope} {...props} />;
}

function UsersPageContent({
  token,
  permissions = [],
  onUnauthorized,
  onBreadcrumbChange,
}: Props) {
  const { t } = useTranslation();
  const has = (permission: string) =>
    permissions.includes("ALL_PERMISSIONS") || permissions.includes(permission);
  const canRead = Boolean(token) && has("USER_READ");
  const canWrite = canRead && has("USER_WRITE");
  const canFace = canRead && has("CREDENTIAL_WRITE");
  // 同步接口具体 RBAC 权限待 Go 确认；联调阶段仅开放超级管理员。
  const canSync = Boolean(token) && permissions.includes("ALL_PERMISSIONS");
  // 【暂停生物特征授权】
  // const [serverPolicy, setPolicy] = useState<SecurityPolicy | null>(null);
  // const [serverPolicyError, setPolicyError] = useState<UserMessage>("");
  // const [policyRevision, setPolicyRevision] = useState(0);

  // 【暂停登录】原临时隐私策略不再使用，不能模拟授权。
  // // 临时人脸联调策略，Go 隐私策略接口实现后移除。
  // const policy = previewFacePolicy
  // ? ({
  // privacy_require_consent_checkbox: false,
  // privacy_enable_opt_out: false,
  // } as SecurityPolicy)
  // : serverPolicy;
  //
  // const policyError = previewFacePolicy ? "" : serverPolicyError;
  // 【暂停生物特征授权】
  // const policy = serverPolicy;
  // const policyError = serverPolicyError;
  // const retryPolicy = () => {
  // setPolicy(null);
  // setPolicyError("");
  // setPolicyRevision((v) => v + 1);
  // };
  const [listResult, setListResult] = useState<{
    key: string;
    users: User[];
    total: number;
    error: UserMessage;
  } | null>(null);
  const [error, setError] = useState<UserMessage>("");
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
  const [tab, setTab] = useState<"users" | "sync">("users");
  const [batch, setBatch] = useState<"csv" | "zip" | null>(null);
  // 复用当前页签名称，同步到公共面包屑。
  useLayoutEffect(() => {
    onBreadcrumbChange?.(t(pageTabs.find(([id]) => id === tab)![1]));
  }, [tab, t, onBreadcrumbChange]);
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const [syncError, setSyncError] = useState<UserMessage>("");
  const [syncRevision, setSyncRevision] = useState(0);
  function refreshSync() {
    setSync(null);
    setSyncError("");
    setSyncRevision((v) => v + 1);
  }

  useEffect(() => {
    if (tab !== "sync" || !token || !canSync) return;
    const auth = token;

    const c = new AbortController();
    let timer: number | undefined;

    function load() {
      getSyncStatus(auth, c.signal)
        .then((r) => {
          if (c.signal.aborted) return;
          if (
            !r ||
            !Number.isInteger(r.current_version) ||
            !Array.isArray(r.devices)
          )
            throw new LocalizedError("users.error.invalidSync");

          setSync(r);
          setSyncError("");
        })
        .catch((e) => {
          if (c.signal.aborted) return;
          if (e instanceof ApiError && e.status === 401) {
            c.abort();
            unauthorized(e, onUnauthorized);
            return;
          }
          setSyncError(message(e));
        })
        .finally(() => {
          // 当前请求完成后，5 秒再次获取同步状态。
          if (!c.signal.aborted) timer = window.setTimeout(load, 5000);
        });
    }

    load();

    return () => {
      c.abort();
      window.clearTimeout(timer);
    };
  }, [tab, syncRevision, token, canSync, onUnauthorized]);

  const [form, setForm] = useState<UserDetail | null | undefined>(undefined);
  const [detailLoading, setDetailLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  const listKey = JSON.stringify([filters, page, pageSize, revision]);
  // const currentList =
  //   canRead && listResult?.key === listKey ? listResult : null;
  const currentList =
    canRead && listResult?.key === listKey ? listResult : null;
  const users = currentList?.users ?? [];
  const total = currentList?.total ?? 0;
  // const loading = canRead && currentList === null;
  const loading = canRead && currentList === null;
  const listError = currentList?.error ?? "";
  // useEffect(() => () => request.current?.abort(), [token]);
  useEffect(() => () => request.current?.abort(), [token]);
  // 【暂停生物特征授权】
  // useEffect(() => {
  // // if (!canRead || !(canWrite || canFace) || previewFacePolicy) return;
  // const c = new AbortController();
  // // getSecurityPolicy(token, c.signal)
  // getSecurityPolicy(undefined, c.signal)
  // .then((r) => {
  // if (c.signal.aborted) return;
  // if (!isPolicyReady(r))
  // throw new LocalizedError("users.error.invalidPolicy");
  // setPolicy(r);
  // setPolicyError("");
  // })
  // .catch((e) => {
  // if (c.signal.aborted) return;
  // setPolicy(null);
  // setPolicyError(
  // () => (translate: TFunction) =>
  // translate("users.error.policyUnavailable", {
  // detail: renderMessage(translate, message(e)),
  // }),
  // );
  // // unauthorized(e, onUnauthorized);
  // });
  // return () => c.abort();
  // // }, [token, canRead, canWrite, canFace, onUnauthorized, policyRevision]);
  // // }, [
  // //   token,
  // //   canRead,
  // //   canWrite,
  // //   canFace,
  // //   onUnauthorized,
  // //   policyRevision,
  // //   previewFacePolicy,
  // // ]);
  // }, [policyRevision]);
  useEffect(() => {
    if (!canRead || !token) return;
    const c = new AbortController();
    // listUsers(token, { ...filters, page, page_size: pageSize }, c.signal)
    listUsers(token, { ...filters, page, page_size: pageSize }, c.signal)
      .then((r) => {
        if (c.signal.aborted) return;
        if (
          !Array.isArray(r?.items) ||
          typeof r.total !== "number" ||
          r.total < 0
        )
          throw new LocalizedError("users.error.invalidList");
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
          unauthorized(e, onUnauthorized);
        }
      });
    return () => c.abort();
    // }, [token, canRead, filters, page, pageSize, listKey, onUnauthorized]);
  }, [token, canRead, filters, page, pageSize, listKey, onUnauthorized]);
  async function openUser(id: string, edit = false) {
    // if (!canRead || !id || (edit && !canWrite)) return;
    if (!canRead || !token || !id || (edit && !canWrite)) return;
    request.current?.abort();
    const c = new AbortController();
    request.current = c;
    setDetailLoading(true);
    setError("");
    try {
      // const r = await getUser(token, id, c.signal);
      const r = await getUser(token, id, c.signal);
      if (c.signal.aborted) return;
      if (!r || r.user_id !== id)
        throw new LocalizedError("users.error.detailMismatch");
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
    <section aria-label={t("navigation.users")} className="acs-panel acs-page">
      <div className="acs-panel-header acs-panel-header-tabs">
        {pageTabs
          .filter(([id]) => id !== "sync" || canSync)
          .map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              disabled={detailLoading}
              className={`acs-tab ${tab === id ? "acs-tab-active" : ""}`}
              onClick={() => {
                if (tab === id) return;
                if (id === "sync") {
                  setSync(null);
                  setSyncError("");
                }
                setTab(id);
              }}
            >
              {t(label)}
            </button>
          ))}
        {/* <button
          type="button"
          className="acs-refresh-btn ml-auto self-center"
          title={t("devices.refresh")}
          aria-label={t("devices.refresh")}
          aria-busy={tab === "users" ? loading : !sync && !syncError}
          disabled={tab === "users" ? loading : !sync && !syncError}
          onClick={() => {
            if (tab === "sync") {
              refreshSync();
            } else {
              setError("");
              setRevision((v) => v + 1);
            }
          }}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={
              (tab === "users" ? loading : !sync && !syncError)
                ? "animate-spin"
                : ""
            }
            aria-hidden="true"
          >
            <path d="M20 7v5h-5M4 17v-5h5M6 7a8 8 0 0 1 13 1l1 4M18 17a8 8 0 0 1-13-1l-1-4" />
          </svg>
        </button> */}
      </div>
      {tab === "sync" && canSync && (
        <RosterSync
          token={token}
          canSync={canSync}
          onUnauthorized={onUnauthorized}
          sync={sync}
          error={syncError}
          refresh={refreshSync}
        />
      )}
      <div hidden={tab !== "users"}>
        <form
          className="acs-filter-bar acs-users-filter-bar"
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
            aria-label={t("users.keyword")}
            placeholder={t("users.searchPlaceholder")}
          />
          <input
            className="acs-control"
            name="dept_id"
            type="number"
            min={1}
            step={1}
            aria-label={t("users.deptId")}
            placeholder={t("users.deptId")}
          />
          <select
            className="acs-control"
            name="user_type"
            aria-label={t("users.userType")}
          >
            <option value="">{t("users.allTypes")}</option>
            {Object.entries(types).map(([k, v]) => (
              <option key={k} value={k}>
                {t(v)}
              </option>
            ))}
          </select>
          <select
            className="acs-control"
            name="status"
            aria-label={t("users.userStatus")}
          >
            <option value="">{t("devices.allStatuses")}</option>
            {Object.entries(statuses).map(([k, v]) => (
              <option key={k} value={k}>
                {t(v)}
              </option>
            ))}
          </select>
          <div className="acs-filter-actions xl:justify-self-end whitespace-nowrap">
            {/* <button className="acs-btn-primary" disabled={!canRead}> */}
            <button className="acs-btn-primary" disabled={!canRead}>
              {t("devices.query")}
            </button>
            <button type="reset" className="acs-btn-outline">
              {t("devices.reset")}
            </button>
            {canWrite && (
              <button
                type="button"
                className="acs-btn-primary"
                onClick={() => setForm(null)}
              >
                {t("users.addUser")}
              </button>
            )}
            {canWrite && (
              <button
                type="button"
                className="acs-btn-primary"
                onClick={() => setBatch("csv")}
              >
                {t("users.batch.userTitle")}
              </button>
            )}
            {canFace && (
              <button
                type="button"
                className="acs-btn-primary"
                onClick={() => setBatch("zip")}
              >
                {t("users.batch.faceTitle")}
              </button>
            )}
          </div>
        </form>
        {notice && (
          <p role="status" className="py-2 text-sm text-success">
            {t(notice)}
          </p>
        )}
        {listError && (
          <p role="alert" className="acs-alert-danger">
            {renderMessage(t, listError)}
          </p>
        )}
        {error && (
          <p role="alert" className="acs-alert-danger">
            {renderMessage(t, error)}
          </p>
        )}
        {/* 【暂停登录】原未登录提示。
      {!canRead ? (
        <p className="py-5 text-secondary">
          请正式登录并取得人员读取权限后操作。
        </p>
      ) : loading ? (
      */}
        {!canRead ? (
          <p className="py-5 text-secondary">{t("api.forbidden")}</p>
        ) : loading ? (
          <p role="status" className="py-5 text-secondary">
            {t("users.loadingUsers")}
          </p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="acs-data-table">
                <thead>
                  <tr>
                    {[
                      "users.empNo",
                      "users.name",
                      "users.department",
                      "users.userType",
                      "users.userStatus",
                      "devices.actions",
                    ].map((h) => (
                      <th key={h} scope="col">
                        {t(h)}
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
                      <td>{show(u.user_type && t(types[u.user_type]))}</td>
                      <td>
                        <span
                          className={`acs-status ${u.status === "ACTIVE" ? "text-success" : "text-secondary"}`}
                        >
                          {show(u.status && t(statuses[u.status]))}
                        </span>
                      </td>
                      <td className="whitespace-nowrap">
                        <button
                          className="acs-btn-outline !bg-transparent"
                          // disabled={!canRead || !u.user_id || detailLoading}
                          disabled={!canRead || !u.user_id || detailLoading}
                          onClick={() => void openUser(u.user_id!)}
                        >
                          {t("devices.detail")}
                        </button>
                        {canWrite && (
                          <button
                            className="acs-btn-outline !bg-transparent ml-2"
                            // disabled={!canRead || !u.user_id || detailLoading}
                            disabled={!canRead || !u.user_id || detailLoading}
                            onClick={() => void openUser(u.user_id!, true)}
                          >
                            {t("devices.edit")}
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
                {t("users.empty")}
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
            {t("users.loadingDetail")}
          </p>
        )}
      </div>
      {/* {form !== undefined && canWrite && ( */}
      {form !== undefined && canWrite && (
        <UserForm
          token={token}
          user={form}
          canFace={canFace}
          // 【暂停生物特征授权】
          // policy={policy}
          // policyError={policyError}
          // retryPolicy={retryPolicy}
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
      {batch && (batch === "csv" ? canWrite : canFace) && (
        <BatchImportDrawer
          key={batch}
          token={token}
          mode={batch}
          close={() => setBatch(null)}
          completed={() => setRevision((v) => v + 1)}
          onUnauthorized={onUnauthorized}
        />
      )}
      {/* {detail && canRead && ( */}
      {detail && canRead && (
        <UserDetails
          key={detail.user_id}
          token={token}
          user={detail}
          canSensitive={canSync && canWrite}
          canWrite={canWrite}
          canFace={canFace}
          // 【暂停生物特征授权】
          // policy={policy}
          // policyError={policyError}
          // retryPolicy={retryPolicy}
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
