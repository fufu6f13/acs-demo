import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { languages } from "../i18n";
import poweredBy from "../assets/POWEREDBY.png";
import { NavLink } from "react-router-dom";

import {
  navigationConfig,
  canViewPage,
  type NavigationItem,
} from "./navigationConfig";

type NavigationProps = {
  displayName: string; // 【暂停登录】原有管理员名称。
  // displayName?: string; // 暂时兼容上一步 App.tsx，后续可注释此行。
  theme: "dark" | "light";
  collapsed?: boolean;
  busy?: boolean; // 【暂停登录】退出按钮忙碌状态。
  // busy?: boolean; // 暂时兼容上一步 App.tsx。
  connected?: boolean | null;
  // permissions?: string[]; // 【暂停登录】菜单不依赖 JWT 权限。
  permissions?: string[]; // 当前管理员权限码。。
  onToggleCollapsed?: () => void;
  onNavigate?: () => void;
  onToggleTheme: () => void;
  onLogout: () => void; // 【暂停登录】退出登录回调。
  onChangePassword: () => void;
  // onLogout?: () => void; // 暂时兼容上一步 App.tsx。
};

const icons: Record<NavigationItem, ReactNode> = {
  monitor: <path d="M4 19V9m5 10V5m6 14v-7m5 7V3" />,
  users: (
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm7-3h6m-3-3v6" />
  ),
  doors: <path d="M5 21V3h12v18M9 12h.01M3 21h18" />,
  "access-groups": (
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Zm-3-10 2 2 4-4" />
  ),
  attendance: (
    <path d="M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v15H3V6a2 2 0 0 1 2-2Zm4 11 2 2 4-4" />
  ),
  security: (
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Zm-3-10 2 2 4-4" />
  ),
  settings: (
    <path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm7.4-3.5a7 7 0 0 0-.1-1l2-1.5-2-3.4-2.4 1a8 8 0 0 0-1.8-1L14.8 3h-4l-.4 3.1a8 8 0 0 0-1.8 1l-2.4-1-2 3.4 2 1.5a7 7 0 0 0 0 2l-2 1.5 2 3.4 2.4-1a8 8 0 0 0 1.8 1l.4 3.1h4l.4-3.1a8 8 0 0 0 1.8-1l2.4 1 2-3.4-2-1.5a7 7 0 0 0 .1-1Z" />
  ),
};

function NavigationIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-5 w-5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

