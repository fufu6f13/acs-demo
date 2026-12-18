import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import Pagination from "../layouts/Pagination";
import { ApiError, getErrorText, LocalizedError } from "../api/client";
import {
  listAdminRoles,
  listAdminUsers,
  getAdminUser,
  createAdminUser,
  updateAdminUser,
  disableAdminUser,
  resetAdminPassword,
  type DataScope,
  type CreateAdminUserRequest,
  type UpdateAdminUserRequest,
  type AdminRole,
  type AdminUser,
  type AdminUserDetail,
  type AdminUserQuery,
} from "../api/adminApi";
import { stepUpAuth, getCurrentAdmin } from "../api/authApi";

type Props = {
  token?: string;
  resetPasswordAction?: string;
  permissions?: string[];
  onUnauthorized?: () => void;
  onBreadcrumbChange?: (label: string) => void;
};

const pageTabs = [
  ["admins", "security.tabs.admins"],
  ["roles", "security.tabs.roles"],
] as const;

type Tab = (typeof pageTabs)[number][0];
const show = (value: unknown) =>
  value == null || value === "" ? "—" : String(value);
const time = (value: string | null | undefined, locale: string) =>
  value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString(locale)
    : "—";

function Overlay({
  title,
  close,
  children,
  busy = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  busy?: boolean;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const el = ref.current;
    el?.showModal();
    titleRef.current?.focus();
    return () => el?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none bg-transparent p-0 text-primary backdrop:bg-overlay"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="flex h-full justify-end">
        <section className="acs-drawer">
          <header className="acs-drawer-header">
            <h2 ref={titleRef} tabIndex={-1} className="acs-title">
              {title}
            </h2>
            <button
              type="button"
              className="acs-icon-btn acs-close-btn"
              aria-label={t("devices.close")}
              disabled={busy}
              onClick={close}
            >
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                aria-hidden="true"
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

function Detail({ fields }: { fields: [string, ReactNode][] }) {
  const { t } = useTranslation();
  return (
    <dl className="acs-detail-grid">
      {fields.map(([label, value]) => (
        <div key={label}>
          <dt>{t(label)}</dt>
          <dd>{value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

type DetailState = {
  id: number;
  edit?: boolean;
  data?: AdminUserDetail;
  error?: Error;
};

export default function SecurityPage(props: Props = {}) {
  const scope = JSON.stringify([
    props.token,
    [...(props.permissions ?? [])].sort(),
  ]);
  return <SecurityPageContent key={scope} {...props} />;
}

function SecurityPageContent({
  token,
  permissions = [],
  onUnauthorized,
  onBreadcrumbChange,
  resetPasswordAction,
}: Props) {
  const { t, i18n } = useTranslation();
  const canRead = Boolean(token) && permissions.includes("ALL_PERMISSIONS");
  const [tab, setTab] = useState<Tab>("admins");
  const [keyword, setKeyword] = useState("");
  const [roleCode, setRoleCode] = useState("");
  const [active, setActive] = useState("");
  const [query, setQuery] = useState<AdminUserQuery>({});
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [revision, setRevision] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const [temporaryPassword, setTemporaryPassword] = useState<string | null>(
    null,
  );
  const [notice, setNotice] = useState("");
  const [detail, setDetail] = useState<DetailState | null>(null);
  const [roleDetail, setRoleDetail] = useState<AdminRole | null>(null);
  const detailController = useRef<AbortController | null>(null);
  const locale = i18n.resolvedLanguage || i18n.language;

  useLayoutEffect(() => {
    const item = pageTabs.find(([id]) => id === tab);
    if (item) onBreadcrumbChange?.(t(item[1]));
  }, [tab, t, onBreadcrumbChange]);

  useEffect(() => {
    if (!token || !canRead) return;
    const controller = new AbortController();
    let stopped = false;

    async function load() {
      try {
        const [roleResult, userResult] = await Promise.all([
          listAdminRoles(token!, controller.signal),
          listAdminUsers(token!, query, controller.signal),
        ]);
        if (stopped) return;
        if (!Array.isArray(roleResult) || !Array.isArray(userResult)) {
          throw new LocalizedError("security.error.invalidResponse");
        }
        setRoles(roleResult);
        setUsers(userResult);
        setError(null);
      } catch (e) {
        if (stopped) return;
        setError(
          e instanceof Error ? e : new LocalizedError("security.error.failed"),
        );
        if (e instanceof ApiError && e.status === 401) onUnauthorized?.();
      } finally {
        if (!stopped) setLoading(false);
      }
    }
    void load();
    return () => {
      stopped = true;
      controller.abort();
    };
  }, [token, canRead, query, revision, onUnauthorized]);

  useEffect(() => {
    return () => detailController.current?.abort();
  }, []);

  function queryUsers(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPage(1);
    setLoading(true);
    setError(null);
    setQuery({
      ...(keyword.trim() ? { keyword: keyword.trim() } : {}),
      ...(roleCode ? { role_code: roleCode } : {}),
      ...(active !== "" ? { is_active: active === "true" } : {}),
    });
  }

  function resetQuery() {
    setKeyword("");
    setRoleCode("");
    setActive("");
    setPage(1);
    setLoading(true);
    setError(null);
    setQuery({});
  }

  function refresh() {
    setLoading(true);
    setError(null);
    setRevision((v) => v + 1);
  }

  function closeDetail() {
    detailController.current?.abort();
    setDetail(null);
  }

  async function openDetail(adminId: number, edit = false) {
    if (!token || !canRead) return;
    detailController.current?.abort();
    const controller = new AbortController();
    detailController.current = controller;
    setDetail({ id: adminId, edit });
    try {
      if (edit) {
        const profile = await getCurrentAdmin(token);
        if (controller.signal.aborted) return;
        if (profile?.admin_id == null || profile.admin_id === adminId) {
          //   throw new LocalizedError("security.error.selfEdit");
        }
      }
      const result = await getAdminUser(token, adminId, controller.signal);
      if (controller.signal.aborted) return;
      if (!result || result.admin_id !== adminId)
        throw new LocalizedError("security.error.invalidResponse");
      setDetail({ id: adminId, edit, data: result });
    } catch (e) {
      if (controller.signal.aborted) return;
      setDetail({
        id: adminId,
        edit,
        error:
          e instanceof Error ? e : new LocalizedError("security.error.failed"),
      });
      if (e instanceof ApiError && e.status === 401) onUnauthorized?.();
    }
  }

  function completed(message: string, password?: string) {
    setCreateOpen(false);
    closeDetail();
    setNotice(message);
    setTemporaryPassword(password ?? null);
    refresh();
  }

  function roleName(code?: string) {
    return (
      roles.find((role) => role.role_code === code)?.role_name ?? code ?? "—"
    );
  }

  function status(value?: boolean) {
    if (value == null) return "—";
    return (
      <span className={value ? "text-success" : "text-secondary"}>
        ● {t(value ? "security.active" : "security.inactive")}
      </span>
    );
  }

  function yesNo(value?: boolean) {
    if (value == null) return "—";
    return t(value ? "security.yes" : "security.no");
  }

  function mfaStatus(value?: boolean) {
    if (value == null) return "—";
    return (
      <span className={value ? "text-success" : "text-secondary"}>
        ● {t(value ? "security.enabled" : "security.notEnabled")}
      </span>
    );
  }

  const total = users.length;
  const visiblePage = Math.min(page, Math.max(1, Math.ceil(total / pageSize)));
  const start = (visiblePage - 1) * pageSize;
  const visibleUsers = users.slice(start, start + pageSize);

  return (
    <section
      aria-label={t("navigation.security")}
      className="acs-panel acs-page"
    >
      <div className="acs-panel-header acs-panel-header-tabs">
        {pageTabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            className={`acs-tab ${tab === id ? "acs-tab-active" : ""}`}
            onClick={() => setTab(id)}
          >
            {t(label)}
          </button>
        ))}
        {/* <button
          type="button"
          className="acs-refresh-btn ml-auto"
          title={t("security.refresh")}
          aria-label={t("security.refresh")}
          disabled={!canRead || loading}
          onClick={refresh}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-5 w-5"
            aria-hidden="true"
          >
            <path d="M20 7v5h-5M4 17v-5h5" />
            <path d="M6 8a7 7 0 0 1 12-2l2 6M4 12l2 6a7 7 0 0 0 12-2" />
          </svg>
        </button> */}
      </div>

      {!canRead ? (
        <p className="py-5 text-center text-sm text-secondary">
          {t("security.error.forbidden")}
        </p>
      ) : (
        <>
          {tab === "admins" && (
            <form className="acs-filter-bar" onSubmit={queryUsers}>
              <input
                className="acs-control"
                placeholder={t("security.keywordPlaceholder")}
                aria-label={t("security.keywordPlaceholder")}
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
              <select
                className="acs-control"
                aria-label={t("security.role")}
                value={roleCode}
                onChange={(e) => setRoleCode(e.target.value)}
              >
                <option value="">{t("security.allRoles")}</option>
                {roles.map((role) => (
                  <option key={role.role_code} value={role.role_code}>
                    {role.role_name ?? role.role_code}
                  </option>
                ))}
              </select>
              <select
                className="acs-control"
                aria-label={t("security.status")}
                value={active}
                onChange={(e) => setActive(e.target.value)}
              >
                <option value="">{t("security.allStatus")}</option>
                <option value="true">{t("security.active")}</option>
                <option value="false">{t("security.inactive")}</option>
              </select>
              <div className="acs-filter-actions sm:col-span-2 xl:col-span-2 xl:justify-self-end whitespace-nowrap">
                <button
                  type="submit"
                  className="acs-btn-primary"
                  disabled={loading}
                >
                  {t("security.query")}
                </button>
                <button
                  type="button"
                  className="acs-btn-outline"
                  onClick={resetQuery}
                >
                  {t("security.reset")}
                </button>
                <button
                  type="button"
                  className="acs-btn-primary"
                  disabled={loading}
                  onClick={() => {
                    setNotice("");
                    setCreateOpen(true);
                  }}
                >
                  {t("security.createAdmin")}
                </button>
              </div>
            </form>
          )}
          {notice && (
            <p role="status" className="text-sm text-secondary">
              {t(notice)}
            </p>
          )}
          {error && (
            <p role="alert" className="acs-alert-danger">
              {getErrorText(t, error)}
            </p>
          )}
          {loading ? (
            <p
              role="status"
              className="py-5 text-center text-sm text-secondary"
            >
              {t("security.loading")}
            </p>
          ) : error ? null : tab === "admins" ? (
            <>
              <div className="overflow-x-auto">
                <table className="acs-data-table">
                  <thead>
                    <tr>
                      {[
                        "username",
                        "fullName",
                        "role",
                        "status",
                        "mfa",
                        "expiresAt",
                        "lastLoginAt",
                        "actions",
                      ].map((key) => (
                        <th key={key} scope="col">
                          {t(`security.${key}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleUsers.map((admin, i) => (
                      <tr key={admin.admin_id ?? i}>
                        <td>{show(admin.username)}</td>
                        <td>{show(admin.full_name)}</td>
                        <td>{roleName(admin.role_code)}</td>
                        <td>{status(admin.is_active)}</td>
                        <td>{mfaStatus(admin.mfa_enabled)}</td>
                        <td className="whitespace-nowrap">
                          {admin.expires_at === null
                            ? t("security.permanent")
                            : time(admin.expires_at, locale)}
                        </td>
                        <td className="whitespace-nowrap">
                          {time(admin.last_login_at, locale)}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="acs-btn-outline !bg-transparent"
                            disabled={admin.admin_id == null}
                            onClick={() => {
                              if (admin.admin_id != null)
                                void openDetail(admin.admin_id);
                            }}
                          >
                            {t("security.detail")}
                          </button>
                          <button
                            type="button"
                            className="acs-btn-outline !bg-transparent ml-2"
                            disabled={admin.admin_id == null}
                            onClick={() => {
                              if (admin.admin_id != null) {
                                setNotice("");
                                void openDetail(admin.admin_id, true);
                              }
                            }}
                          >
                            {t("devices.edit")}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!total && (
                <p className="py-5 text-center text-sm text-secondary">
                  {t("security.noAdmins")}
                </p>
              )}
              <Pagination
                page={visiblePage}
                pageSize={pageSize}
                total={total}
                onPageChange={setPage}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setPage(1);
                }}
              />
            </>
          ) : (
            <div className="overflow-x-auto">
              <table className="acs-data-table">
                <thead>
                  <tr>
                    {[
                      "roleName",
                      "roleCode",
                      "description",
                      "builtin",
                      "actions",
                    ].map((key) => (
                      <th key={key} scope="col">
                        {t(`security.${key}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {roles.map((role, i) => (
                    <tr key={role.role_code ?? i}>
                      <td>{show(role.role_name)}</td>
                      <td>{show(role.role_code)}</td>
                      <td>{show(role.description)}</td>
                      <td>{yesNo(role.is_system_builtin)}</td>
                      <td>
                        <button
                          type="button"
                          className="acs-btn-outline !bg-transparent"
                          onClick={() => setRoleDetail(role)}
                        >
                          {t("security.detail")}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!roles.length && (
                <p className="py-5 text-center text-sm text-secondary">
                  {t("security.noRoles")}
                </p>
              )}
            </div>
          )}
        </>
      )}

      {createOpen && token && canRead && (
        <AdminForm
          token={token}
          roles={roles}
          close={() => setCreateOpen(false)}
          completed={completed}
          onUnauthorized={onUnauthorized}
        />
      )}
      {detail?.edit && detail.data && token && canRead && (
        <AdminForm
          key={detail.id}
          token={token}
          roles={roles}
          admin={detail.data}
          adminId={detail.id}
          close={closeDetail}
          completed={completed}
          resetPasswordAction={resetPasswordAction}
          onUnauthorized={onUnauthorized}
        />
      )}
      {temporaryPassword !== null && (
        <TemporaryPassword
          password={temporaryPassword}
          close={() => setTemporaryPassword(null)}
        />
      )}
      {detail && (!detail.edit || !detail.data) && (
        <Overlay
          title={t(detail.edit ? "security.editAdmin" : "security.adminDetail")}
          close={closeDetail}
        >
          {detail.error ? (
            <p role="alert" className="acs-alert-danger">
              {getErrorText(t, detail.error)}
            </p>
          ) : detail.data ? (
            <Detail
              fields={[
                ["security.adminId", show(detail.data.admin_id)],
                ["security.username", show(detail.data.username)],
                ["security.fullName", show(detail.data.full_name)],
                ["security.email", show(detail.data.email)],
                ["security.role", roleName(detail.data.role_code)],
                [
                  "security.status",
                  detail.data.is_active == null
                    ? "—"
                    : t(
                        detail.data.is_active
                          ? "security.active"
                          : "security.inactive",
                      ),
                ],
                [
                  "security.mfa",
                  detail.data.mfa_enabled == null
                    ? "—"
                    : t(
                        detail.data.mfa_enabled
                          ? "security.enabled"
                          : "security.notEnabled",
                      ),
                ],
                ["security.linkedUserId", show(detail.data.linked_user_id)],
                [
                  "security.expiresAt",
                  detail.data.expires_at === null
                    ? t("security.permanent")
                    : time(detail.data.expires_at, locale),
                ],
                [
                  "security.lastLoginAt",
                  time(detail.data.last_login_at, locale),
                ],
                ["security.sessionVersion", show(detail.data.session_version)],
                [
                  "security.passwordChangedAt",
                  time(detail.data.password_changed_at, locale),
                ],
                [
                  "security.mustChangePassword",
                  yesNo(detail.data.must_change_password),
                ],
                [
                  "security.lockedUntil",
                  time(detail.data.locked_until, locale),
                ],
                [
                  "security.dataScopes",
                  detail.data.data_scopes
                    ?.map((scope) =>
                      [scope.scope_type, scope.scope_value]
                        .filter(Boolean)
                        .join(": "),
                    )
                    .join(", ") || "—",
                ],
              ]}
            />
          ) : (
            <p role="status" className="text-secondary">
              {t("security.loading")}
            </p>
          )}
        </Overlay>
      )}

      {roleDetail && (
        <Overlay
          title={t("security.roleDetail")}
          close={() => setRoleDetail(null)}
        >
          <Detail
            fields={[
              ["security.roleName", show(roleDetail.role_name)],
              ["security.roleCode", show(roleDetail.role_code)],
              ["security.description", show(roleDetail.description)],
              ["security.builtin", yesNo(roleDetail.is_system_builtin)],
            ]}
          />
          <div className="mt-4 space-y-2">
            <p className="text-sm text-secondary">
              {t("security.permissions")}
            </p>
            <div className="grid grid-cols-1 gap-2 text-sm">
              {roleDetail.permissions?.map((permission) => (
                <div key={permission} className="break-all">
                  {permission}
                </div>
              ))}
              {!roleDetail.permissions?.length && <span>—</span>}
            </div>
          </div>
        </Overlay>
      )}
    </section>
  );
}

function localDateTime(value?: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

type AdminFormProps = {
  token: string;
  roles: AdminRole[];
  admin?: AdminUserDetail;
  adminId?: number;
  close: () => void;
  completed: (message: string, password?: string) => void;
  onUnauthorized?: () => void;
  resetPasswordAction?: string;
};

function AdminForm({
  token,
  roles,
  admin,
  adminId,
  close,
  completed,
  onUnauthorized,
  resetPasswordAction,
}: AdminFormProps) {
  const { t } = useTranslation();
  const editing = admin !== undefined;
  const [username, setUsername] = useState(admin?.username ?? "");
  const [fullName, setFullName] = useState(admin?.full_name ?? "");
  const [email, setEmail] = useState(admin?.email ?? "");
  const [roleCode, setRoleCode] = useState(admin?.role_code ?? "");
  const [linkedUserId, setLinkedUserId] = useState(admin?.linked_user_id ?? "");
  const originalExpiry = localDateTime(admin?.expires_at);
  const [expiresAt, setExpiresAt] = useState(originalExpiry);
  const [scopes, setScopes] = useState<DataScope[]>(
    admin?.data_scopes ?? (admin ? [] : [{}]),
  );
  const [scopesChanged, setScopesChanged] = useState(false);
  const [enforceMfa, setEnforceMfa] = useState(false);
  const [active, setActive] = useState(admin?.is_active);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [conflict, setConflict] = useState(false);
  const [action, setAction] = useState<"form" | "disable" | "reset">("form");
  const [credentialType, setCredentialType] = useState<"PASSWORD" | "TOTP">(
    "PASSWORD",
  );
  const [credential, setCredential] = useState("");
  const [showCredential, setShowCredential] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  function changeScopes(next: DataScope[]) {
    setScopes(next);
    setScopesChanged(true);
  }

  async function run(
    task: () => Promise<{ message: string; password?: string }>,
    stepUp = false,
  ) {
    if (lock.current || conflict) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await task();
      if (mounted.current) completed(result.message, result.password);
    } catch (e) {
      if (!mounted.current) return;
      setError(
        e instanceof Error ? e : new LocalizedError("security.error.failed"),
      );
      // 二次认证的 401 也可能表示密码/TOTP 错误，不能直接当成登录失效。
      if (e instanceof ApiError && e.status === 401 && !stepUp)
        onUnauthorized?.();
      if (
        e instanceof ApiError &&
        e.status === 409 &&
        editing &&
        action === "form"
      ) {
        setConflict(true);
      }
    } finally {
      lock.current = false;
      if (mounted.current) {
        setBusy(false);
        setCredential("");
        setShowCredential(false);
      }
    }
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (lock.current || conflict) return;
    setError(null);
    const fail = (key: string) =>
      setError(new LocalizedError(`security.error.${key}`));
    if (
      !username.trim() ||
      !fullName.trim() ||
      !email.trim() ||
      !roles.some((r) => r.role_code === roleCode)
    ) {
      fail("required");
      return;
    }
    if (
      (!editing || expiresAt !== originalExpiry) &&
      !linkedUserId.trim() &&
      !expiresAt
    ) {
      fail("expiryRequired");
      return;
    }
    if (expiresAt && !Number.isFinite(Date.parse(expiresAt))) {
      fail("invalidExpiry");
      return;
    }
    const sendScopes = !editing || scopesChanged;
    if (
      sendScopes &&
      (!scopes.length ||
        scopes.some(
          (s) =>
            !s.scope_type || (s.scope_type !== "ALL" && !s.scope_value?.trim()),
        ) ||
        (scopes.some((s) => s.scope_type === "ALL") && scopes.length !== 1))
    ) {
      fail("invalidScopes");
      return;
    }
    const dataScopes = scopes.map((s) => ({
      scope_type: s.scope_type,
      scope_value: s.scope_type === "ALL" ? null : s.scope_value?.trim(),
    }));
    const expiry = expiresAt ? new Date(expiresAt).toISOString() : null;
    if (editing) {
      if (adminId == null || admin.session_version == null) {
        fail("missingVersion");
        return;
      }
      const body: UpdateAdminUserRequest = {
        session_version: admin.session_version,
        ...(fullName.trim() !== admin.full_name
          ? { full_name: fullName.trim() }
          : {}),
        ...(email.trim() !== admin.email ? { email: email.trim() } : {}),
        ...(roleCode !== admin.role_code ? { role_code: roleCode } : {}),
        ...(active !== admin.is_active && active !== undefined
          ? { is_active: active }
          : {}),
        ...(expiresAt !== originalExpiry ? { expires_at: expiry } : {}),
        ...(sendScopes ? { data_scopes: dataScopes } : {}),
      };
      if (Object.keys(body).length === 1) {
        close();
        return;
      }
      await run(async () => {
        await updateAdminUser(token, adminId, body);
        return { message: "security.updated" };
      });
    } else {
      const body: CreateAdminUserRequest = {
        username: username.trim(),
        full_name: fullName.trim(),
        email: email.trim(),
        role_code: roleCode,
        linked_user_id: linkedUserId.trim() || null,
        expires_at: expiry,
        data_scopes: dataScopes,
        enforce_mfa: enforceMfa,
      };
      await run(async () => {
        const result = await createAdminUser(token, body);
        return {
          message: result?.temporary_password
            ? "security.created"
            : "security.passwordMissing",
          password: result?.temporary_password,
        };
      });
    }
  }

  function disable() {
    if (adminId == null || admin?.is_active !== true) return;
    void run(async () => {
      await disableAdminUser(token, adminId);
      return { message: "security.disabled" };
    });
  }

  function reset(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (
      busy ||
      conflict ||
      adminId == null ||
      !resetPasswordAction ||
      !credential
    ) {
      return;
    }

    void run(async () => {
      // 1. 调用 Step-up，验证当前登录管理员身份
      const result = await stepUpAuth(token, {
        target_action: resetPasswordAction,
        reauth_credential: {
          type: credentialType,
          value: credential,
        },
      });

      // 2. 检查是否成功获取 Step-up Token
      if (!result?.step_up_token) {
        throw new LocalizedError("security.error.stepUpMissing");
      }

      // 3. 检查授权动作是否一致
      if (result.authorized_action !== resetPasswordAction) {
        throw new LocalizedError("security.error.stepUpActionMismatch");
      }

      // 4. 检查组件是否仍然挂载
      if (!mounted.current) {
        throw new LocalizedError("security.error.failed");
      }

      // 5. 重置指定管理员的密码
      const resetResult = await resetAdminPassword(
        token,
        adminId,
        result.step_up_token,
      ).catch((e: unknown) => {
        if (mounted.current && e instanceof ApiError && e.status === 401) {
          onUnauthorized?.();
        }

        throw e;
      });

      // 6. 返回重置结果及临时密码
      return {
        message: resetResult?.temporary_password
          ? "security.passwordReset"
          : "security.passwordMissing",
        password: resetResult?.temporary_password,
      };
    }, true);
  }

  function returnToForm() {
    setAction("form");
    setCredential("");
    setShowCredential(false);
    setError(null);
  }
  const alert = error && (
    <p role="alert" className="acs-alert-danger">
      {getErrorText(t, error)}
    </p>
  );
  const cancel = (fn: () => void) => (
    <button
      type="button"
      className="acs-btn-outline"
      disabled={busy}
      onClick={fn}
    >
      {t("devices.cancel")}
    </button>
  );
  const required = <span className="text-danger">*</span>;

  return (
    <Overlay
      title={t(
        action === "disable"
          ? "security.disableAdmin"
          : action === "reset"
            ? "security.resetPassword"
            : editing
              ? "security.editAdmin"
              : "security.createAdmin",
      )}
      close={close}
      busy={busy}
    >
      {action === "disable" ? (
        <div className="acs-form">
          <p>{t("security.confirmDisable", { username })}</p>
          <p className="text-sm text-secondary">
            {t("security.independentAction")}
          </p>
          {alert}
          <div className="flex justify-end gap-2">
            {cancel(returnToForm)}
            <button
              type="button"
              className="acs-btn-outline text-danger"
              disabled={busy || conflict}
              onClick={disable}
            >
              {t("security.disableAdmin")}
            </button>
          </div>
        </div>
      ) : action === "reset" ? (
        <form className="acs-form" onSubmit={reset}>
          <p>{t("security.confirmReset", { username })}</p>
          <p className="text-sm text-secondary">
            {t("security.independentAction")}
          </p>
          <fieldset disabled={busy} className="acs-form">
            <label className="acs-label">
              {t(
                credentialType === "PASSWORD"
                  ? "security.currentAdminPassword"
                  : "login.otp",
              )}{" "}
              {required}
              <div className="acs-password-field">
                <input
                  className="acs-control"
                  type={showCredential ? "text" : "password"}
                  autoComplete={
                    credentialType === "PASSWORD"
                      ? "current-password"
                      : "one-time-code"
                  }
                  placeholder={t(
                    credentialType === "PASSWORD"
                      ? "security.currentAdminPasswordPlaceholder"
                      : "security.otpPlaceholder",
                  )}
                  value={credential}
                  onChange={(e) => setCredential(e.target.value)}
                  required
                />
                <button
                  type="button"
                  aria-label={
                    showCredential
                      ? t("login.hidePassword")
                      : t("login.showPassword")
                  }
                  aria-pressed={showCredential}
                  className="acs-password-toggle"
                  disabled={busy}
                  onClick={() => setShowCredential(!showCredential)}
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    width="20"
                    height="20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
                    <circle cx="12" cy="12" r="3" />
                    {showCredential && <path d="m3 3 18 18" />}
                  </svg>
                </button>
              </div>
            </label>
          </fieldset>
          {alert}
          <div className="flex justify-end gap-2">
            {cancel(returnToForm)}
            <button
              type="submit"
              className="acs-btn-primary"
              disabled={busy || !resetPasswordAction}
            >
              {t("security.resetPassword")}
            </button>
          </div>
        </form>
      ) : (
        <form className="acs-form" onSubmit={save}>
          <fieldset className="acs-form" disabled={busy || conflict}>
            <label className="acs-label">
              {t("security.username")} {required}
              <input
                className="acs-control"
                required
                readOnly={editing}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="off"
              />
            </label>
            <label className="acs-label">
              {t("security.fullName")} {required}
              <input
                className="acs-control"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </label>
            <label className="acs-label">
              {t("security.email")} {required}
              <input
                className="acs-control"
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label className="acs-label">
              {t("security.role")} {required}
              <select
                className="acs-control"
                required
                value={roleCode}
                onChange={(e) => setRoleCode(e.target.value)}
              >
                <option value="" hidden>
                  {t("security.chooseRole")}
                </option>
                {roles.map((r) => (
                  <option key={r.role_code} value={r.role_code}>
                    {r.role_name ?? r.role_code}
                  </option>
                ))}
              </select>
            </label>
            <label className="acs-label">
              {t("security.linkedUserId")}
              <input
                className="acs-control"
                readOnly={editing}
                value={linkedUserId}
                onChange={(e) => setLinkedUserId(e.target.value)}
              />
            </label>
            <label className="acs-label">
              {t("security.expiresAt")}{" "}
              {!linkedUserId.trim() && (!editing || originalExpiry) && required}
              <input
                className="acs-control"
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
              <span className="text-xs text-secondary">
                {t("security.expiryHint")}
              </span>
            </label>
            <div className="space-y-2">
              <p className="text-sm">
                {t("security.dataScopes")} {required}
              </p>
              {scopes.map((scope, i) => (
                <div key={i} className="flex items-center gap-2">
                  <select
                    className="acs-control"
                    aria-label={t("security.scopeType")}
                    value={scope.scope_type ?? ""}
                    onChange={(e) => {
                      const value = e.target.value as NonNullable<
                        DataScope["scope_type"]
                      >;
                      changeScopes(
                        scopes.map((s, j) =>
                          j === i
                            ? {
                                scope_type: value,
                                scope_value: value === "ALL" ? null : "",
                              }
                            : s,
                        ),
                      );
                    }}
                  >
                    <option value="" hidden>
                      {t("security.chooseScope")}
                    </option>
                    <option value="ALL">{t("security.scopeAll")}</option>
                    <option value="SITE">{t("security.scopeSite")}</option>
                    <option value="DEPARTMENT">
                      {t("security.scopeDepartment")}
                    </option>
                  </select>
                  {scope.scope_type !== "ALL" && (
                    <input
                      className="acs-control"
                      aria-label={t("security.scopeValue")}
                      placeholder={t("security.scopeValue")}
                      value={scope.scope_value ?? ""}
                      onChange={(e) =>
                        changeScopes(
                          scopes.map((s, j) =>
                            j === i ? { ...s, scope_value: e.target.value } : s,
                          ),
                        )
                      }
                    />
                  )}
                  <button
                    type="button"
                    className="acs-icon-btn shrink-0"
                    aria-label={t("security.removeScope")}
                    onClick={() =>
                      changeScopes(scopes.filter((_, j) => j !== i))
                    }
                  >
                    ×
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="acs-btn-outline"
                onClick={() => changeScopes([...scopes, {}])}
              >
                {t("security.addScope")}
              </button>
            </div>
            {editing ? (
              <>
                <label className="acs-label">
                  {t("security.status")}
                  <select
                    className="acs-control"
                    value={active == null ? "" : String(active)}
                    onChange={(e) => setActive(e.target.value === "true")}
                    disabled={admin.is_active !== false}
                  >
                    <option value="" hidden disabled>
                      —
                    </option>
                    <option value="true">{t("security.active")}</option>
                    <option value="false">{t("security.inactive")}</option>
                  </select>
                </label>
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm">
                      {t("security.loginPassword")}
                    </span>

                    <button
                      type="button"
                      className="acs-btn-outline shrink-0"
                      disabled={
                        busy ||
                        conflict ||
                        !resetPasswordAction ||
                        admin.is_active !== true
                      }
                      onClick={() => {
                        setError(null);
                        setCredential("");
                        setShowCredential(false);
                        setCredentialType("PASSWORD");
                        setAction("reset");
                      }}
                    >
                      {t("security.resetPassword")}
                    </button>
                  </div>

                  <p className="text-xs text-secondary">
                    {t("security.resetPasswordHint")}
                  </p>

                  {!resetPasswordAction && (
                    <p className="text-xs text-secondary">
                      {t("security.stepUpPending")}
                    </p>
                  )}
                </div>
              </>
            ) : (
              <label className="inline-flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={enforceMfa}
                  onChange={(e) => setEnforceMfa(e.target.checked)}
                />
                {t("security.enforceMfa")}
              </label>
            )}
          </fieldset>
          {alert}
          {conflict && (
            <p role="alert" className="text-sm text-danger">
              {t("security.error.conflict")}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {editing && admin.is_active === true && (
              <button
                type="button"
                className="acs-btn-outline mr-auto text-danger"
                disabled={busy || conflict}
                onClick={() => {
                  setError(null);
                  setAction("disable");
                }}
              >
                {t("security.disableAdmin")}
              </button>
            )}
            {cancel(close)}
            <button
              type="submit"
              className="acs-btn-primary"
              disabled={busy || conflict}
            >
              {busy ? t("devices.saving") : t("security.saveAdmin")}
            </button>
          </div>
        </form>
      )}
    </Overlay>
  );
}

function TemporaryPassword({
  password,
  close,
}: {
  password: string;
  close: () => void;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  return (
    <Overlay title={t("security.temporaryPassword")} close={close}>
      <div className="acs-form">
        <p className="text-sm text-secondary">
          {t("security.temporaryPasswordHint")}
        </p>
        <p className="text-sx select-all break-all">{password}</p>
        {copied && (
          <p role="status" className="text-sm text-success">
            {t("security.copied")}
          </p>
        )}
        {copyFailed && (
          <p role="alert" className="text-sm text-danger">
            {t("security.copyFailed")}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="acs-btn-outline"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(password);
                setCopied(true);
                setCopyFailed(false);
              } catch {
                setCopyFailed(true);
              }
            }}
          >
            {t("security.copyPassword")}
          </button>
          <button type="button" className="acs-btn-primary" onClick={close}>
            {t("security.done")}
          </button>
        </div>
      </div>
    </Overlay>
  );
}
