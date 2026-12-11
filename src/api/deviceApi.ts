import { apiClient, callApi, LocalizedError } from "./client";
import type { components, operations } from "./generated/schema";
export type Candidate = components["schemas"]["DeviceCandidate"];
export type Device = components["schemas"]["DeviceSummary"];

export type CreateDoorRequest = components["schemas"]["CreateDoorRequest"];
export type UpdateDoorRequest = components["schemas"]["UpdateDoorRequest"];

export function listDoors(token: string | undefined, signal?: AbortSignal) {
  return callApi<Door[]>(() =>
    apiClient.GET("/doors", { ...options(token, signal) }),
  );
}
export function getDoor(
  token: string | undefined,
  doorId: number,
  signal?: AbortSignal,
) {
  return callApi<Door>(() =>
    apiClient.GET("/doors/{door_id}", {
      ...options(token, signal),
      params: { path: { door_id: doorId } },
    }),
  );
}
type DoorCreateData = NonNullable<
  operations["createDoor"]["responses"][200]["content"]["application/json"]["data"]
>;
export function createDoor(token: string | undefined, body: CreateDoorRequest) {
  // if (!token) throw new Error("请正式登录后新增门点。");
  return callApi<DoorCreateData>(() =>
    apiClient.POST("/doors", { ...options(token), body }),
  );
}
export function updateDoor(
  token: string | undefined,
  doorId: number,
  body: UpdateDoorRequest,
) {
  // if (!token) throw new Error("请正式登录后编辑门点。");
  return callApi<unknown>(() =>
    apiClient.PUT("/doors/{door_id}", {
      ...options(token),
      params: { path: { door_id: doorId } },
      body,
    }),
  );
}
export type Door = components["schemas"]["Door"];
type Data<
  K extends
    | "listDevices"
    | "createBatchClaimQR"
    | "createDeviceMaintenanceQR"
    | "suggestStaticIp"
    | "unclaimDevice",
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
export async function listAvailableDoorDevices(
  token: string | undefined,
  signal?: AbortSignal,
) {
  const items: Device[] = [];
  const seen = new Set<string>();
  let total = Number.POSITIVE_INFINITY;
  let page = 1;
  const pageSize = 200;

  while (items.length < total) {
    const result = await listDevices(
      token,
      { device_role: "DOOR_READER", page, page_size: pageSize },
      signal,
    );
    if (!Array.isArray(result?.items))
      throw new LocalizedError("devices.error.invalidDeviceList");
    const pageItems = result.items;
    const before = items.length;
    for (const device of pageItems) {
      if (!device.device_mac || seen.has(device.device_mac)) continue;
      seen.add(device.device_mac);
      items.push(device);
    }
    total = result.total ?? items.length;
    if (!pageItems.length || items.length === before) {
      if (items.length < total)
        throw new LocalizedError("devices.error.paginationResponse");
      break;
    }
    page += 1;
  }

  return items.filter(
    (device) => device.device_role === "DOOR_READER" && device.door_id == null,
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
export function suggestStaticIp(
  token: string | undefined,
  signal?: AbortSignal,
) {
  return callApi<Data<"suggestStaticIp">>(() =>
    apiClient.GET("/devices/suggest-static-ip", {
      ...options(token, signal),
      params: { query: { count: 1 } },
    }),
  );
}
// export function canPreviewClaim() {
// return (
// import.meta.env.DEV &&
// import.meta.env.VITE_PREVIEW_DEVICES === "true" &&
// import.meta.env.VITE_PREVIEW_DEVICE_WRITE === "true" &&
// ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)
// );
// }
export function unclaimDevice(
  token: string | undefined,
  mac: string,
  body: NonNullable<
    operations["unclaimDevice"]["requestBody"]
  >["content"]["application/json"],
) {
  return callApi<Data<"unclaimDevice">>(() =>
    apiClient.POST("/devices/{device_mac}/unclaim", {
      ...options(token),
      params: { path: { device_mac: mac } },
      body,
    }),
  );
}
export function claimDevice(
  token: string | undefined,
  mac: string,
  body: components["schemas"]["ClaimDeviceRequest"],
  // previewWrite = false,
) {
  // if (!token && !(previewWrite && canPreviewClaim())) {
  // throw new Error("请正式登录后认领设备。");
  // }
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
  // previewWrite = false,
) {
  // const isPreviewWrite = !token && !stepUp && previewWrite && canPreviewClaim();
  // if (!isPreviewWrite && (!token || !stepUp)) {
  // throw new Error("请正式登录并完成二次认证后生成二维码。");
  // }
  // Demo 无会话时由 Go 决定是否接受批次认领；有正式 Token 时仍需二次认证。
  if (token && !stepUp) {
    throw new LocalizedError("devices.error.stepUpRequired");
  }
  return callApi<Data<"createBatchClaimQR">>(() =>
    apiClient.POST("/devices/batch-claim-qr", {
      ...options(token),
      // headers: isPreviewWrite
      // ? {}
      // : { Authorization: `Bearer ${token}`, "X-Step-Up-Token": stepUp! },
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(stepUp ? { "X-Step-Up-Token": stepUp } : {}),
      },
      body,
    }),
  );
}
export function createMaintenanceQR(
  token: string | undefined,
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
