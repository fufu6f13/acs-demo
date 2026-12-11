import { apiClient, ApiError, callApi, LocalizedError } from "./client";
// 【暂停登录】不再依赖人员模块的 Preview 开关。
// import { isUserPreviewEnabled } from "./userApi";
import type { components, operations } from "./generated/schema";

export type Attendance = components["schemas"]["AttendanceSummary"];
export type AttendanceQuery =
  operations["getDailyAttendance"]["parameters"]["query"];
export type ExportQuery = operations["exportAttendance"]["parameters"]["query"];

function options(token?: string, signal?: AbortSignal, timeout = 15000) {
  // 【暂停登录】由 Go 后端决定是否允许请求。
  // // 与人员页面一致，仅本地开发预览允许无 Token 请求真实 API。
  // if (!token && !isUserPreviewEnabled())
  //   throw new Error("请正式登录后操作考勤报表。");
  return {
    ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(timeout)])
      : AbortSignal.timeout(timeout),
  };
}

export function getDailyAttendance(
  token: string | undefined,
  query: AttendanceQuery,
  signal?: AbortSignal,
) {
  const request = options(token, signal);
  return callApi<Attendance[]>(() =>
    apiClient.GET("/attendance/daily", {
      ...request,
      params: { query },
    }),
  );
}

export async function exportAttendance(
  token: string | undefined,
  query: ExportQuery,
  signal?: AbortSignal,
) {
  const mime =
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const request = options(token, signal, 60000);
  const { data, response } = await apiClient.GET("/attendance/export", {
    ...request,
    headers: { ...request.headers, Accept: mime },
    params: { query },
    parseAs: "blob",
  });
  if (!response.ok)
    throw new ApiError(
      `attendance.error.exportFailed (HTTP ${response.status})`,
      response.status,
      undefined,
      {
        key: "attendance.error.exportFailed",
        message: "attendance.error.exportFailed",
      },
    );
  if (
    !(data instanceof Blob) ||
    !data.size ||
    ![mime, "application/octet-stream"].includes(data.type.split(";")[0])
  ) {
    throw new LocalizedError(
      "attendance.error.invalidExcel",
    );
  }
  return data;
}
