import { useTranslation } from "react-i18next";
import { ApiError, getErrorText } from "../api/client";
import type { SearchHit, DoorSummary } from "../api/shellApi";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

type ShellMessage = { key: string } | Error | null;

type NavigationControls = {
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onNavigate: () => void;
};

type AppShellProps = {
  children: ReactNode;
  navigation: (controls: NavigationControls) => ReactNode;
  // breadcrumb?: string;
  breadcrumb?: readonly string[];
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
  const { t } = useTranslation();
  const [isMobileNavigationOpen, setIsMobileNavigationOpen] = useState(false);
  const [isDesktopNavigationCollapsed, setIsDesktopNavigationCollapsed] =
    useState(false);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [isSearchActive, setIsSearchActive] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searchMessage, setSearchMessage] = useState<ShellMessage>(null);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [alerts, setAlerts] = useState<DoorSummary[]>([]);
  const [alertsMessage, setAlertsMessage] = useState<ShellMessage>(null);
  const searchRequest = useRef<AbortController | null>(null);
  const alertRequest = useRef<AbortController | null>(null);
  const alertButtonRef = useRef<HTMLButtonElement>(null);
  const alertPanelRef = useRef<HTMLElement>(null);

  // 固定提示保存翻译 Key；API 错误保留完整对象，渲染时统一翻译。
  function renderMessage(message: ShellMessage) {
    if (!message) return "";

    return message instanceof Error ? getErrorText(t, message) : t(message.key);
  }

  function closeAlerts() {
    setAlertsOpen(false);
    alertRequest.current?.abort();
  }
  useEffect(
    () => () => {
      searchRequest.current?.abort();
      alertRequest.current?.abort();
    },
    [],
  );
  useEffect(() => {
    if (!alertsOpen) return;

    function handlePointerDown(event: PointerEvent) {
      const target = event.target;

      if (!(target instanceof Node)) return;

      if (
        alertPanelRef.current?.contains(target) ||
        alertButtonRef.current?.contains(target)
      ) {
        return;
      }

      closeAlerts();
    }

    document.addEventListener("pointerdown", handlePointerDown);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [alertsOpen]);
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
        // setAlertsOpen(false);
        closeAlerts();
        desktopSearchInputRef.current?.blur();
        mobileSearchInputRef.current?.blur();
      }
    }

    document.addEventListener("keydown", handleSearchShortcut);
    return () => document.removeEventListener("keydown", handleSearchShortcut);
  }, []);

  useEffect(() => {
    if (!isSearchActive) return;
    function handlePointerDown(event: PointerEvent) {
      if (!(event.target instanceof Element)) return;
      if (!event.target.closest('form[role="search"]'))
        setIsSearchActive(false);
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [isSearchActive]);

  async function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = searchQuery.trim();
    if (query.length < 2 || !onGlobalSearch) return;
    searchRequest.current?.abort();
    const controller = new AbortController();
    searchRequest.current = controller;
    setHits([]);
    setSearchMessage({ key: "shell.searching" });
    setIsSearchActive(true);
    try {
      const result = await onGlobalSearch(query, controller.signal);
      if (controller.signal.aborted) return;
      if (!Array.isArray(result)) {
        setSearchMessage({ key: "shell.invalidSearchResponse" });
        return;
      }
      setHits(result);
      setSearchMessage(result.length ? null : { key: "shell.noResults" });
    } catch (e) {
      if (controller.signal.aborted) return;
      if (e instanceof ApiError && e.status === 401) onUnauthorized?.();
      setSearchMessage(e instanceof Error ? e : { key: "shell.searchFailed" });
    }
  }
  async function toggleAlerts() {
    if (alertsOpen) {
      // setAlertsOpen(false);
      // alertRequest.current?.abort();
      closeAlerts();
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
    setAlertsMessage({ key: "shell.loadingDoorStatus" });
    try {
      const result = await onLoadDoorAlerts(controller.signal);
      if (controller.signal.aborted) return;
      if (!Array.isArray(result)) {
        setAlertsMessage({ key: "shell.invalidDoorResponse" });
        return;
      }
      const active = result.filter(
        (d) => d.alarm_level && d.alarm_level !== "NONE",
      );
      setAlerts(active);
      setAlertsMessage(active.length ? null : { key: "shell.noDoorAlerts" });
    } catch (e) {
      if (controller.signal.aborted) return;
      if (e instanceof ApiError && e.status === 401) onUnauthorized?.();
      setAlertsMessage(e instanceof Error ? e : { key: "shell.loadFailed" });
    }
  }

  const searchForm = (mobile: boolean) => (
    <form
      role="search"
      className="relative w-full"
      onSubmit={(event) => void submitSearch(event)}
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          setIsSearchActive(false);
      }}
    >
      <label
        className="sr-only"
        htmlFor={mobile ? "mobile-global-search" : "desktop-global-search"}
      >
        {t("shell.globalSearch")}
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
        type="text"
        role="searchbox"
        className="acs-control h-10 min-h-10 pl-9 pr-10"
        placeholder={t("shell.searchPlaceholder")}
        value={searchQuery}
        onFocus={() => setIsSearchActive(true)}
        onChange={(event) => {
          searchRequest.current?.abort();
          setSearchQuery(event.target.value);
          setHits([]);
          setSearchMessage(null);
          setIsSearchActive(true);
        }}
      />
      {searchQuery && (
        <button
          type="button"
          className="acs-icon-btn acs-close-btn absolute right-2 top-1/2 -translate-y-1/2"
          aria-label={t("shell.clearSearch")}
          onClick={() => {
            searchRequest.current?.abort();
            setSearchQuery("");
            setHits([]);
            setSearchMessage(null);

            (mobile
              ? mobileSearchInputRef
              : desktopSearchInputRef
            ).current?.focus();

            setIsSearchActive(true);
          }}
        >
          <svg
            viewBox="0 0 24 24"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </button>
      )}
      {/* <kbd className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-secondary">
        Ctrl K
      </kbd> */}
      {isSearchActive && (
        <div className="absolute inset-x-0 top-full z-40 mt-2 border border-border bg-surface p-3 text-sm text-secondary shadow-card">
          {renderMessage(searchMessage) ||
            (!hits.length &&
              (searchQuery.trim().length < 2
                ? t("shell.minSearchLength")
                : onGlobalSearch
                  ? t("shell.pressEnter")
                  : t("shell.loginToSearch")))}
          {hits.length > 0 && (
            <>
              <div className="flex items-center justify-between px-2 pb-2 text-xs text-secondary">
                <span>{t("shell.searchResults")}</span>
                <span>
                  {t("shell.searchResultCount", { count: hits.length })}
                </span>
              </div>
              <ul className="max-h-80 overflow-y-auto" tabIndex={0}>
                {hits.map((hit, i) => (
                  <li
                    key={`${hit.kind}-${hit.id}-${i}`}
                    className="flex items-center gap-3 px-2 py-2 hover:bg-muted"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-primary]">
                        {hit.title ?? hit.id ?? "—"}
                      </p>
                      <p className="break-words text-xs text-secondary">
                        {hit.kind === "USER" && hit.id && hit.subtitle
                          ? `${hit.id} · ${hit.subtitle}`
                          : (hit.subtitle ?? hit.id ?? "—")}
                      </p>
                    </div>
                    <span className="shrink-0 text-right text-xs text-secondary">
                      {hit.kind
                        ? t(`shell.searchKind.${hit.kind}`, {
                            defaultValue: hit.kind,
                          })
                        : "—"}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex items-center justify-end gap-2 border-t border-border pt-2 text-xs text-secondary">
                <kbd className="border border-border px-1">Esc</kbd>
                <span>{t("shell.closeSearch")}</span>
              </div>
            </>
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
            aria-label={t("shell.closeNavigation")}
            className="absolute inset-0 h-full w-full bg-primary/40"
            onClick={closeMobileNavigation}
          />
          <aside
            id="mobile-navigation"
            aria-label={t("shell.mobileNavigation")}
            aria-modal="true"
            role="dialog"
            className="relative h-dvh w-[min(20rem,85vw)] overflow-y-auto border-r border-border bg-surface shadow-card"
          >
            <button
              type="button"
              aria-label={t("shell.closeNavigation")}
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
              aria-label={t("shell.openNavigation")}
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

            {/* <div className="min-w-0 flex-1">
              {breadcrumb && (
                <nav
                  aria-label={t("shell.breadcrumb")}
                  className="truncate text-sm text-secondary"
                >
                  {breadcrumb}
                </nav>
              )}
            </div> */}
            <div className="min-w-0 flex-1">
              {!!breadcrumb?.length && (
                <nav aria-label={t("shell.breadcrumb")}>
                  <ol className="acs-breadcrumb">
                    {breadcrumb.map((label, index) => (
                      <li
                        key={`${index}-${label}`}
                        className="acs-breadcrumb-item"
                      >
                        {index > 0 && (
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="m9 18 6-6-6-6" />
                          </svg>
                        )}

                        <span
                          title={label}
                          aria-current={
                            index === breadcrumb.length - 1 ? "page" : undefined
                          }
                        >
                          {label}
                        </span>
                      </li>
                    ))}
                  </ol>
                </nav>
              )}
            </div>

            <div className="hidden w-full max-w-md flex-1 md:block">
              {searchForm(false)}
            </div>

            <button
              type="button"
              aria-label={t("shell.openSearch")}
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
                alertCount > 0
                  ? t("shell.unreadAlerts", { count: alertCount })
                  : t("shell.viewAlerts")
              }
              title={t("shell.alerts")}
              // className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center text-secondary hover:text-primary"
              className="acs-icon-btn relative"
              onClick={() => void toggleAlerts()}
              ref={alertButtonRef}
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
              ref={alertPanelRef}
              className="absolute right-4 top-full z-40 w-[min(19rem,90vw)] acs-panel p-3"
              aria-label={t("shell.currentDoorAlerts")}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  {alertsMessage && (
                    <p className="text-sm text-secondary">
                      {renderMessage(alertsMessage)}
                    </p>
                  )}

                  {alerts.length > 0 && (
                    <ul className="max-h-80 overflow-y-auto">
                      {alerts.map((door, i) => (
                        <li
                          key={door.door_id ?? i}
                          className="border-b border-border py-2 text-sm last:border-b-0"
                        >
                          {door.door_name ?? door.door_code ?? "—"} ·{" "}
                          {door.alarm_level}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <button
                  type="button"
                  // className="flex h-5 w-5 shrink-0 items-center justify-center text-secondary hover:text-primary"
                  className="acs-icon-btn acs-close-btn"
                  aria-label={t("shell.closeAlerts")}
                  // onClick={() => {
                  //   setAlertsOpen(false);
                  //   alertRequest.current?.abort();
                  // }}
                  onClick={closeAlerts}
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <path d="m6 6 12 12M18 6 6 18" />
                  </svg>
                </button>
              </div>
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
