import { apiClient, callApi } from "./client";
import type { components, operations } from "./generated/schema";

export type AccessEvent = components["schemas"]["AccessEvent"];
export type LiveEvent = components["schemas"]["LiveEvent"];
export type DoorAction = components["schemas"]["DoorAction"];
export type DoorActionRequest = components["schemas"]["DoorActionRequest"];
export type EventQuery = NonNullable<
  operations["listEvents"]["parameters"]["query"]
>;

type EventPage = NonNullable<
  operations["listEvents"]["responses"][200]["content"]["application/json"]["data"]
>;

// 【暂停登录】保留原本地预览开关。
// // 仅本地开发预览允许无 Token 调用真实接口；正式环境仍要求登录。
// export function isMonitorPreviewEnabled() {
//   return (
//     import.meta.env.DEV &&
//     import.meta.env.VITE_PREVIEW_DEVICES === "true" &&
//     ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)
//   );
// }

export async function listEvents(
  token: string | undefined,
  signal?: AbortSignal,
  query: EventQuery = {},
) {
  // 【暂停登录】由 Go 后端决定是否允许请求。
  // if (!token && !isMonitorPreviewEnabled())
  //   throw new Error("请正式登录后查看通行记录。");
  return callApi<EventPage>(() =>
    apiClient.GET("/events", {
      ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
      params: { query: { page: 1, page_size: 50, ...query } },
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
        : AbortSignal.timeout(15000),
    }),
  );
}

export function connectLiveEvents(
  token: string | undefined,
  topics = "events,doors",
) {
  // 【暂停登录】由 Go 后端校验 WebSocket 握手。
  // if (!token && !isMonitorPreviewEnabled())
  //   throw new Error("请正式登录后连接实时中控。");
  const url = new URL("/api/v1/ws/live-events", window.location.origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  if (token) url.searchParams.set("token", token);
  url.searchParams.set("topics", topics);
  return new WebSocket(url, "ms5t18.v1");
}

// 【Demo】仅授权联调环境；正式部署须恢复权限及 Step-up 校验。
export function doorAction(
  token: string | undefined,
  doorId: number,
  body: DoorActionRequest,
) {
  return callApi<unknown>(() =>
    apiClient.POST("/doors/{door_id}/action", {
      ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
      params: { path: { door_id: doorId } },
      body,
      signal: AbortSignal.timeout(15000),
    }),
  );
}
