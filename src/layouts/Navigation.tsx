import type { ReactNode } from "react";
import poweredBy from "../assets/POWEREDBY.png";
import { NavLink } from "react-router-dom";

import {
  navigationConfig,
  canViewPage,
  type NavigationItem,
} from "./navigationConfig";

type NavigationProps = {
  displayName: string;
  theme: "dark" | "light";
  collapsed?: boolean;
  busy?: boolean;
  connected?: boolean | null;
  permissions?: string[];
  onToggleCollapsed?: () => void;
  onNavigate?: () => void;
  onToggleTheme: () => void;
  onLogout: () => void;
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

export default function Navigation({
  displayName,
  theme,
  collapsed = false,
  busy = false,
  connected = null,
  permissions,
  onToggleCollapsed,
  onNavigate,
  onToggleTheme,
  onLogout,
}: NavigationProps) {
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
                ? "正在确认连接"
                : connected
                  ? "本机已连接"
                  : "连接未确认"}
            </p>
          </>
        )}
      </div>

      <nav aria-label="主导航" className="flex-1 space-y-1 py-4">
        {navigationConfig
          .filter((item) => canViewPage(item, permissions))
          .filter((item) => item.enabled)
          .map(({ id, label, path }) => (
            <NavLink
              key={id}
              to={path}
              end
              title={collapsed ? label : undefined}
              aria-label={collapsed ? label : undefined}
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
              {!collapsed && <span>{label}</span>}
            </NavLink>
          ))}
      </nav>

      <div className="space-y-3 border-t border-border pt-4">
        {!collapsed && (
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{displayName}</p>
          </div>
        )}
        <div className={collapsed ? "space-y-2" : "flex items-center gap-2"}>
          <button
            type="button"
            aria-label={theme === "dark" ? "切换为浅色模式" : "切换为深色模式"}
            title={theme === "dark" ? "浅色模式" : "深色模式"}
            className="acs-btn-outline !bg-transparent h-11 w-11 px-0"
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
          <button
            type="button"
            aria-label="退出登录"
            title="退出登录"
            className="acs-btn-outline !bg-transparent h-11 w-11 px-0"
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
              aria-label={collapsed ? "展开导航栏" : "折叠导航栏"}
              title={collapsed ? "展开导航栏" : "折叠导航栏"}
              className="hidden h-11 w-11 items-center justify-center rounded-lg text-secondary hover:bg-muted hover:text-primary lg:inline-flex"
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
