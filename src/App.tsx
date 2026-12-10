import {
  Navigate,
  Route,
  Routes,
  matchPath,
  useLocation,
} from "react-router-dom";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import DevicesPage from "./pages/DevicesPage";
import UsersPage from "./pages/UsersPage";
import MonitorDashboard from "./pages/MonitorDashboard";
import AttendancePage from "./pages/AttendancePage";
import AppShell from "./layouts/AppShell";
import Navigation from "./layouts/Navigation";

import {
  navigationConfig,
  canViewPage,
  type NavigationItem,
} from "./layouts/navigationConfig";
import poweredBy from "./assets/POWEREDBY.png";

import { getSystemStatus, getDoorSummary, globalSearch } from "./api/shellApi";
import { ApiError } from "./api/client";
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
const pageComponents: Partial<Record<NavigationItem, typeof DevicesPage>> = {
  monitor: MonitorDashboard,
  doors: DevicesPage,
  users: UsersPage,
  attendance: AttendancePage,
};

export default function App() {
  const location = useLocation();
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [mfa, setMfa] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [preview, setPreview] = useState(
    import.meta.env.DEV && import.meta.env.VITE_PREVIEW_DEVICES === "true",
  );
  const token = session?.token;
  useEffect(() => {
    if (!token) return;
    let stopped = false;
    const controller = new AbortController();
    async function poll() {
      try {
        const status = await getSystemStatus(token!, controller.signal);
        if (!stopped) setConnected(status?.service_state === "RUNNING");
      } catch (e) {
        if (stopped) return;
        if (e instanceof ApiError && e.status === 401) {
          setSession(null);
          setError("会话已失效，请重新登录。");
        }
        setConnected(false);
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
  }, [token]);
  const handleUnauthorized = useCallback(() => {
    setSession(null);
    setConnected(null);
    setPreview(false);
    setError("会话已失效，请重新登录。");
  }, []);
  const pending = useRef(false);
  const otpInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    if (mfa) otpInput.current?.focus();
  }, [mfa]);
  useEffect(() => {
    if (!session) return;
    let lastActivity = Date.now();
    let ended = false;
    function end(reason: string) {
      if (ended || !session) return;
      ended = true;
      setSession(null);
      setError(reason);
      void logoutAdmin(session.token).catch(() => {
        setError((previous) =>
          previous === reason ? `${reason} 服务端注销尚未确认。` : previous,
        );
      });
    }
    function check() {
      if (!session || ended) return;
      const now = Date.now();
      if (now >= session.expiresAt) end("会话已过期，请重新登录。");
      else if (
        session.idleMinutes !== null &&
        now - lastActivity >= session.idleMinutes * 60000
      )
        end("闲置超时，请重新登录。");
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
      setError("请完整填写登录信息。");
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
        throw new Error("服务器未返回完整的登录信息。");
      const role = result.role_code;
      if (
        typeof role !== "string" ||
        !role ||
        typeof result.session_version !== "number" ||
        !Number.isInteger(result.session_version) ||
        !Array.isArray(result.permissions) ||
        !result.permissions.every((p) => typeof p === "string" && p.length > 0)
      )
        throw new Error(
          "登录角色、会话版本或权限码不符合当前契约，请联系后端。",
        );
      const expiresAt = Date.now() + expires * 1000;
      const profile = await getCurrentAdmin(token);
      if (
        !profile ||
        typeof profile.username !== "string" ||
        profile.role_code !== role ||
        !Array.isArray(profile.data_scopes) ||
        !profile.data_scopes.every((scope) =>
          scope.scope_type === "ALL"
            ? scope.scope_value === null
            : (scope.scope_type === "SITE" ||
                scope.scope_type === "DEPARTMENT") &&
              typeof scope.scope_value === "string" &&
              !!scope.scope_value,
        )
      )
        throw new Error("管理员身份或数据范围不符合契约。");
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
      if (Date.now() >= expiresAt) throw new Error("会话已过期，请重新登录。");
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
    } catch (e) {
      setError(e instanceof Error ? e.message : "登录失败。");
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
      setError("本地已退出，但服务端会话注销尚未确认。");
    } finally {
      setSession(null);
      setPassword("");
      setTotp("");
      setMfa(false);
      pending.current = false;
      setBusy(false);
    }
  }
  const isPreview = import.meta.env.DEV && preview && !session;
  const permissions =
    session?.permissions ?? (isPreview ? ["ALL_PERMISSIONS"] : []);
  const availablePages = navigationConfig.filter(
    (item) => item.enabled && canViewPage(item, permissions),
  );
  const currentPage = availablePages.find((item) =>
    matchPath({ path: item.path, end: true }, location.pathname),
  );
  const defaultPage =
    availablePages.find((item) => pageComponents[item.id]) ?? availablePages[0];
  const breadcrumb = currentPage
    ? [currentPage.parent, currentPage.label].filter(Boolean).join(" > ")
    : "无可用页面";

  if (session || isPreview) {
    // Only accept a return path that matches an authorized configured route.
    if (!currentPage && defaultPage) {
      const requested = (location.state as { from?: unknown } | null)?.from;
      const returnPage =
        typeof requested === "string"
          ? availablePages.find((item) =>
              matchPath({ path: item.path, end: true }, requested),
            )
          : undefined;
      return <Navigate to={(returnPage ?? defaultPage).path} replace />;
    }
    if (!defaultPage && location.pathname !== "/") {
      return <Navigate to="/" replace />;
    }
    const displayName =
      session?.profile.username?.trim() ||
      (isPreview ? "preview_admin" : "管理员");
    return (
      <div data-theme={theme}>
        <AppShell
          onGlobalSearch={
            session
              ? (query, signal) => globalSearch(session.token, query, signal)
              : undefined
          }
          onLoadDoorAlerts={
            session &&
            session.permissions.some((p) =>
              ["ALL_PERMISSIONS", "MONITOR_VIEW"].includes(p),
            )
              ? (signal) => getDoorSummary(session.token, signal)
              : undefined
          }
          onUnauthorized={handleUnauthorized}
          breadcrumb={breadcrumb}
          navigation={({ collapsed, onToggleCollapsed, onNavigate }) => (
            <Navigation
              displayName={displayName}
              theme={theme}
              collapsed={collapsed}
              busy={busy}
              connected={isPreview ? null : connected}
              permissions={permissions}
              onToggleCollapsed={onToggleCollapsed}
              onNavigate={onNavigate}
              onToggleTheme={() =>
                setTheme(theme === "dark" ? "light" : "dark")
              }
              onLogout={() => (isPreview ? setPreview(false) : void logout())}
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
                          token={session?.token}
                          preview={isPreview}
                          permissions={session?.permissions}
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
            <p className="text-secondary">无可用的已开放业务页面。</p>
          )}
        </AppShell>
      </div>
    );
  }

  if (location.pathname !== "/login") {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return (
    <main data-theme={theme} className="acs-login-page">
      <header className="acs-header">
        <img src={poweredBy} alt="Powered by MSI" className="acs-brand-logo" />
        <button
          type="button"
          aria-label={theme === "dark" ? "切换为浅色模式" : "切换为深色模式"}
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
      </header>
      <div className="acs-login-content">
        <section
          className="acs-panel acs-login-panel"
          aria-labelledby="login-title"
        >
          <div className="acs-panel-heading">
            <h1 id="login-title" className="acs-heading">
              {mfa ? "双因素身份验证" : "管理员登录"}
            </h1>
          </div>
          <form onSubmit={(event) => void submit(event)} className="acs-form">
            {!mfa ? (
              <>
                <label className="acs-label">
                  用户名
                  <input
                    className="acs-control"
                    autoComplete="username"
                    value={username}
                    disabled={busy}
                    required
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="请输入用户名"
                  />
                </label>
                <div>
                  <label htmlFor="password" className="acs-label">
                    密码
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
                      placeholder="请输入密码"
                    />
                    <button
                      type="button"
                      aria-label={show ? "隐藏密码" : "显示密码"}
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
                  当前账号：{username}
                </p>
                <label className="acs-label">
                  动态验证码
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
              <p role="alert" className="acs-alert-danger">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="acs-btn-primary w-full"
            >
              {busy ? "正在验证…" : mfa ? "验证并登录" : "登录"}
            </button>
            {mfa && (
              <button
                type="button"
                className="acs-btn-outline w-full"
                disabled={busy}
                onClick={resetMfa}
              >
                返回账号密码登录
              </button>
            )}
          </form>
        </section>
      </div>
      <footer className="acs-footer">V.20261127</footer>
    </main>
  );
}
