import createClient from "openapi-fetch";
import type { components, paths } from "./generated/schema";

export const apiClient = createClient<paths>({
  baseUrl: "/api/v1",
  headers: { Accept: "application/json" },
});

export class ApiError extends Error {
  readonly status: number;
  readonly code: number | undefined;
  constructor(message: string, status: number, code?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = "ApiError";
  }
}

type Envelope = components["schemas"]["ApiResponse"];
type ApiResult<T> = {
  data?: Envelope & { data?: T | null };
  error?: unknown;
  response: Response;
};

export async function callApi<T>(
  send: () => Promise<ApiResult<T>>,
): Promise<T | null> {
  let result: ApiResult<T>;
  try {
    result = await send();
  } catch {
    throw new Error(
      "请求失败、响应格式异常或请求超时，请检查服务器及代理配置。",
    );
  }
  const { response, data, error } = result;
  const payload: Partial<Envelope> | undefined = response.ok
    ? data
    : typeof error === "object" && error !== null
      ? (error as Partial<Envelope>)
      : undefined;
  if (!response.ok || payload?.status_code !== 0) {
    const fallback =
      response.status === 401
        ? "身份认证失败或会话已失效。"
        : response.status === 403
          ? "无权限执行此操作。"
          : response.status === 429 || payload?.status_code === 2011
            ? "账号暂时锁定或请求过于频繁，请稍后重试。"
            : response.status === 501
              ? "服务器接口尚未实现（HTTP 501）。"
              : response.ok
                ? "服务器响应格式异常或业务请求失败。"
                : `请求失败（HTTP ${response.status}）。`;
    const message =
      typeof payload?.message === "string" && payload.message.trim()
        ? payload.message
        : fallback;
    const requestId =
      typeof payload?.request_id === "string" && payload.request_id
        ? `（请求编号：${payload.request_id}）`
        : "";
    throw new ApiError(
      `${message}${requestId}`,
      response.status,
      payload?.status_code,
    );
  }
  return data?.data ?? null;
}