// 登录页与业务导航共用语言切换入口。
export function LanguageSwitcher({
  className = "acs-icon-btn",
}: {
  className?: string;
}) {
  const { t, i18n } = useTranslation();
  const [languageMenu, setLanguageMenu] = useState<CSSProperties | null>(null);
  const languageButtonRef = useRef<HTMLButtonElement>(null);
  const languageMenuRef = useRef<HTMLDivElement>(null);

  // 语言菜单打开后，处理外部点击、Esc 及窗口位置变化。
  useEffect(() => {
    if (!languageMenu) return;

    const close = () => setLanguageMenu(null);
    const menu = languageMenuRef.current;
    // 键盘打开菜单时，也可以直接操作当前语言选项。
    menu?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({
      preventScroll: true,
    });

    function handlePointerDown(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      if (
        !languageButtonRef.current?.contains(event.target) &&
        !languageMenuRef.current?.contains(event.target)
      )
        close();
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close();
      languageButtonRef.current?.focus();
    }

    function handleScroll(event: Event) {
      // 允许菜单自身滚动，其他区域滚动时关闭，避免定位错位。
      if (event.target instanceof Node && menu?.contains(event.target)) return;
      close();
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [languageMenu]);

  return (
    <>
      {/* 多国语系：复用公共图标按钮，语言选项由 resources 自动生成。 */}
      <button
        ref={languageButtonRef}
        type="button"
        aria-label={t("navigation.switchLanguage")}
        aria-expanded={Boolean(languageMenu)}
        title={t("language")}
        className={`${className} acs-language-trigger`}
        onClick={(event) => {
          if (languageMenu) {
            setLanguageMenu(null);
            return;
          }
          const rect = event.currentTarget.getBoundingClientRect();
          const below = window.innerHeight - rect.bottom;
          // 底部入口向上展开，顶部入口空间不足时向下展开。
          const above = rect.top >= 208 || rect.top >= below;
          setLanguageMenu({
            left: Math.max(8, Math.min(rect.left, window.innerWidth - 168)),
            ...(above
              ? { bottom: window.innerHeight - rect.top + 8 }
              : { top: rect.bottom + 8 }),
            maxHeight: Math.max(0, (above ? rect.top : below) - 16),
          });
        }}
      >
        <NavigationIcon>
          <circle cx="12" cy="12" r="9" />
          <ellipse cx="12" cy="12" rx="4" ry="9" />
          <path d="M3 12h18" />
        </NavigationIcon>
      </button>

      {/* 渲染到 body，避免侧栏 overflow-y-auto 裁切弹出菜单。 */}
      {languageMenu &&
        createPortal(
          <div
            ref={languageMenuRef}
            role="group"
            aria-label={t("navigation.chooseLanguage")}
            style={languageMenu}
            className="acs-language-menu"
            onBlur={(event) => {
              if (
                !event.currentTarget.contains(event.relatedTarget) &&
                event.relatedTarget !== languageButtonRef.current
              )
                setLanguageMenu(null);
            }}
          >
            {languages.map(({ code, label }) => {
              const active = (i18n.resolvedLanguage || i18n.language) === code;
              return (
                <button
                  key={code}
                  type="button"
                  lang={code}
                  aria-pressed={active}
                  className="acs-language-option"
                  onClick={() => {
                    void i18n.changeLanguage(code);
                    setLanguageMenu(null);
                    languageButtonRef.current?.focus();
                  }}
                >
                  <span>{label}</span>
                  {active && (
                    <NavigationIcon>
                      <path d="m5 12 4 4L19 6" />
                    </NavigationIcon>
                  )}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}

export default function Navigation({
  displayName,
  theme,
  collapsed = false,
  busy = false,
  connected = null,
  permissions = [],
  onToggleCollapsed,
  onNavigate,
  onToggleTheme,
  onLogout,
  onChangePassword,
}: NavigationProps) {
  const { t } = useTranslation();

  return (
    <div className={`flex min-h-full flex-col ${collapsed ? "p-2" : "p-4"}`}>
      <div className="border-b border-border pb-4">
        <div
          className={`flex min-h-8 items-center ${collapsed ? "justify-center" : "pr-12"}`}
        >
          <img
            src={poweredBy}
            alt="Powered by MSI"
            className={`object-contain ${collapsed ? "h-6 w-10 object-left" : "h-8 w-auto max-w-full"}`}
          />
        </div>
        {!collapsed && (
          <>
            <p className="mt-3 font-semibold">Smart Access Manager</p>
            <p className="mt-2 flex items-center gap-2 text-sm text-secondary">
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${connected ? "bg-success" : "bg-secondary"}`}
              />
              {connected === null
                ? t("navigation.checkingConnection")
                : connected
                  ? t("navigation.connected")
                  : t("navigation.connectionUnconfirmed")}
            </p>
          </>
        )}
      </div>

      <nav
        aria-label={t("navigation.mainNav")}
        className="flex-1 space-y-1 py-4"
      >
        {navigationConfig
          .filter((item) => canViewPage(item, permissions)) // 【暂停登录】原有权限过滤。
          // .filter((item) => canViewPage(item)) // 复用已调整的菜单判断。
          // .filter((item) => item.enabled) // canViewPage 已检查 enabled，无需重复过滤。
          .map(({ id, label, path }) => (
            <NavLink
              key={id}
              to={path}
              end
              title={collapsed ? t(label) : undefined}
              aria-label={collapsed ? t(label) : undefined}
              className={({ isActive }) =>
                `flex min-h-11 w-full items-center rounded-lg text-sm font-medium ${
                  collapsed ? "justify-center px-0" : "gap-3 px-3 text-left"
                } ${
                  isActive
                    ? "bg-muted text-primary"
                    : "text-secondary hover:bg-muted hover:text-primary"
                }`
              }
              onClick={() => onNavigate?.()}
            >
              <NavigationIcon>{icons[id]}</NavigationIcon>
              {!collapsed && <span>{t(label)}</span>}
            </NavLink>
          ))}
      </nav>

      <div className="space-y-3 border-t border-border pt-4">
        {/* 【暂停登录】保留管理员名称 UI，暂不渲染。 */}
        <div
          className={`flex min-w-0 items-center ${
            collapsed ? "justify-center" : "justify-between gap-2"
          }`}
        >
          {!collapsed && (
            <p className="min-w-0 truncate text-sm font-semibold">
              {displayName}
            </p>
          )}

          <button
            type="button"
            className="acs-icon-btn"
            aria-label={t("changePassword.title")}
            title={t("changePassword.title")}
            disabled={busy}
            onClick={onChangePassword}
          >
            <NavigationIcon>
              <circle cx="8" cy="15" r="4" />
              <path d="m11 12 9-9m-4 4 3 3m-6 0 3 3" />
            </NavigationIcon>
          </button>
        </div>

        <div className="acs-nav-actions" data-collapsed={collapsed}>
          <button
            type="button"
            aria-label={
              theme === "dark"
                ? t("navigation.switchToLight")
                : t("navigation.switchToDark")
            }
            title={
              theme === "dark"
                ? t("navigation.lightMode")
                : t("navigation.darkMode")
            }
            // className="acs-btn-outline !bg-transparent h-11 w-11 px-0"
            className="acs-icon-btn"
            onClick={onToggleTheme}
          >
            {theme === "dark" ? (
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42" />
              </svg>
            ) : (
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
              </svg>
            )}
          </button>
          <LanguageSwitcher />

          {/* 【暂停登录】保留退出登录按钮，暂不渲染。 */}
          <button
            type="button"
            aria-label={t("navigation.logout")}
            title={t("navigation.logout")}
            // className="acs-btn-outline !bg-transparent h-11 w-11 px-0"
            className="acs-icon-btn"
            disabled={busy}
            onClick={onLogout}
          >
            <NavigationIcon>
              <path d="M10 17l5-5-5-5m5 5H3m12-9h6v18h-6" />
            </NavigationIcon>
          </button>

          {onToggleCollapsed && (
            <button
              type="button"
              aria-label={
                collapsed ? t("navigation.expand") : t("navigation.collapse")
              }
              title={
                collapsed ? t("navigation.expand") : t("navigation.collapse")
              }
              // className="hidden h-11 w-11 items-center justify-center rounded-lg text-secondary hover:bg-muted hover:text-primary lg:inline-flex"
              className="acs-icon-btn hidden lg:inline-flex"
              onClick={onToggleCollapsed}
            >
              <NavigationIcon>
                <path d={collapsed ? "m9 18 6-6-6-6" : "m15 18-6-6 6-6"} />
              </NavigationIcon>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
