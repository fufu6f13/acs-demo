import { apiClient, callApi } from "./client";
import { isMonitorPreviewEnabled } from "./monitorApi";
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
  token: string,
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
export function getSystemStatus(token: string, signal?: AbortSignal) {
  return callApi<SystemStatus>(() =>
    apiClient.GET("/system/status", options(token, signal)),
  );
}
export async function getDoorSummary(
  token: string | undefined,
  signal?: AbortSignal,
) {
  if (!token && !isMonitorPreviewEnabled())
    throw new Error("请正式登录后查看门点状态。");
  return callApi<DoorSummary[]>(() =>
    apiClient.GET("/monitor/doors/summary", options(token, signal)),
  );
}
