import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { ApiError, getErrorText } from "../api/client";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from "react";
import { getDoorSummary, type DoorSummary } from "../api/shellApi";
import { listDoors, type Door } from "../api/deviceApi";
import {
  connectLiveEvents,
  listEvents,
  doorAction,
  type DoorAction,
  // isMonitorPreviewEnabled, // 【暂停登录】不再依赖 Preview。
  type AccessEvent,
  type EventQuery,
  type LiveEvent,
} from "../api/monitorApi";
import Pagination from "../layouts/Pagination";

type Props = {
  token?: string;
  permissions?: string[];
  onUnauthorized?: () => void;
  onBreadcrumbChange?: (label: string) => void;
};
const statuses = {
  ONLINE: "devices.status.ONLINE",
  OFFLINE: "devices.status.OFFLINE",
  ALARM: "devices.status.ALARM",
  MAINTENANCE: "devices.status.MAINTENANCE",
};
const locks = {
  CLOSED: "monitor.locks.CLOSED",
  OPEN: "monitor.locks.OPEN",
  HOLD_OPEN: "monitor.locks.HOLD_OPEN",
  LOCKDOWN: "monitor.locks.LOCKDOWN",
};
const modes = {
  NORMAL: "monitor.modes.NORMAL",
  HOLD_OPEN: "monitor.modes.HOLD_OPEN",
  FIRE_RELEASE: "monitor.modes.FIRE_RELEASE",
  LOCKDOWN: "monitor.modes.LOCKDOWN",
};
const actions = {
  REMOTE_UNLOCK: "monitor.actions.REMOTE_UNLOCK",
  HOLD_OPEN: "monitor.actions.HOLD_OPEN",
  LOCKDOWN: "monitor.actions.LOCKDOWN",
  RELEASE_HOLD: "monitor.actions.RELEASE_HOLD",
} satisfies Record<DoorAction, string>;
const actionIcons = {
  REMOTE_UNLOCK: "M7 11V7a5 5 0 0 1 9-3 M5 11h14v10H5z M12 15v2",
  HOLD_OPEN: "M3 21h18 M6 21V3h12v18 M6 3l9 3v15 M12 12h.01",
  LOCKDOWN: "M7 11V7a5 5 0 0 1 10 0v4 M5 11h14v10H5z M12 15v2",
  RELEASE_HOLD: "M3 12a9 9 0 1 1 3 6.7 M3 4v8h8",
} satisfies Record<DoorAction, string>;
const credentials = {
  FACE: "monitor.credentials.FACE",
  CARD: "monitor.credentials.CARD",
  LICENSE_PLATE: "monitor.credentials.LICENSE_PLATE",
  DYNAMIC_QR: "monitor.credentials.DYNAMIC_QR",
  STANDALONE_PIN: "monitor.credentials.STANDALONE_PIN",
  MFA_PIN: "monitor.credentials.MFA_PIN",
};
const results = {
  GRANTED: "monitor.result.granted",
  DENIED_NO_PRIVILEGE: "monitor.result.denied",
  DENIED_FAKE_FACE: "monitor.result.denied",
  DENIED_BLACKLIST: "monitor.result.denied",
};
const denialReasons = {
  GRANTED: "",
  DENIED_NO_PRIVILEGE: "monitor.denialReasons.DENIED_NO_PRIVILEGE",
  DENIED_FAKE_FACE: "monitor.denialReasons.DENIED_FAKE_FACE",
  DENIED_BLACKLIST: "monitor.denialReasons.DENIED_BLACKLIST",
};
const connections = {
  connecting: "monitor.connections.connecting",
  connected: "monitor.connections.connected",
  retrying: "monitor.connections.retrying",
  disconnected: "monitor.connections.disconnected",
};
function label<T extends string>(
  t: TFunction,
  map: Record<T, string>,
  value?: T | null,
) {
  const key: string =
    value && Object.prototype.hasOwnProperty.call(map, value)
      ? map[value]
      : "monitor.unknown";

  return t(key || "monitor.unknown");
}

function renderMessage(t: TFunction, message: string | Error) {
  return typeof message === "string"
    ? message
      ? t(message)
      : ""
    : getErrorText(t, message);
}
function time(value: string | null | undefined, locale: string) {
  return value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString(locale)
    : "—";
}
function statusColor(status?: DoorSummary["status"]) {
  return status === "ONLINE"
    ? "text-success"
    : status === "ALARM"
      ? "text-danger"
      : "text-secondary";
}
function mergeEvents(...lists: AccessEvent[][]) {
  const items = new Map<string, AccessEvent>();
  for (const event of lists.flat()) {
    if (
      event?.event_uuid &&
      event.timestamp &&
      Number.isFinite(Date.parse(event.timestamp))
    ) {
      items.set(event.event_uuid, event);
    }
  }
  return [...items.values()]
    .sort((a, b) => Date.parse(b.timestamp!) - Date.parse(a.timestamp!))
    .slice(0, 50);
}
function mergeDoors(items: DoorSummary[], updates: DoorSummary[]) {
  const doors = new Map(
    items
      .filter((d) => Number.isInteger(d?.door_id))
      .map((d) => [d.door_id!, d]),
  );
  for (const update of updates) {
    if (Number.isInteger(update?.door_id)) {
      doors.set(update.door_id!, { ...doors.get(update.door_id!), ...update });
    }
  }
  return [...doors.values()];
}

