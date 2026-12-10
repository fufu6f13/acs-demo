import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../api/client";
import { getDoorSummary, type DoorSummary } from "../api/shellApi";
import {
  connectLiveEvents,
  listEvents,
  isMonitorPreviewEnabled,
  type AccessEvent,
  type LiveEvent,
} from "../api/monitorApi";

type Props = {
  token?: string;
  preview?: boolean;
  permissions?: string[];
  onUnauthorized?: () => void;
};
const statuses = {
  ONLINE: "在线",
  OFFLINE: "离线",
  ALARM: "告警",
  MAINTENANCE: "维护",
};
const locks = {
  CLOSED: "已关闭",
  OPEN: "已打开",
  HOLD_OPEN: "常开",
  LOCKDOWN: "封锁",
};
const modes = {
  NORMAL: "正常",
  HOLD_OPEN: "常开",
  FIRE_RELEASE: "消防释放",
  LOCKDOWN: "封锁",
};
const credentials = {
  FACE: "人脸",
  CARD: "卡片",
  LICENSE_PLATE: "车牌",
  DYNAMIC_QR: "动态二维码",
  STANDALONE_PIN: "PIN",
  MFA_PIN: "双因子 PIN",
};
const results = {
  GRANTED: "放行",
  DENIED_NO_PRIVILEGE: "拒绝",
  DENIED_FAKE_FACE: "拒绝",
  DENIED_BLACKLIST: "拒绝",
};
const denialReasons = {
  GRANTED: "",
  DENIED_NO_PRIVILEGE: "无通行权限",
  DENIED_FAKE_FACE: "假脸验证",
  DENIED_BLACKLIST: "黑名单",
};
const connections = {
  connecting: "连接中",
  connected: "已连接",
  retrying: "断线重连中",
  disconnected: "未连接",
};
function label<T extends string>(map: Record<T, string>, value?: T | null) {
  return value ? (map[value] ?? "未知") : "未知";
}
function time(value?: string | null) {
  return value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString()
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
}: {
  children: ReactNode;
  close: () => void;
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
      aria-label="门点详情"
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div className="flex h-full justify-end">
        <section className="acs-drawer">
          <header className="acs-drawer-header">
            <h2 className="acs-title">门点详情</h2>
            <button
              type="button"
              className="acs-btn-outline !bg-transparent"
              aria-label="关闭门点详情"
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

export default function MonitorDashboard(props: Props) {
  const scope = JSON.stringify([
    props.token,
    props.preview,
    [...(props.permissions ?? [])].sort(),
  ]);
  return <MonitorContent key={scope} {...props} />;
}

function MonitorContent({
  token,
  preview = false,
  permissions = [],
  onUnauthorized: handleUnauthorized,
}: Props) {
  // 仅本地开发预览允许无 Token 调用真实接口，与 Users 页面一致。
  const previewAdmin = !token && preview && isMonitorPreviewEnabled();
  const canRead =
    previewAdmin ||
    Boolean(
      token &&
      permissions.some((p) => p === "MONITOR_VIEW" || p === "ALL_PERMISSIONS"),
    );
  const onUnauthorized = token ? handleUnauthorized : undefined;
  const [doors, setDoors] = useState<DoorSummary[]>([]);
  const [events, setEvents] = useState<AccessEvent[]>([]);
  const [keyword, setKeyword] = useState("");
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const refreshRef = useRef<(() => void) | null>(null);
  const [connection, setConnection] =
    useState<keyof typeof connections>("disconnected");
  const [loading, setLoading] = useState(false);
  const [doorError, setDoorError] = useState("");
  const [eventError, setEventError] = useState("");
  const [scrollTop, setScrollTop] = useState(0);

  useEffect(() => {
    if (!canRead) return;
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
        listEvents(auth, controller.signal),
      ]);
      if (stopped || controller.signal.aborted) return;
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
            ? doorResult.reason.message
            : "门点摘要返回格式异常。",
        );
      }
      if (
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
            ? eventResult.reason.message
            : "通行记录返回格式异常。",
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
        ws = connectLiveEvents(auth);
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
          if (Date.now() - lastPong >= 90000) ws.close();
          else ws.send(JSON.stringify({ type: "PING" }));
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
        else if (message.type === "EVENT" && message.payload) {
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
      ws.onclose = () => {
        if (stopped) return;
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
  }, [token, canRead, onUnauthorized]);

  const filtered = doors.filter(
    (door) =>
      (!status || door.status === status) &&
      `${door.door_name ?? ""} ${door.door_code ?? ""}`
        .toLowerCase()
        .includes(keyword.trim().toLowerCase()),
  );
  const detail = doors.find((door) => door.door_id === selected);
  // 固定行高的轻量虚拟滚动，仅渲染可见区域及少量缓冲行。
  const rowHeight = 128;
  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - 2);
  const last = Math.min(events.length, first + 10);
  const stale = connection !== "connected" || loading || Boolean(doorError);
  return (
    <section aria-label="实时中控" className="acs-panel acs-page">
      <div className="acs-panel-header">
        <h2 className="acs-title">实时中控</h2>
        <div className="ml-auto flex items-center gap-2">
          <span
            role="status"
            className={`acs-status text-sm ${connection === "connected" ? "text-success" : "text-secondary"}`}
          >
            {connections[connection]}
          </span>
          <button
            type="button"
            className="acs-refresh-btn"
            title="刷新"
            aria-label="刷新"
            disabled={!canRead || loading}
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
          </button>
        </div>
      </div>
      {!canRead ? (
        <p className="py-5 text-secondary">请登录并取得实时中控查看权限。</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 py-4 sm:grid-cols-5">
            {[["", "全部"], ...Object.entries(statuses)].map(([key, name]) => (
              <button
                type="button"
                key={key}
                aria-pressed={status === key}
                onClick={() => setStatus(key)}
                className={`acs-notice text-left ${status === key ? "border-accent" : ""}`}
              >
                <span className="text-sm text-secondary">{name}</span>
                <span className="block text-2xl font-semibold">
                  {doorError && !doors.length
                    ? "—"
                    : doors.filter((door) => !key || door.status === key)
                        .length}
                </span>
              </button>
            ))}
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            <div className="acs-notice min-w-0 !bg-surface">
              <h2 className="font-semibold">门点监控</h2>
              <form
                className="acs-filter-bar !grid-cols-1 sm:!grid-cols-2"
                onSubmit={(e) => e.preventDefault()}
              >
                <input
                  className="acs-control"
                  aria-label="门点名称 / 代号"
                  placeholder="门点名称 / 代号"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                />
                <select
                  className="acs-control"
                  aria-label="门点状态"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="">全部状态</option>
                  {Object.entries(statuses).map(([key, name]) => (
                    <option key={key} value={key}>
                      {name}
                    </option>
                  ))}
                </select>
              </form>
              {doorError && (
                <p role="alert" className="acs-alert-danger">
                  {doorError}
                </p>
              )}
              {stale && doors.length > 0 && (
                <p className="mb-2 text-sm text-secondary">
                  当前为最近已知状态，实时状态尚未校准。
                </p>
              )}
              {!filtered.length && (
                <p className="py-5 text-center text-sm text-secondary">
                  {loading
                    ? "加载中..."
                    : doorError
                      ? "门点加载失败"
                      : "暂无门点"}
                </p>
              )}
              <div className="grid max-h-[512px] gap-3 overflow-y-auto sm:grid-cols-2">
                {filtered.map((door) => (
                  <button
                    type="button"
                    key={door.door_id}
                    className="acs-notice min-w-0 text-left hover:border-accent"
                    onClick={() => setSelected(door.door_id!)}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold break-all">
                        {door.door_name ?? "—"}
                      </span>
                      <span
                        className={`acs-status text-xs ${statusColor(door.status)}`}
                      >
                        {label(statuses, door.status)}
                      </span>
                    </div>
                    <p className="my-2 break-all text-xs text-secondary">
                      {door.door_code ?? "—"}
                    </p>
                    <p className="text-sm">
                      门锁：
                      {door.status === "OFFLINE" || stale
                        ? "未知"
                        : label(locks, door.lock_state)}
                    </p>
                    <p className="text-sm">
                      模式：{label(modes, door.lock_mode)}
                    </p>
                    <p
                      className={`text-sm ${door.alarm_level && door.alarm_level !== "NONE" && !stale ? "text-danger" : "text-secondary"}`}
                    >
                      告警：
                      {stale || door.status === "OFFLINE"
                        ? "未知"
                        : door.alarm_level === "NONE"
                          ? "无"
                          : (door.alarm_level ?? "未知")}
                    </p>
                    <p className="mt-2 text-xs text-secondary">
                      最近通行：{time(door.last_event_at)}
                    </p>
                    {door.zone_current_count != null && (
                      <p className="text-xs text-secondary">
                        在场人数：{door.zone_current_count}
                      </p>
                    )}
                  </button>
                ))}
              </div>
            </div>
            <div className="acs-notice min-w-0 !bg-surface">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="font-semibold">实时通行记录</h2>
                <span className="text-xs text-secondary">
                  最新 {events.length} 条
                </span>
              </div>
              {eventError && (
                <p role="alert" className="acs-alert-danger">
                  {eventError}
                </p>
              )}
              {!events.length && (
                <p className="py-5 text-center text-sm text-secondary">
                  {loading
                    ? "加载中..."
                    : eventError
                      ? "通行记录加载失败"
                      : "暂无通行记录"}
                </p>
              )}
              <div
                className="h-[512px] overflow-y-auto"
                onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
              >
                <div
                  className="relative"
                  style={{ height: events.length * rowHeight }}
                >
                  {events.slice(first, last).map((event, i) => (
                    <article
                      key={event.event_uuid}
                      className="absolute inset-x-0 flex gap-3 overflow-hidden border-b border-border p-3 text-sm"
                      style={{
                        top: (first + i) * rowHeight,
                        height: rowHeight,
                      }}
                    >
                      <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md bg-muted text-center text-xs text-secondary">
                        {event.snapshot_path ? "图片待接入" : "暂无照片"}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="truncate text-xs text-secondary">
                          {time(event.timestamp)}
                        </p>
                        <p
                          className="truncate font-semibold"
                          title={event.user_id ?? "未知人员"}
                        >
                          {event.user_id ?? "未知人员"}
                        </p>
                        <p className="truncate" title={event.door_name}>
                          {event.door_name ?? "—"}
                        </p>
                        <p className="truncate text-xs text-secondary">
                          {label(credentials, event.cred_type)}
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
                              ? (denialReasons[event.verify_result] ??
                                event.error_code)
                              : event.error_code}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-2">
                        <span
                          className={`flex items-center gap-1 text-base font-semibold ${event.direction === "IN" || event.direction === "OUT" ? "text-accent" : "text-secondary"}`}
                        >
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
                            ? "进入"
                            : event.direction === "OUT"
                              ? "离开"
                              : "未知方向"}
                        </span>
                        <span
                          className={`font-semibold ${event.verify_result === "GRANTED" ? "text-success" : event.verify_result && event.verify_result in results ? "text-danger" : "text-secondary"}`}
                        >
                          {label(results, event.verify_result)}
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            </div>
          </div>
          {detail && (
            <DetailDrawer close={() => setSelected(null)}>
              <dl className="acs-detail-grid">
                {[
                  ["门点名称", detail.door_name],
                  ["门点代号", detail.door_code],
                  ["设备 MAC", detail.device_mac],
                  ["设备状态", label(statuses, detail.status)],
                  [
                    "门锁状态",
                    stale || detail.status === "OFFLINE"
                      ? "未知"
                      : label(locks, detail.lock_state),
                  ],
                  ["管制模式", label(modes, detail.lock_mode)],
                  ["最近通行", time(detail.last_event_at)],
                  ["最近通行人员", detail.last_event_user],
                ].map(([name, value]) => (
                  <div key={name}>
                    <dt>{name}</dt>
                    <dd>
                      {value == null || value === "" ? "—" : String(value)}
                    </dd>
                  </div>
                ))}
              </dl>
            </DetailDrawer>
          )}
        </>
      )}
    </section>
  );
}
