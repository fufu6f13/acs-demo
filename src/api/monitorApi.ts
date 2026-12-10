import { apiClient, callApi } from "./client";
import type { components, operations } from "./generated/schema";

export type AccessEvent = components["schemas"]["AccessEvent"];
export type LiveEvent = components["schemas"]["LiveEvent"];
type EventPage = NonNullable<
  operations["listEvents"]["responses"][200]["content"]["application/json"]["data"]
>;

// 仅本地开发预览允许无 Token 调用真实接口；正式环境仍要求登录。
export function isMonitorPreviewEnabled() {
  return (
    import.meta.env.DEV &&
    import.meta.env.VITE_PREVIEW_DEVICES === "true" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)
  );
}

export async function listEvents(
  token: string | undefined,
  signal?: AbortSignal,
) {
  if (!token && !isMonitorPreviewEnabled())
    throw new Error("请正式登录后查看通行记录。");
  return callApi<EventPage>(() =>
    apiClient.GET("/events", {
      ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
      params: { query: { page: 1, page_size: 50 } },
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
        : AbortSignal.timeout(15000),
    }),
  );
}

export function connectLiveEvents(token: string | undefined) {
  if (!token && !isMonitorPreviewEnabled())
    throw new Error("请正式登录后连接实时中控。");
  const url = new URL("/api/v1/ws/live-events", window.location.origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  if (token) url.searchParams.set("token", token);
  url.searchParams.set("topics", "events,doors");
  return new WebSocket(url, "ms5t18.v1");
}
