import { apiClient, callApi } from "./client";
import type { components } from "./generated/schema";
export type SearchHit = components["schemas"]["SearchHit"];
export type DoorSummary = components["schemas"]["DoorSummary"];
export type SystemStatus = components["schemas"]["SystemStatus"];
function options(token: string, signal?: AbortSignal) {
  return {
    headers: { Authorization: `Bearer ${token}` },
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
export function getDoorSummary(token: string, signal?: AbortSignal) {
  return callApi<DoorSummary[]>(() =>
    apiClient.GET("/monitor/doors/summary", options(token, signal)),
  );
}
