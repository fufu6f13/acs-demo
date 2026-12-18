import {
  Navigate,
  Route,
  Routes,
  matchPath,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  // 【暂停登录】原有代码保留，正式认证接入后恢复。
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ComponentType,
} from "react";
import { useTranslation } from "react-i18next";
import DevicesPage from "./pages/DevicesPage";
import UsersPage from "./pages/UsersPage";
import MonitorDashboard from "./pages/MonitorDashboard";
import AttendancePage from "./pages/AttendancePage";
import SettingsPage from "./pages/SettingsPage";
import SecurityPage from "./pages/SecurityPage";
import AccessGroupsPage from "./pages/AccessGroupsPage";
import AppShell from "./layouts/AppShell";
import Navigation, { LanguageSwitcher } from "./layouts/Navigation";
import ChangePasswordDrawer from "./components/ChangePasswordDrawer";

import {
  navigationConfig,
  canViewPage,
  type NavigationItem,
} from "./layouts/navigationConfig";
import poweredBy from "./assets/POWEREDBY.png";

import {
  getSystemStatus,
  getDoorSummary,
  globalSearch,
  type SystemStatus,
} from "./api/shellApi";

import { ApiError, getErrorText } from "./api/client";
import {
  loginAdmin,
  getCurrentAdmin,
  getSecurityPolicy,
  logoutAdmin,
  type AdminProfile,
} from "./api/authApi";

type Session = {
  token: string;
  profile: AdminProfile;
  permissions: string[];
  expiresAt: number;
  sessionVersion: number;
  idleMinutes: number | null;
};
type BusinessPageProps = {
  token?: string;
  permissions?: string[];
  onUnauthorized?: () => void;
  onBreadcrumbChange?: (label: string) => void;
  systemStatus?: SystemStatus | null;
  connected?: boolean | null;
};

const pageComponents: Partial<
  Record<NavigationItem, ComponentType<BusinessPageProps>>
> = {
  monitor: MonitorDashboard,
  doors: DevicesPage,
  users: UsersPage,
   "access-groups":AccessGroupsPage,
  attendance: AttendancePage,
  settings: SettingsPage,
  security: (props) => (
    <SecurityPage {...props} resetPasswordAction="resetAdminPassword" />
  ),
};

