import { ApiError } from "../api/client";
import type { SearchHit, DoorSummary } from "../api/shellApi";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

type NavigationControls = {
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onNavigate: () => void;
};

type AppShellProps = {
  children: ReactNode;
  navigation: (controls: NavigationControls) => ReactNode;
  breadcrumb?: string;
  headerActions?: ReactNode;
  siteLabel?: string;
  timezoneLabel?: string;
  alertCount?: number;
  onGlobalSearch?: (
    query: string,
    signal: AbortSignal,
  ) => Promise<SearchHit[] | null>;
  onLoadDoorAlerts?: (signal: AbortSignal) => Promise<DoorSummary[] | null>;
  onUnauthorized?: () => void;
  onOpenAlerts?: () => void;
};

export default function AppShell({
  children,
  navigation,
  breadcrumb,
  headerActions,
  // siteLabel = "本地站点",
  // timezoneLabel = "UTC+8",
  alertCount = 0,
  onGlobalSearch,
  onLoadDoorAlerts,
  onUnauthorized,
  onOpenAlerts,
}: AppShellProps) {
  const [isMobileNavigationOpen, setIsMobileNavigationOpen] = useState(false);
  const [isDesktopNavigationCollapsed, setIsDesktopNavigationCollapsed] =
    useState(false);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [isSearchActive, setIsSearchActive] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searchMessage, setSearchMessage] = useState("");
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [alerts, setAlerts] = useState<DoorSummary[]>([]);
  const [alertsMessage, setAlertsMessage] = useState("");
  const searchRequest = useRef<AbortController | null>(null);
  const alertRequest = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      searchRequest.current?.abort();
      alertRequest.current?.abort();
    },
    [],
  );
  const mobileNavigationButtonRef = useRef<HTMLButtonElement>(null);
  const desktopSearchInputRef = useRef<HTMLInputElement>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);

  function closeMobileNavigation() {
    setIsMobileNavigationOpen(false);
  }

  useEffect(() => {
    if (!isMobileNavigationOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") closeMobileNavigation();
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      mobileNavigationButtonRef.current?.focus();
    };
  }, [isMobileNavigationOpen]);

  useEffect(() => {
    function handleSearchShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (window.matchMedia("(min-width: 768px)").matches) {
          desktopSearchInputRef.current?.focus();
        } else {
          setIsMobileSearchOpen(true);
          window.requestAnimationFrame(() =>
            mobileSearchInputRef.current?.focus(),
          );
        }
        setIsSearchActive(true);
      }
      if (event.key === "Escape") {
        setIsMobileSearchOpen(false);
        setIsSearchActive(false);
        setAlertsOpen(false);
        desktopSearchInputRef.current?.blur();
        mobileSearchInputRef.current?.blur();
      }
    }

    document.addEventListener("keydown", handleSearchShortcut);
    return () => document.removeEventListener("keydown", handleSearchShortcut);
  }, []);

  async function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = searchQuery.trim();
    if (query.length < 2 || !onGlobalSearch) return;
    searchRequest.current?.abort();
    const controller = new AbortController();
    searchRequest.current = controller;
    setHits([]);
    setSearchMessage("正在搜索…");
    setIsSearchActive(true);
    try {
      const result = await onGlobalSearch(query, controller.signal);
      if (controller.signal.aborted) return;
      if (!Array.isArray(result)) throw new Error("搜索响应格式异常。");
      setHits(result);
      setSearchMessage(result.length ? "" : "未找到匹配结果。");
    } catch (e) {
      if (controller.signal.aborted) return;
      if (e instanceof ApiError && e.status === 401) onUnauthorized?.();
      setSearchMessage(e instanceof Error ? e.message : "搜索失败。");
    }
  }
  async function toggleAlerts() {
    if (alertsOpen) {
      setAlertsOpen(false);
      alertRequest.current?.abort();
      return;
    }
    if (onOpenAlerts) {
      onOpenAlerts();
      return;
    }
    if (!onLoadDoorAlerts) return;
    setAlertsOpen(true);
    alertRequest.current?.abort();
    const controller = new AbortController();
    alertRequest.current = controller;
    setAlerts([]);
    setAlertsMessage("正在读取门点状态…");
    try {
      const result = await onLoadDoorAlerts(controller.signal);
      if (controller.signal.aborted) return;
      if (!Array.isArray(result)) throw new Error("门点状态响应格式异常。");
      const active = result.filter(
        (d) => d.alarm_level && d.alarm_level !== "NONE",
      );
      setAlerts(active);
      setAlertsMessage(active.length ? "" : "当前无门点告警。");
    } catch (e) {
      if (controller.signal.aborted) return;
      if (e instanceof ApiError && e.status === 401) onUnauthorized?.();
      setAlertsMessage(e instanceof Error ? e.message : "读取失败。");
    }
  }

  const searchForm = (mobile: boolean) => (
    <form
      role="search"
      className="relative w-full"
      onSubmit={(event) => void submitSearch(event)}
    >
      <label
        className="sr-only"
        htmlFor={mobile ? "mobile-global-search" : "desktop-global-search"}
      >
        全局搜索
      </label>
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-secondary"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-4-4" />
      </svg>
      <input
        id={mobile ? "mobile-global-search" : "desktop-global-search"}
        ref={mobile ? mobileSearchInputRef : desktopSearchInputRef}
        type="search"
        className="acs-control h-10 min-h-10 pl-9 pr-16"
        placeholder="搜索人员、MAC、门点"
        value={searchQuery}
        onFocus={() => setIsSearchActive(true)}
        onBlur={() => setIsSearchActive(false)}
        onChange={(event) => {
          searchRequest.current?.abort();
          setSearchQuery(event.target.value);
          setHits([]);
          setSearchMessage("");
          setIsSearchActive(true);
        }}
      />
      {/* <kbd className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-secondary">
        Ctrl K
      </kbd> */}
      {isSearchActive && (
        <div className="absolute inset-x-0 top-full z-40 mt-2 border border-border bg-surface p-3 text-sm text-secondary shadow-card">
          {searchMessage ||
            (!hits.length &&
              (searchQuery.trim().length < 2
                ? "请输入至少两个字符。"
                : onGlobalSearch
                  ? "按 Enter 搜索"
                  : "请登录后搜索。"))}
          {hits.length > 0 && (
            <ul className="max-h-80 overflow-y-auto">
              {hits.map((hit, i) => (
                <li
                  key={`${hit.kind}-${hit.id}-${i}`}
                  className="border-b border-border py-2"
                >
                  <p className="text-primary">{hit.title ?? hit.id ?? "—"}</p>
                  <p className="text-xs">
                    {hit.kind} · {hit.subtitle ?? hit.id ?? "—"}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </form>
  );

  return (
    <div
      className={`min-h-dvh bg-app text-primary lg:grid ${
        isDesktopNavigationCollapsed
          ? "lg:grid-cols-[4rem_minmax(0,1fr)]"
          : "lg:grid-cols-[15rem_minmax(0,1fr)]"
      }`}
    >
      <aside className="hidden min-h-dvh border-r border-border bg-surface lg:block">
        <div className="sticky top-0 h-dvh overflow-y-auto">
          {navigation({
            collapsed: isDesktopNavigationCollapsed,
            onToggleCollapsed: () =>
              setIsDesktopNavigationCollapsed((collapsed) => !collapsed),
            onNavigate: () => undefined,
          })}
        </div>
      </aside>

      {isMobileNavigationOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="关闭导航菜单"
            className="absolute inset-0 h-full w-full bg-primary/40"
            onClick={closeMobileNavigation}
          />
          <aside
            id="mobile-navigation"
            aria-label="移动端导航"
            aria-modal="true"
            role="dialog"
            className="relative h-dvh w-[min(20rem,85vw)] overflow-y-auto border-r border-border bg-surface shadow-card"
          >
            <button
              type="button"
              aria-label="关闭导航菜单"
              className="absolute right-2 top-2 z-10 inline-flex h-11 w-11 items-center justify-center bg-transparent p-0 text-secondary hover:text-primary"
              onClick={closeMobileNavigation}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              >
                <path d="m6 6 12 12M18 6 6 18" />
              </svg>
            </button>
            {navigation({
              collapsed: false,
              onToggleCollapsed: () => undefined,
              onNavigate: closeMobileNavigation,
            })}
          </aside>
        </div>
      )}

      <div className="min-w-0">
        <header className="sticky top-0 z-30 border-b border-border bg-surface">
          <div className="flex min-h-14 items-center gap-3 px-4 sm:px-6">
            <button
              ref={mobileNavigationButtonRef}
              type="button"
              aria-label="打开导航菜单"
              aria-controls="mobile-navigation"
              aria-expanded={isMobileNavigationOpen}
              className="acs-btn-outline h-11 w-11 shrink-0 px-0 lg:hidden"
              onClick={() => setIsMobileNavigationOpen(true)}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              >
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
            </button>

            <div className="min-w-0 flex-1">
              {breadcrumb && (
                <nav
                  aria-label="面包屑"
                  className="truncate text-sm text-secondary"
                >
                  {breadcrumb}
                </nav>
              )}
            </div>

            <div className="hidden w-full max-w-md flex-1 md:block">
              {searchForm(false)}
            </div>

            <button
              type="button"
              aria-label="打开全局搜索"
              aria-expanded={isMobileSearchOpen}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center text-secondary hover:text-primary md:hidden"
              onClick={() => {
                setIsMobileSearchOpen((open) => !open);
                window.requestAnimationFrame(() =>
                  mobileSearchInputRef.current?.focus(),
                );
              }}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-4-4" />
              </svg>
            </button>

            {/* <div className="hidden shrink-0 items-center gap-2 xl:flex">
              <span className="text-sm font-medium">{siteLabel}</span>
              <span className="text-xs text-secondary">{timezoneLabel}</span>
            </div> */}

            <button
              type="button"
              aria-label={
                alertCount > 0 ? `查看 ${alertCount} 条未读告警` : "查看告警"
              }
              title="告警"
              className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center text-secondary hover:text-primary"
              onClick={() => void toggleAlerts()}
              disabled={!onOpenAlerts && !onLoadDoorAlerts}
              aria-expanded={alertsOpen}
            >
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
                <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
              </svg>
              {alertCount > 0 && (
                <span className="absolute right-1 top-1 min-w-4 rounded-full bg-danger px-1 text-center text-xs text-on-brand">
                  {alertCount > 99 ? "99+" : alertCount}
                </span>
              )}
            </button>

            {headerActions && (
              <div className="flex shrink-0 items-center gap-2">
                {headerActions}
              </div>
            )}
          </div>
          {alertsOpen && (
            <section
              className="absolute right-4 top-full z-40 w-[min(24rem,90vw)] acs-panel p-4"
              aria-label="当前门点告警"
            >
              <h2 className="font-semibold">当前门点告警</h2>
              <p className="text-sm text-secondary">{alertsMessage}</p>
              <ul className="max-h-80 overflow-y-auto">
                {alerts.map((door, i) => (
                  <li
                    key={door.door_id ?? i}
                    className="border-b border-border py-2 text-sm"
                  >
                    {door.door_name ?? door.door_code ?? "—"} ·{" "}
                    {door.alarm_level}
                  </li>
                ))}
              </ul>
              <button
                className="acs-btn-outline"
                onClick={() => {
                  setAlertsOpen(false);
                  alertRequest.current?.abort();
                }}
              >
                关闭
              </button>
            </section>
          )}
          {isMobileSearchOpen && (
            <div className="border-t border-border px-4 py-3 md:hidden">
              {searchForm(true)}
            </div>
          )}
        </header>

        <main className="mx-auto w-full max-w-screen-2xl p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
