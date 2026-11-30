import { apiClient, callApi } from "./client";
import type { components, operations } from "./generated/schema";
export type Candidate = components["schemas"]["DeviceCandidate"];
export type Device = components["schemas"]["DeviceSummary"];
type Data<
  K extends "listDevices" | "createBatchClaimQR" | "createDeviceMaintenanceQR",
> = NonNullable<
  operations[K]["responses"][200]["content"]["application/json"]["data"]
>;
export type DeviceQuery = NonNullable<
  operations["listDevices"]["parameters"]["query"]
>;
export type ClaimRequest = components["schemas"]["ClaimDeviceRequest"];
export type BatchQR = Data<"createBatchClaimQR">;
function options(token: string | undefined, signal?: AbortSignal) {
  return {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
      : AbortSignal.timeout(15000),
  };
}
export function listDevices(
  token: string | undefined,
  query: DeviceQuery,
  signal?: AbortSignal,
) {
  return callApi<Data<"listDevices">>(() =>
    apiClient.GET("/devices", {
      ...options(token, signal),
      params: { query },
    }),
  );
}
export function listCandidates(
  token: string | undefined,
  signal?: AbortSignal,
) {
  return callApi<components["schemas"]["DeviceCandidateSnapshot"]>(() =>
    apiClient.GET("/devices/candidates", options(token, signal)),
  );
}
export function canPreviewClaim() {
  return (
    import.meta.env.DEV &&
    import.meta.env.VITE_PREVIEW_DEVICES === "true" &&
    import.meta.env.VITE_PREVIEW_DEVICE_WRITE === "true" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)
  );
}
export function claimDevice(
  token: string | undefined,
  mac: string,
  body: components["schemas"]["ClaimDeviceRequest"],
  previewWrite = false,
) {
  if (!token && !(previewWrite && canPreviewClaim())) {
    throw new Error("请正式登录后认领设备。");
  }
  return callApi<components["schemas"]["ClaimDeviceResult"]>(() =>
    apiClient.POST("/devices/{device_mac}/claim", {
      ...options(token),
      params: { path: { device_mac: mac } },
      body,
    }),
  );
}
export function createBatchQR(
  token: string | undefined,
  stepUp: string | undefined,
  body: operations["createBatchClaimQR"]["requestBody"]["content"]["application/json"],
  previewWrite = false,
) {
  const isPreviewWrite = !token && !stepUp && previewWrite && canPreviewClaim();
  if (!isPreviewWrite && (!token || !stepUp)) {
    throw new Error("请正式登录并完成二次认证后生成二维码。");
  }
  return callApi<Data<"createBatchClaimQR">>(() =>
    apiClient.POST("/devices/batch-claim-qr", {
      ...options(token),
      headers: isPreviewWrite
        ? {}
        : { Authorization: `Bearer ${token}`, "X-Step-Up-Token": stepUp! },
      body,
    }),
  );
}
export function createMaintenanceQR(
  token: string,
  mac: string,
  body: operations["createDeviceMaintenanceQR"]["requestBody"]["content"]["application/json"],
) {
  return callApi<Data<"createDeviceMaintenanceQR">>(() =>
    apiClient.POST("/devices/{device_mac}/maintenance-qr", {
      ...options(token),
      params: { path: { device_mac: mac } },
      body,
    }),
  );
}