export default function App() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const isLoginPage = location.pathname === "/login";
  // 子页面名称与路由绑定，避免切换菜单时沿用上一页的面包屑。
  const [subpage, setSubpage] = useState<{
    path: string;
    label: string;
  } | null>(null);

  const onBreadcrumbChange = useCallback(
    (label: string) => {
      setSubpage({
        path: location.pathname,
        label,
      });
    },
    [location.pathname],
  );
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [mfa, setMfa] = useState(false);
  const [show, setShow] = useState(false);

  const [busy, setBusy] = useState(false);

  // const busy = false;
  const [error, setError] = useState("");
  // 【暂停登录】原有代码保留，正式认证接入后恢复。
  const [session, setSession] = useState<Session | null>(null);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  // 【暂停登录】不再使用 Preview 或 Session Token。
  // const [preview, setPreview] = useState(
  //   import.meta.env.DEV && import.meta.env.VITE_PREVIEW_DEVICES === "true",
  // );
  const token = session?.token;
  const handleUnauthorized = useCallback(() => {
    setChangePasswordOpen(false);
    setSession(null);
    setConnected(null);
    setSystemStatus(null);
    setError("login.sessionExpired");
  }, []);

  useEffect(() => {
    if (!token || isLoginPage) return;

    let stopped = false;
    const controller = new AbortController();
    async function poll() {
      try {
        const status = await getSystemStatus(token!, controller.signal);
        // const status = await getSystemStatus(undefined, controller.signal);
        if (!stopped) {
          setSystemStatus(status ?? null);
          setConnected(status?.service_state === "RUNNING");
        }
        // 【暂停登录】原有代码保留，正式认证接入后恢复。
      } catch (e) {
        // } catch {
        if (stopped) return;
        // 【暂停登录】原有代码保留，正式认证接入后恢复。
        if (e instanceof ApiError && e.status === 401) {
          // setSession(null);
          // setError("会话已失效，请重新登录。");
          handleUnauthorized();
          return;
        }
        setConnected(false);
        setSystemStatus(null);
      }
      if (!stopped) timer = window.setTimeout(() => void poll(), 15000);
    }
    let timer: number | undefined;
    void poll();
    return () => {
      stopped = true;
      controller.abort();
      window.clearTimeout(timer);
    };
    // 【暂停登录】原有代码保留，正式认证接入后恢复。
    // }, [token]);
  }, [token, isLoginPage, handleUnauthorized]);

  const pending = useRef(false);
  const otpInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    if (mfa) otpInput.current?.focus();
  }, [mfa]);
  // 【暂停登录】原有代码保留，正式认证接入后恢复。
  useEffect(() => {
    if (!session) return;
    let lastActivity = Date.now();
    let ended = false;
    function end(reason: string) {
      if (ended || !session) return;
      ended = true;
      setChangePasswordOpen(false);
      setSession(null);
      setConnected(null);
      setSystemStatus(null);
      setError(reason);
      void logoutAdmin(session.token).catch(() => {
        setError((previous) =>
          previous === reason ? "login.logoutUnconfirmed" : previous,
        );
      });
    }
    function check() {
      if (!session || ended) return;
      const now = Date.now();
      if (now >= session.expiresAt) end("login.tokenExpired");
      else if (
        session.idleMinutes !== null &&
        now - lastActivity >= session.idleMinutes * 60000
      )
        end("login.idleTimeout");
    }
    function activity(event: Event) {
      check();
      if (!ended && event.isTrusted) lastActivity = Date.now();
    }
    const events = [
      "pointerdown",
      "pointermove",
      "keydown",
      "wheel",
      "touchstart",
    ];
    events.forEach((event) =>
      window.addEventListener(event, activity, { passive: true }),
    );
    document.addEventListener("visibilitychange", check);
    const timer = window.setInterval(check, 1000);
    check();
    return () => {
      ended = true;
      window.clearInterval(timer);
      events.forEach((event) => window.removeEventListener(event, activity));
      document.removeEventListener("visibilitychange", check);
    };
  }, [session]);

  function resetMfa() {
    setMfa(false);
    setPassword("");
    setTotp("");
    setError("");
    setShow(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    if (!username.trim() || !password || (mfa && !/^\d{6}$/.test(totp))) {
      setError("login.incomplete");
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await loginAdmin({
        username: username.trim(),
        password,
        ...(mfa ? { totp_code: totp } : {}),
      });
      if (result?.mfa_required === true) {
        setMfa(true);
        setTotp("");
        setShow(false);
        return;
      }
      const token = result?.access_token;
      const expires = result?.expires_in;
      if (
        !result ||
        typeof token !== "string" ||
        !token.trim() ||
        result?.token_type?.toLowerCase() !== "bearer" ||
        typeof expires !== "number" ||
        !Number.isFinite(expires) ||
        expires <= 0
      )
        throw new Error("login.invalidResponse");
      const role = result.role_code;
      if (
        typeof role !== "string" ||
        !role ||
        typeof result.session_version !== "number" ||
        !Number.isInteger(result.session_version) ||
        !Array.isArray(result.permissions) ||
        !result.permissions.every((p) => typeof p === "string" && p.length > 0)
      )
        throw new Error("login.invalidPermissions");
      const expiresAt = Date.now() + expires * 1000;
      const profile = await getCurrentAdmin(token);
      if (
        !profile ||
        typeof profile.username !== "string" ||
        profile.role_code !== role ||
        !Array.isArray(profile.data_scopes) ||
        !profile.data_scopes.every((scope) =>
          scope.scope_type === "ALL"
            ? scope.scope_value == null
            : (scope.scope_type === "SITE" ||
                scope.scope_type === "DEPARTMENT") &&
              typeof scope.scope_value === "string" &&
              !!scope.scope_value,
        )
      )
        throw new Error("login.invalidProfile");
      let idleMinutes: number | null = null;
      try {
        const policy = await getSecurityPolicy(token);
        if (
          typeof policy?.idle_timeout_min === "number" &&
          Number.isFinite(policy.idle_timeout_min) &&
          policy.idle_timeout_min > 0
        )
          idleMinutes = policy.idle_timeout_min;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) throw e;
      }
      if (Date.now() >= expiresAt) throw new Error("login.tokenExpired");
      setConnected(null);
      // setPreview(false);
      setSession({
        token,
        profile,
        permissions: result.permissions,
        expiresAt,
        sessionVersion: result.session_version,
        idleMinutes,
      });
      resetMfa();
    } catch (e) {
      setError(e instanceof Error ? getErrorText(t, e) : "login.failed");
      setTotp("");
      setPassword("");
      setMfa(false);
      setShow(false);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function logout() {
    if (!session || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await logoutAdmin(session.token);
    } catch {
      setError("login.logoutUnconfirmed");
    } finally {
      setChangePasswordOpen(false);
      setSession(null);
      setConnected(null);
      setSystemStatus(null);
      setPassword("");
      setTotp("");
      setMfa(false);
      setShow(false);
      pending.current = false;
      setBusy(false);
      navigate("/login", { replace: true });
    }
  }
  function handlePasswordChanged() {
    setChangePasswordOpen(false);

    setSession(null);
    setConnected(null);
    setSystemStatus(null);

    resetMfa();

    setError("changePassword.success");

    navigate("/login", { replace: true });
  }
  // 登录 UI 保留，但不发送尚未开放的认证请求，也不模拟登录成功。
  // function submit(event: FormEvent<HTMLFormElement>) {
  //   event.preventDefault();
  //   setError("login.apiUnavailable");
  // }

  // // 当前没有服务端会话，退出按钮仅返回原登录页面。
  // function logout() {
  //   resetMfa();
  //   navigate("/login");
  // }
  // 【暂停登录】原有代码保留，正式认证接入后恢复。
  // const isPreview = import.meta.env.DEV && preview && !session;
  // const permissions =
  //   session?.permissions ?? (isPreview ? ["ALL_PERMISSIONS"] : []);
  const permissions = session?.permissions ?? [];
  const availablePages = navigationConfig.filter(
    (item) => item.enabled && canViewPage(item, permissions),
  );
  // const availablePages = navigationConfig.filter((item) => canViewPage(item));
  const currentPage = availablePages.find((item) =>
    matchPath({ path: item.path, end: true }, location.pathname),
  );
  const defaultPage =
    availablePages.find((item) => pageComponents[item.id]) ?? availablePages[0];
  const subpageLabel =
    subpage?.path === location.pathname ? subpage.label : undefined;

  const breadcrumb = currentPage
    ? [currentPage.parent, t(currentPage.label), subpageLabel]
        .filter((label): label is string => Boolean(label))
        .filter(
          (label, index, items) => index === 0 || label !== items[index - 1],
        )
    : [t("navigation.noPage")];

  // 【暂停登录】原有代码保留，正式认证接入后恢复。
  // if (session || isPreview) {
  //   // Only accept a return path that matches an authorized configured route.
  //   if (!currentPage && defaultPage) {
  //     const requested = (location.state as { from?: unknown } | null)?.from;
  //     const returnPage =
  //       typeof requested === "string"
  //         ? availablePages.find((item) =>
  //             matchPath({ path: item.path, end: true }, requested),
  //           )
  //         : undefined;
  //     return <Navigate to={(returnPage ?? defaultPage).path} replace />;
  //   }
  // 默认直接进入业务页面，只有访问 /login 才显示原登录 UI。
  if (session) {
    if (!currentPage && defaultPage) {
      return <Navigate to={defaultPage.path} replace />;
    }
    if (!defaultPage && location.pathname !== "/") {
      return <Navigate to="/" replace />;
    }

    const displayName = session?.profile.username?.trim() || t("login.admin");
    return (
      <div data-theme={theme}>
        <AppShell
          // 【暂停登录】原有代码保留，正式认证接入后恢复。
          // onGlobalSearch={
          //   session
          //     ? (query, signal) => globalSearch(session.token, query, signal)
          //     : undefined
          // }
          // onLoadDoorAlerts={
          //   session &&
          //   session.permissions.some((p) =>
          //     ["ALL_PERMISSIONS", "MONITOR_VIEW"].includes(p),
          //   )
          //     ? (signal) => getDoorSummary(session.token, signal)
          //     : undefined
          // }

          onGlobalSearch={(query, signal) =>
            globalSearch(session.token, query, signal)
          }
          // onLoadDoorAlerts={(signal) => getDoorSummary(undefined, signal)}
          onLoadDoorAlerts={
            permissions.some((p) =>
              ["ALL_PERMISSIONS", "MONITOR_VIEW"].includes(p),
            )
              ? (signal) => getDoorSummary(session.token, signal)
              : undefined
          }
          onUnauthorized={handleUnauthorized}
          breadcrumb={breadcrumb}
          navigation={({ collapsed, onToggleCollapsed, onNavigate }) => (
            <Navigation
              // 【暂停登录】原有代码保留，正式认证接入后恢复。
              displayName={displayName}
              // displayName="admin demo"
              theme={theme}
              collapsed={collapsed}
              // 【暂停登录】原有代码保留，正式认证接入后恢复。
              busy={busy}
              // connected={isPreview ? null : connected}
              permissions={permissions}
              connected={connected}
              onToggleCollapsed={onToggleCollapsed}
              onNavigate={onNavigate}
              onToggleTheme={() =>
                setTheme(theme === "dark" ? "light" : "dark")
              }
              // 【暂停登录】原有代码保留，正式认证接入后恢复。
              onLogout={() => void logout()}
              onChangePassword={() => setChangePasswordOpen(true)}

              // onLogout={logout}
            />
          )}
        >
          {defaultPage ? (
            <Routes>
              {availablePages.map((item) => {
                const Page = pageComponents[item.id];
                return (
                  <Route
                    key={item.id}
                    path={item.path}
                    element={
                      Page ? (
                        <Page
                          onBreadcrumbChange={onBreadcrumbChange}
                          {...(item.id === "settings"
                            ? { systemStatus, connected }
                            : {})}
                          token={session.token}
                          // preview={isPreview}
                          permissions={session.permissions}
                          onUnauthorized={handleUnauthorized}
                        />
                      ) : (
                        <section className="min-h-32" />
                      )
                    }
                  />
                );
              })}
            </Routes>
          ) : (
            <p className="text-secondary">
              {t("navigation.noAvailableBusinessPage")}
            </p>
          )}
        </AppShell>
        {changePasswordOpen && (
          <ChangePasswordDrawer
            token={session.token}
            username={session.profile.username || displayName}
            close={() => setChangePasswordOpen(false)}
            onSuccess={handlePasswordChanged}
          />
        )}
      </div>
    );
  }
  // 【暂停登录】原有代码保留，正式认证接入后恢复。
  if (location.pathname !== "/login") {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return (
    <main data-theme={theme} className="acs-login-page">
      <header className="acs-header">
        <img src={poweredBy} alt="Powered by MSI" className="acs-brand-logo" />
        <div className="acs-login-header-actions">
          <LanguageSwitcher className="acs-theme-toggle" />
          <button
            type="button"
            aria-label={
              theme === "dark"
                ? t("navigation.switchToLight")
                : t("navigation.switchToDark")
            }
            className="acs-theme-toggle"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {theme === "dark" ? (
                <>
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42" />
                </>
              ) : (
                <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
              )}
            </svg>
          </button>
        </div>
      </header>
      <div className="acs-login-content">
        <section
          className="acs-panel acs-login-panel"
          aria-labelledby="login-title"
        >
          <div className="acs-panel-heading">
            <h1 id="login-title" className="acs-heading">
              {mfa ? t("login.mfaTitle") : t("login.title")}
            </h1>
          </div>
          <form onSubmit={(event) => void submit(event)} className="acs-form">
            {!mfa ? (
              <>
                <label className="acs-label">
                  {t("login.username")}
                  <input
                    className="acs-control"
                    autoComplete="username"
                    value={username}
                    disabled={busy}
                    required
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={t("login.usernamePlaceholder")}
                  />
                </label>
                <div>
                  <label htmlFor="password" className="acs-label">
                    {t("login.password")}
                  </label>
                  <div className="acs-password-field">
                    <input
                      id="password"
                      className="acs-control"
                      type={show ? "text" : "password"}
                      autoComplete="current-password"
                      required
                      disabled={busy}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t("login.passwordPlaceholder")}
                    />
                    <button
                      type="button"
                      aria-label={
                        show ? t("login.hidePassword") : t("login.showPassword")
                      }
                      aria-pressed={show}
                      className="acs-password-toggle"
                      disabled={busy}
                      onClick={() => setShow(!show)}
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
                        {show && <path d="m3 3 18 18" />}
                      </svg>
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                <p className="break-all text-sm text-secondary">
                  {t("login.currentAccount", { username })}
                </p>
                <label className="acs-label">
                  {t("login.otp")}
                  <input
                    ref={otpInput}
                    className="acs-control font-mono tracking-widest"
                    autoComplete="one-time-code"
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    required
                    disabled={busy}
                    value={totp}
                    onChange={(e) =>
                      setTotp(e.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    placeholder="000000"
                  />
                </label>
              </>
            )}
            {error && (
              <p
                role={error === "changePassword.success" ? "status" : "alert"}
                className={
                  error === "changePassword.success"
                    ? "text-sm text-success"
                    : "acs-alert-danger"
                }
              >
                {t(error)}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="acs-btn-primary w-full"
            >
              {busy
                ? t("login.verifying")
                : mfa
                  ? t("login.verifyAndLogin")
                  : t("login.submit")}
            </button>
            {mfa && (
              <button
                type="button"
                className="acs-btn-outline w-full"
                disabled={busy}
                onClick={resetMfa}
              >
                {t("login.backToPassword")}
              </button>
            )}
          </form>
        </section>
      </div>
      <footer className="acs-footer">V.20261127</footer>
    </main>
  );
}
