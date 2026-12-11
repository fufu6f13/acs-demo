import { apiClient, callApi } from "./client";
// 【暂停登录】不再依赖 Monitor 的开发预览判断。
// import { isMonitorPreviewEnabled } from "./monitorApi";
import type { components } from "./generated/schema";
export type SearchHit = components["schemas"]["SearchHit"];
export type DoorSummary = components["schemas"]["DoorSummary"];
export type SystemStatus = components["schemas"]["SystemStatus"];
function options(token: string | undefined, signal?: AbortSignal) {
  return {
    ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
      : AbortSignal.timeout(15000),
  };
}
export async function globalSearch(
  // token: string, // 【暂停登录】原有必填 Token 类型。
  token: string | undefined,
  q: string,
  signal?: AbortSignal,
) {
  return callApi<SearchHit[]>(() =>
    apiClient.GET("/search", {
      ...options(token, signal),
      params: { query: { q, limit: 20 } },
    }),
  );
}
// export function getSystemStatus(token: string, signal?: AbortSignal) {
// 【Demo】无 Token 时不发送 Authorization，由 Go 判断请求是否允许。
export function getSystemStatus(
  token: string | undefined,
  signal?: AbortSignal,
) {
  return callApi<SystemStatus>(() =>
    apiClient.GET("/system/status", options(token, signal)),
  );
}
export async function getDoorSummary(
  token: string | undefined,
  signal?: AbortSignal,
) {
  // 【暂停登录】原有本地 Preview 限制，恢复正式登录时再启用。
  // if (!token && !isMonitorPreviewEnabled())
  //   throw new Error("请正式登录后查看门点状态。");
  return callApi<DoorSummary[]>(() =>
    apiClient.GET("/monitor/doors/summary", options(token, signal)),
  );
}