function DetailDrawer({
  children,
  close,
  title,
  busy = false,
}: {
  children: ReactNode;
  close: () => void;
  title?: string;
  busy?: boolean;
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
      aria-label={title ?? t("devices.doorDetail")}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div className="flex h-full justify-end">
        <section className="acs-drawer">
          <header className="acs-drawer-header">
            <h2 className="acs-title">{title ?? t("devices.doorDetail")}</h2>
            <button
              type="button"
              className="acs-icon-btn acs-close-btn"
              aria-label={t("monitor.closeDoorDetail")}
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

// 【暂停登录】原认证范围重置、权限判断及会话失效回调。
// export default function MonitorDashboard(props: Props) {
//   const scope = JSON.stringify([
//     props.token,
//     props.preview,
//     [...(props.permissions ?? [])].sort(),
//   ]);
//   return <MonitorContent key={scope} {...props} />;
// }
//
// function MonitorContent({
//   token,
//   preview = false,
//   permissions = [],
//   onUnauthorized: handleUnauthorized,
// }: Props) {
//   // 仅本地开发预览允许无 Token 调用真实接口，与 Users 页面一致。
//   const previewAdmin = !token && preview && isMonitorPreviewEnabled();
//   const canRead =
//     previewAdmin ||
//     Boolean(
//       token &&
//       permissions.some((p) => p === "MONITOR_VIEW" || p === "ALL_PERMISSIONS"),
//     );
//   const onUnauthorized = token ? handleUnauthorized : undefined;

// 【Demo】直接展示中控页面，真实请求由 Go 后端授权。
const pageTabs = [
  ["live", "monitor.liveMonitoring"],
  ["history", "monitor.history.title"],
] as const;

type MonitorTab = (typeof pageTabs)[number][0];

export default function MonitorDashboard({
  token,
  permissions = [],
  onUnauthorized,
  onBreadcrumbChange,
}: Props = {}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<MonitorTab>("live");

  useLayoutEffect(() => {
    onBreadcrumbChange?.(t(pageTabs.find(([id]) => id === tab)![1]));
  }, [tab, t, onBreadcrumbChange]);

  const tabs = pageTabs.map(([id, label]) => (
    <button
      key={id}
      type="button"
      aria-pressed={tab === id}
      className={`acs-tab ${tab === id ? "acs-tab-active" : ""}`}
      onClick={() => setTab(id)}
    >
      {t(label)}
    </button>
  ));

  return tab === "live" ? (
    <LiveMonitor
      tabs={tabs}
      token={token}
      permissions={permissions}
      onUnauthorized={onUnauthorized}
    />
  ) : (
    <EventHistory
      tabs={tabs}
      token={token}
      permissions={permissions}
      onUnauthorized={onUnauthorized}
    />
  );
}

function LiveMonitor({
  tabs,
  token,
  permissions = [],
  onUnauthorized,
}: Props & { tabs: ReactNode }) {
  const { t, i18n } = useTranslation();
  const has = (permission: string) =>
    permissions.includes("ALL_PERMISSIONS") || permissions.includes(permission);
  const canRead = Boolean(token && has("MONITOR_VIEW"));
  const canReadEvents = Boolean(token && has("EVENT_READ"));
  const canAction = (action: DoorAction) =>
    canRead &&
    has(
      action === "REMOTE_UNLOCK" ? "DOOR_REMOTE_UNLOCK" : "DOOR_MODE_CONTROL",
    );
  const locale = i18n.resolvedLanguage || i18n.language;
  const [doors, setDoors] = useState<DoorSummary[]>([]);
  const [events, setEvents] = useState<AccessEvent[]>([]);
  const [keyword, setKeyword] = useState("");
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [action, setAction] = useState<DoorAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | Error>("");
  const actionLock = useRef(false);
  const refreshRef = useRef<(() => void) | null>(null);
  const [connection, setConnection] =
    useState<keyof typeof connections>("disconnected");
  const [loading, setLoading] = useState(false);
  const [doorError, setDoorError] = useState<string | Error>("");
  const [eventError, setEventError] = useState<string | Error>("");
  const [scrollTop, setScrollTop] = useState(0);

  useEffect(() => {
    // 【暂停登录】原页面读取条件及 Token。
    if (!canRead || !token) return;
    const auth = token;
    let stopped = false;
    let socket: WebSocket | undefined;
    let retry: number | undefined;
    let heartbeat: number | undefined;
    let attempt = 0;
    let request: AbortController | undefined;
    let bufferedDoors: DoorSummary[] | null = null;
    let bufferedEvents: AccessEvent[] | null = null;
    let lastPong = 0;
    const stop = () => {
      stopped = true;
      request?.abort();
      window.clearTimeout(retry);
      window.clearInterval(heartbeat);
      socket?.close();
    };
    // 【暂停登录】不再触发登录会话失效；请求错误沿用下方错误展示。
    const unauthorized = (error: unknown) => {
      if (!auth || !(error instanceof ApiError) || error.status !== 401)
        return false;
      stop();
      setConnection("disconnected");
      onUnauthorized?.();
      return true;
    };
    async function refresh() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      bufferedDoors = [];
      bufferedEvents = [];
      setLoading(true);
      const [doorResult, eventResult] = await Promise.allSettled([
        getDoorSummary(auth, controller.signal),
        // listEvents(auth, controller.signal),
        canReadEvents
          ? listEvents(auth, controller.signal)
          : Promise.resolve(null),
        // getDoorSummary(undefined, controller.signal),
        // listEvents(undefined, controller.signal),
      ]);
      if (stopped || controller.signal.aborted) return;
      // 【暂停登录】401/403 继续由原有错误展示处理。
      if (doorResult.status === "rejected" && unauthorized(doorResult.reason))
        return;
      if (eventResult.status === "rejected" && unauthorized(eventResult.reason))
        return;
      const doorUpdates = bufferedDoors ?? [];
      const eventUpdates = bufferedEvents ?? [];
      bufferedDoors = null;
      bufferedEvents = null;
      if (
        doorResult.status === "fulfilled" &&
        Array.isArray(doorResult.value)
      ) {
        setDoors(mergeDoors(doorResult.value, doorUpdates));
        setDoorError("");
      } else {
        setDoorError(
          doorResult.status === "rejected" && doorResult.reason instanceof Error
            ? doorResult.reason
            : "monitor.invalidDoorSummary",
        );
      }
      if (!canReadEvents) {
        setEvents([]);
        setEventError("api.forbidden");
      } else if (
        eventResult.status === "fulfilled" &&
        Array.isArray(eventResult.value?.items)
      ) {
        const items = eventResult.value.items;
        setEvents((previous) => mergeEvents(previous, items, eventUpdates));
        setEventError("");
      } else {
        setEventError(
          eventResult.status === "rejected" &&
            eventResult.reason instanceof Error
            ? eventResult.reason
            : "monitor.invalidEvents",
        );
      }
      setLoading(false);
    }
    function reconnect() {
      if (stopped) return;
      window.clearInterval(heartbeat);
      setConnection("retrying");
      retry = window.setTimeout(
        connect,
        Math.min(1000 * 2 ** attempt++, 30000),
      );
    }
    function connect() {
      if (stopped) return;
      setConnection(attempt ? "retrying" : "connecting");
      let ws: WebSocket;
      try {
        // ws = connectLiveEvents(auth);
        ws = connectLiveEvents(auth, canReadEvents ? "events,doors" : "doors");
      } catch {
        reconnect();
        return;
      }
      socket = ws;
      ws.onopen = () => {
        if (stopped) return;
        attempt = 0;
        lastPong = Date.now();
        setConnection("connected");
        // 首次连接及重连均校准；初始化期间的 WS 消息会合并到 REST 结果。
        void refresh();
        heartbeat = window.setInterval(() => {
          if (ws.readyState !== WebSocket.OPEN) return;

          if (Date.now() - lastPong >= 90000) {
            console.warn("WebSocket heartbeat timeout");
            ws.close(4000, "PONG timeout");
          } else {
            ws.send(JSON.stringify({ type: "PING" }));
          }
        }, 30000);
      };
      ws.onmessage = ({ data }) => {
        if (stopped || typeof data !== "string") return;
        let message: LiveEvent;
        try {
          message = JSON.parse(data);
        } catch {
          return;
        }
        if (!message || typeof message !== "object") return;
        if (message.type === "PONG") lastPong = Date.now();
        else if (canReadEvents && message.type === "EVENT" && message.payload) {
          const event = message.payload as AccessEvent;
          if (
            !event.event_uuid ||
            !event.timestamp ||
            !Number.isFinite(Date.parse(event.timestamp))
          )
            return;
          if (bufferedEvents)
            bufferedEvents = mergeEvents(bufferedEvents, [event]);
          setEvents((previous) => mergeEvents(previous, [event]));
        } else if (message.type === "DOOR_STATE" && message.payload) {
          const door = message.payload as DoorSummary;
          if (!Number.isInteger(door.door_id)) return;
          if (bufferedDoors) bufferedDoors = mergeDoors(bufferedDoors, [door]);
          setDoors((previous) => mergeDoors(previous, [door]));
        }
      };
      ws.onerror = (error) => {
        if (stopped) return;
        console.error("WebSocket connection error:", error);
      };
      ws.onclose = (event) => {
        if (stopped) return;
        console.warn(
          `WebSocket closed, code=${event.code}, reason=${event.reason}`,
        );
        reconnect();
      };
    }
    refreshRef.current = () => void refresh();
    void refresh();
    connect();
    return () => {
      refreshRef.current = null;
      stop();
    };
  }, [token, canRead, canReadEvents, onUnauthorized]);
  // }, []);

  const filtered = doors.filter(
    (door) =>
      (!status || door.status === status) &&
      `${door.door_name ?? ""} ${door.door_code ?? ""}`
        .toLowerCase()
        .includes(keyword.trim().toLowerCase()),
  );
  const detail = doors.find((door) => door.door_id === selected);
  // 固定行高的轻量虚拟滚动，仅渲染可见区域及少量缓冲行。
  const rowHeight = 72;
  const viewportHeight = rowHeight * 8;
  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - 2);
  const last = Math.min(
    events.length,
    Math.ceil((scrollTop + viewportHeight) / rowHeight) + 2,
  );
  const stale = connection !== "connected" || loading || Boolean(doorError);

  function openDoor(doorId: number, nextAction: DoorAction | null = null) {
    setSelected(doorId);
    setAction(nextAction);
    setActionError("");
  }

  function closeDrawer() {
    if (actionLock.current) return;
    setSelected(null);
    setAction(null);
    setActionError("");
  }

  async function submitAction(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (
      detail?.door_id == null ||
      !action ||
      !token ||
      !canAction(action) ||
      actionLock.current ||
      stale ||
      detail.status !== "ONLINE"
    )
      return;

    const form = new FormData(e.currentTarget);
    const reason = String(form.get("reason") ?? "").trim();
    if (!reason) {
      setActionError("monitor.reasonRequired");
      return;
    }
    const duration = Number(form.get("duration")) * 1000;
    if (
      action === "REMOTE_UNLOCK" &&
      (!Number.isInteger(duration) || duration < 500 || duration > 30000)
    ) {
      setActionError("monitor.invalidDuration");
      return;
    }

    actionLock.current = true;
    setBusy(true);
    setActionError("");
    try {
      await doorAction(token, detail.door_id, {
        action,
        reason,
        duration_ms: action === "REMOTE_UNLOCK" ? duration : 3000,
      });
      setSelected(null);
      setAction(null);
      refreshRef.current?.();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        onUnauthorized?.();
        return;
      }
      setActionError(e instanceof Error ? e : "monitor.actionFailed");
    } finally {
      actionLock.current = false;
      setBusy(false);
    }
  }

  return (
    <section
      aria-label={t("navigation.monitor")}
      className="acs-panel acs-page"
    >
      <div className="acs-panel-header acs-panel-header-tabs">
        {tabs}
        <div className="ml-auto flex items-center gap-2">
          <span
            role="status"
            className={`acs-status text-sm ${connection === "connected" ? "text-success" : "text-secondary"}`}
          >
            {t(connections[connection])}
          </span>
          {/* <button
            type="button"
            className="acs-refresh-btn"
            title={t("devices.refresh")}
            aria-label={t("devices.refresh")}
            disabled={!canRead || loading} // 【暂停登录】仅加载期间禁用。
            // disabled={loading}
            onClick={() => refreshRef.current?.()}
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
          </button> */}
        </div>
      </div>
      {/* 【暂停登录】保留原未登录提示。
      {!canRead ? (
        <p className="py-5 text-secondary">请登录并取得实时中控查看权限。</p>
      ) : (
      */}
      <>
        <div className="grid grid-cols-2 gap-3 py-4 sm:grid-cols-5">
          {[["", "monitor.all"], ...Object.entries(statuses)].map(
            ([key, name]) => (
              <button
                type="button"
                key={key}
                aria-pressed={status === key}
                onClick={() => setStatus(key)}
                className={`acs-notice text-left ${status === key ? "border-accent" : ""}`}
              >
                <span className="text-sm text-secondary">{t(name)}</span>
                <span className="block text-2xl font-semibold">
                  {doorError && !doors.length
                    ? "—"
                    : doors.filter((door) => !key || door.status === key)
                        .length}
                </span>
              </button>
            ),
          )}
        </div>
        <div className="grid gap-4 xl:grid-cols-2">
          <div className="acs-notice min-w-0 !bg-surface">
            <h2 className="font-semibold">{t("monitor.doorMonitoring")}</h2>
            <form
              className="acs-filter-bar !grid-cols-1 sm:!grid-cols-2"
              onSubmit={(e) => e.preventDefault()}
            >
              <input
                className="acs-control"
                aria-label={t("monitor.searchDoor")}
                placeholder={t("monitor.searchDoor")}
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
              <select
                className="acs-control"
                aria-label={t("devices.doorStatus")}
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">{t("devices.allStatuses")}</option>
                {Object.entries(statuses).map(([key, name]) => (
                  <option key={key} value={key}>
                    {t(name)}
                  </option>
                ))}
              </select>
            </form>
            {doorError && (
              <p role="alert" className="acs-alert-danger">
                {renderMessage(t, doorError)}
              </p>
            )}
            {stale && doors.length > 0 && (
              <p className="mb-2 text-sm text-secondary">
                {t("monitor.stale")}
              </p>
            )}
            {!filtered.length && (
              <p className="py-5 text-center text-sm text-secondary">
                {loading
                  ? t("monitor.loading")
                  : doorError
                    ? t("monitor.doorLoadFailed")
                    : t("devices.noDoors")}
              </p>
            )}
            <div className="grid max-h-[512px] gap-3 overflow-y-auto sm:grid-cols-2">
              {filtered.map((door) => (
                <article
                  key={door.door_id}
                  className="acs-notice min-w-0 cursor-pointer text-left hover:border-accent"
                  onClick={() => {
                    if (door.door_id != null) openDoor(door.door_id);
                  }}
                >
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-2 text-left"
                    disabled={door.door_id == null}
                  >
                    <span className="font-semibold break-all">
                      {door.door_name ?? "—"}
                    </span>
                    <span
                      className={`acs-status text-xs ${statusColor(door.status)}`}
                    >
                      {label(t, statuses, door.status)}
                    </span>
                  </button>
                  <div className="my-1 flex items-center justify-between gap-2">
                    <p className="min-w-0 break-all text-xs text-secondary">
                      {door.door_code ?? "—"}
                    </p>
                    <div
                      className="flex shrink-0 items-center gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {(Object.keys(actions) as DoorAction[]).map((key) => (
                        <button
                          key={key}
                          type="button"
                          className="acs-icon-btn !h-6 !w-6"
                          title={t(actions[key])}
                          aria-label={t(actions[key])}
                          disabled={
                            !canAction(key) ||
                            door.door_id == null ||
                            stale ||
                            door.status !== "ONLINE" ||
                            busy
                          }
                          onClick={() => openDoor(door.door_id!, key)}
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.7"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                            className="!h-4 !w-4"
                          >
                            <path d={actionIcons[key]} />
                          </svg>
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className="text-sm">
                    {t("monitor.lockLabel")}
                    {door.status === "OFFLINE" || stale
                      ? t("monitor.unknown")
                      : label(t, locks, door.lock_state)}
                  </p>
                  <p className="text-sm">
                    {t("monitor.modeLabel")}
                    {label(t, modes, door.lock_mode)}
                  </p>
                  <p
                    className={`text-sm ${door.alarm_level && door.alarm_level !== "NONE" && !stale ? "text-danger" : "text-secondary"}`}
                  >
                    {t("monitor.alarmLabel")}
                    {stale || door.status === "OFFLINE"
                      ? t("monitor.unknown")
                      : door.alarm_level === "NONE"
                        ? t("monitor.none")
                        : (door.alarm_level ?? t("monitor.unknown"))}
                  </p>
                  <p className="mt-2 text-xs text-secondary">
                    {t("monitor.lastAccessText", {
                      time: time(door.last_event_at, locale),
                    })}
                  </p>
                  {door.zone_current_count != null && (
                    <p className="text-xs text-secondary">
                      {t("monitor.occupancyText", {
                        count: door.zone_current_count,
                      })}
                    </p>
                  )}
                </article>
              ))}
            </div>
          </div>
          <div className="acs-notice min-w-0 !bg-surface">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="font-semibold">{t("monitor.liveEvents")}</h2>
              <span className="text-xs text-secondary">
                {t("monitor.latestEvents", { count: events.length })}
              </span>
            </div>
            {eventError && (
              <p role="alert" className="acs-alert-danger">
                {renderMessage(t, eventError)}
              </p>
            )}
            {!events.length && (
              <p className="py-5 text-center text-sm text-secondary">
                {loading
                  ? t("monitor.loading")
                  : eventError
                    ? t("monitor.eventLoadFailed")
                    : t("monitor.noEvents")}
              </p>
            )}
            <div
              className="overflow-y-auto"
              style={{ height: viewportHeight }}
              onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
            >
              <div
                className="relative"
                style={{ height: events.length * rowHeight }}
              >
                {events.slice(first, last).map((event, i) => (
                  <article
                    key={event.event_uuid}
                    className="absolute inset-x-0 flex items-center gap-2 overflow-hidden border-b border-border px-2 py-2 text-sm sm:gap-3"
                    style={{
                      top: (first + i) * rowHeight,
                      height: rowHeight,
                    }}
                  >
                    <div
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-muted text-center text-xs text-secondary"
                      title={
                        event.snapshot_path
                          ? t("monitor.imagePending")
                          : t("monitor.noPhoto")
                      }
                      role="img"
                      aria-label={
                        event.snapshot_path
                          ? t("monitor.imagePending")
                          : t("monitor.noPhoto")
                      }
                    >
                      {event.snapshot_path ? (
                        <span>{t("monitor.imagePending")}</span>
                      ) : (
                        <svg
                          viewBox="0 0 24 24"
                          className="h-6 w-6"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <circle cx="12" cy="8" r="3.5" />
                          <path d="M5 21v-2a7 7 0 0 1 14 0v2" />
                        </svg>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p
                        className="truncate font-normal"
                        title={event.user_id ?? t("monitor.unknownUser")}
                      >
                        {event.user_id ?? t("monitor.unknownUser")}
                      </p>
                      <p
                        className="truncate text-xs text-secondary"
                        title={`${event.door_name ?? "—"} · ${label(t, credentials, event.cred_type)}`}
                      >
                        {event.door_name ?? "—"} ·{" "}
                        {label(t, credentials, event.cred_type)}
                      </p>
                      {(event.error_code ||
                        (event.verify_result &&
                          event.verify_result !== "GRANTED")) && (
                        <p
                          className="truncate text-xs text-danger"
                          title={event.error_code ?? undefined}
                        >
                          {event.verify_result &&
                          event.verify_result !== "GRANTED"
                            ? denialReasons[event.verify_result]
                              ? t(denialReasons[event.verify_result])
                              : event.error_code
                            : event.error_code}
                        </p>
                      )}
                    </div>
                    <div className="flex w-[180px] shrink-0 items-center justify-end gap-3 text-xs text-secondary">
                      <time
                        className="whitespace-nowrap tabular-nums"
                        dateTime={event.timestamp ?? undefined}
                        title={time(event.timestamp, locale)}
                      >
                        {time(event.timestamp, locale)}
                      </time>
                      <span className="flex items-center gap-1 whitespace-nowrap">
                        {(event.direction === "IN" ||
                          event.direction === "OUT") && (
                          <svg
                            viewBox="0 0 24 24"
                            className="h-4 w-4"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M12 3H5v18h7" />
                            <path
                              d={
                                event.direction === "IN"
                                  ? "M21 12H9m5-5-5 5 5 5"
                                  : "M9 12h12m-5-5 5 5-5 5"
                              }
                            />
                          </svg>
                        )}
                        {event.direction === "IN"
                          ? t("monitor.directionIn")
                          : event.direction === "OUT"
                            ? t("monitor.directionOut")
                            : t("monitor.unknownDirection")}
                      </span>
                    </div>
                    <span
                      className={`w-8 shrink-0 text-right text-sm font-normal ${event.verify_result === "GRANTED" ? "text-success" : event.verify_result && event.verify_result in results ? "text-danger" : "text-secondary"}`}
                    >
                      {label(t, results, event.verify_result)}
                    </span>
                  </article>
                ))}
              </div>
            </div>
          </div>
        </div>
        {detail && (
          <DetailDrawer
            close={closeDrawer}
            title={action ? t(actions[action]) : undefined}
            busy={busy}
          >
            <dl className="acs-detail-grid">
              {(
                [
                  ["devices.doorName", detail.door_name],
                  ["devices.doorCode", detail.door_code],
                  ["devices.deviceMac", detail.device_mac],
                  ["devices.deviceStatus", label(t, statuses, detail.status)],
                  [
                    "monitor.lockState",
                    stale || detail.status === "OFFLINE"
                      ? t("monitor.unknown")
                      : label(t, locks, detail.lock_state),
                  ],
                  ["monitor.controlMode", label(t, modes, detail.lock_mode)],
                  ["monitor.lastAccess", time(detail.last_event_at, locale)],
                  ["monitor.lastAccessUser", detail.last_event_user],
                ] as [string, unknown][]
              ).map(([name, value]) => (
                <div key={name}>
                  <dt>{t(name)}</dt>
                  <dd>{value == null || value === "" ? "—" : String(value)}</dd>
                </div>
              ))}
            </dl>
            {action && (
              <form className="acs-form mt-4" onSubmit={submitAction}>
                <fieldset disabled={busy} className="space-y-3">
                  {action === "REMOTE_UNLOCK" && (
                    <label className="acs-label">
                      {t("monitor.actionDuration")}
                      <input
                        className="acs-control"
                        type="number"
                        name="duration"
                        min={0.5}
                        max={30}
                        step={0.001}
                        defaultValue={3}
                        required
                      />
                    </label>
                  )}
                  <label className="acs-label">
                    {t("monitor.actionReason")}{" "}
                    <span className="text-danger">*</span>
                    <textarea
                      className="acs-control !h-24"
                      name="reason"
                      rows={3}
                      required
                    />
                  </label>
                </fieldset>
                {actionError && (
                  <p role="alert" className="acs-alert-danger">
                    {renderMessage(t, actionError)}
                  </p>
                )}
                <button
                  type="submit"
                  className="acs-btn-primary w-full"
                  disabled={
                    !canAction(action) ||
                    busy ||
                    stale ||
                    detail.status !== "ONLINE"
                  }
                >
                  {busy
                    ? t("monitor.actionSubmitting")
                    : t("monitor.actionConfirm")}
                </button>
              </form>
            )}
          </DetailDrawer>
        )}
      </>
      {/* )} */}
    </section>
  );
}

function EventHistory({
  tabs,
  token,
  permissions = [],
  onUnauthorized,
}: Props & { tabs: ReactNode }) {
  const { t, i18n } = useTranslation();
  const canRead =
    Boolean(token) &&
    permissions.some((p) => ["ALL_PERMISSIONS", "EVENT_READ"].includes(p));

  const canReadDoors =
    Boolean(token) &&
    permissions.some((p) => ["ALL_PERMISSIONS", "DOOR_READ"].includes(p));
  const locale = i18n.resolvedLanguage || i18n.language;
  const [query, setQuery] = useState<EventQuery>({ page: 1, page_size: 10 });
  const [revision, setRevision] = useState(0);
  const [formError, setFormError] = useState("");
  const [doorOptions, setDoorOptions] = useState<Door[] | null>(null);
  const [doorOptionsError, setDoorOptionsError] = useState<string | Error>("");
  const [result, setResult] = useState<{
    query: EventQuery;
    revision: number;
    items: AccessEvent[];
    total: number;
    error: string | Error;
  } | null>(null);

  const page = query.page ?? 1;
  const pageSize = query.page_size ?? 10;
  const current =
    result?.query === query && result.revision === revision ? result : null;
  const loading = current === null;
  const items = current?.items ?? [];
  const total = current?.total ?? 0;
  const error = current?.error ?? "";

  useEffect(() => {
    if (!canRead || !token) return;
    const controller = new AbortController();

    listEvents(token, controller.signal, query)
      .then((data) => {
        if (controller.signal.aborted) return;
        if (
          !Array.isArray(data?.items) ||
          typeof data.total !== "number" ||
          !Number.isInteger(data.total) ||
          data.total < 0
        ) {
          setResult({
            query,
            revision,
            items: [],
            total: 0,
            error: "monitor.invalidEvents",
          });
          return;
        }
        setResult({
          query,
          revision,
          items: data.items,
          total: data.total,
          error: "",
        });
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) {
          onUnauthorized?.();
          return;
        }
        setResult({
          query,
          revision,
          items: [],
          total: 0,
          error: e instanceof Error ? e : "monitor.eventLoadFailed",
        });
      });

    return () => controller.abort();
    // }, [query, revision]);
  }, [query, revision, token, canRead, onUnauthorized]);

  // 门点筛选复用门点管理的列表接口，不依赖实时监控连接。
  useEffect(() => {
    if (!canRead || !canReadDoors || !token) return;
    const controller = new AbortController();
    listDoors(token, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(data)) {
          setDoorOptionsError("devices.error.invalidDoorList");
          return;
        }
        setDoorOptions(data.filter((door) => Number.isInteger(door.door_id)));
        setDoorOptionsError("");
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) {
          onUnauthorized?.();
          return;
        }
        setDoorOptionsError(e instanceof Error ? e : "devices.error.loadDoors");
      });
    return () => controller.abort();
  }, [revision, token, canRead, canReadDoors, onUnauthorized]);

  function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const val = (key: string) => String(form.get(key) ?? "").trim();
    const from = val("from");
    const to = val("to");
    const start = from ? new Date(from) : undefined;
    const end = to ? new Date(to) : undefined;

    if (
      (start && !Number.isFinite(start.getTime())) ||
      (end && !Number.isFinite(end.getTime())) ||
      (start && end && start.getTime() > end.getTime())
    ) {
      setFormError("monitor.history.invalidTimeRange");
      return;
    }

    setFormError("");
    setQuery({
      page: 1,
      page_size: pageSize,
      user_id: val("user_id") || undefined,
      door_id: val("door_id") ? Number(val("door_id")) : undefined,
      from: start?.toISOString(),
      to: end?.toISOString(),
      verify_result: (val("verify_result") ||
        undefined) as EventQuery["verify_result"],
    });
  }

  function reset() {
    setFormError("");
    setQuery({ page: 1, page_size: pageSize });
  }
  if (!canRead) {
    return (
      <section
        aria-label={t("navigation.monitor")}
        className="acs-panel acs-page"
      >
        <div className="acs-panel-header acs-panel-header-tabs">{tabs}</div>

        <p className="py-5 text-secondary">{t("api.forbidden")}</p>
      </section>
    );
  }
  return (
    <section
      aria-label={t("navigation.monitor")}
      className="acs-panel acs-page"
    >
      <div className="acs-panel-header acs-panel-header-tabs">
        {tabs}
        <button
          type="button"
          className="acs-refresh-btn ml-auto self-center"
          title={t("devices.refresh")}
          aria-label={t("devices.refresh")}
          disabled={loading}
          onClick={() => setRevision((v) => v + 1)}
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
        className="acs-filter-bar !flex flex-wrap items-end"
        onSubmit={search}
        onReset={reset}
      >
        {(["from", "to"] as const).map((key) => (
          <label
            key={key}
            className="acs-label min-w-0 flex-1 basis-[210px] !font-normal"
          >
            {t(`monitor.history.${key}`)}
            <input
              className="acs-control !rounded-none"
              type="datetime-local"
              name={key}
            />
          </label>
        ))}
        <label className="acs-label min-w-0 flex-1 basis-[160px] !font-normal">
          {t("users.userId")}
          <input
            className="acs-control !rounded-none"
            name="user_id"
            placeholder={t("monitor.history.userIdPlaceholder")}
          />
        </label>
        <label className="acs-label min-w-0 flex-1 basis-[160px] !font-normal">
          {t("devices.doorName")}
          <select
            className="acs-control !rounded-none"
            name="door_id"
            disabled={!canReadDoors || doorOptions === null}
          >
            <option value="">
              {t(
                !canReadDoors
                  ? "api.forbidden"
                  : doorOptions === null
                    ? doorOptionsError
                      ? "devices.error.loadDoors"
                      : "devices.loadingDoors"
                    : "monitor.history.allDoors",
              )}
            </option>
            {doorOptions?.map((door) => (
              <option key={door.door_id} value={door.door_id}>
                {door.door_name || door.door_code || door.door_id}
              </option>
            ))}
          </select>
        </label>
        <label className="acs-label min-w-0 flex-1 basis-[160px] !font-normal">
          {t("monitor.history.verifyResult")}
          <select className="acs-control !rounded-none" name="verify_result">
            <option value="">{t("monitor.history.allResults")}</option>
            {Object.entries(results).map(([key, name]) => (
              <option key={key} value={key}>
                {t(
                  key === "GRANTED"
                    ? name
                    : denialReasons[key as keyof typeof denialReasons],
                )}
              </option>
            ))}
          </select>
        </label>
        <div className="acs-filter-actions ml-auto shrink-0 self-end whitespace-nowrap">
          <button type="submit" className="acs-btn-primary !rounded-none">
            {t("devices.query")}
          </button>
          <button type="reset" className="acs-btn-outline !rounded-none">
            {t("devices.reset")}
          </button>
        </div>
      </form>

      {doorOptionsError && (
        <p role="alert" className="acs-alert-danger">
          {renderMessage(t, doorOptionsError)}
        </p>
      )}
      {formError && (
        <p role="alert" className="acs-alert-danger">
          {t(formError)}
        </p>
      )}
      {error && (
        <p role="alert" className="acs-alert-danger">
          {renderMessage(t, error)}
        </p>
      )}
      {loading ? (
        <p role="status" className="py-5 text-secondary">
          {t("monitor.loading")}
        </p>
      ) : !error ? (
        <>
          <div className="overflow-x-auto">
            <table className="acs-data-table">
              <thead>
                <tr>
                  {[
                    "monitor.history.timestamp",
                    "users.userId",
                    "devices.doorName",
                    "monitor.history.credential",
                    "monitor.history.direction",
                    "monitor.history.verifyResult",
                  ].map((key) => (
                    <th key={key} scope="col">
                      {t(key)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((event, i) => (
                  <tr key={event.event_uuid ?? i}>
                    <td className="whitespace-nowrap tabular-nums">
                      {time(event.timestamp, locale)}
                    </td>
                    <td>{event.user_id ?? t("monitor.unknownUser")}</td>
                    <td>{event.door_name ?? "—"}</td>
                    <td>{label(t, credentials, event.cred_type)}</td>
                    <td>
                      {t(
                        event.direction === "IN"
                          ? "monitor.directionIn"
                          : event.direction === "OUT"
                            ? "monitor.directionOut"
                            : "monitor.unknownDirection",
                      )}
                    </td>
                    <td>
                      <span
                        className={
                          event.verify_result === "GRANTED"
                            ? "text-success"
                            : event.verify_result &&
                                event.verify_result in results
                              ? "text-danger"
                              : "text-secondary"
                        }
                      >
                        {label(t, results, event.verify_result)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!items.length && (
            <p className="py-5 text-center text-sm text-secondary">
              {t("monitor.noEvents")}
            </p>
          )}
          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            onPageChange={(page) => setQuery((old) => ({ ...old, page }))}
            onPageSizeChange={(size) =>
              setQuery((old) => ({ ...old, page: 1, page_size: size }))
            }
          />
        </>
      ) : null}
    </section>
  );
}
