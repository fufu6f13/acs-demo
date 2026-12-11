import createClient from "openapi-fetch";
import type { TFunction } from "i18next";
import type { components, paths } from "./generated/schema";

export const apiClient = createClient<paths>({
  baseUrl: "/api/v1",
  headers: { Accept: "application/json" },
});

// 前端固定错误只保存翻译 Key，显示时从语言资源获取文案。
export class LocalizedError extends Error {
  readonly translationKey: string;
  constructor(translationKey: string) {
    super(translationKey);
    this.translationKey = translationKey;
    this.name = "LocalizedError";
  }
}

type ApiErrorDisplay = {
  key?: string;
  message: string;
  requestId?: string;
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: number | undefined;
  readonly display?: ApiErrorDisplay;

  constructor(
    message: string,
    status: number,
    code?: number,
    display?: ApiErrorDisplay,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.display = display;
    this.name = "ApiError";
  }
}

// 在组件渲染时翻译，切换语言不必重新请求 API。
export function getErrorText(t: TFunction, error: Error): string {
  if (error instanceof LocalizedError) return t(error.translationKey);
  if (error instanceof ApiError && error.display) {
    const { key, message, requestId } = error.display;
    const text = key ? t(key, { status: error.status }) : message;
    return text + (requestId ? t("api.requestId", { id: requestId }) : "");
  }
  return error.message;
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
    throw new LocalizedError("api.network");
  }
  const { response, data, error } = result;
  const payload: Partial<Envelope> | undefined = response.ok
    ? data
    : typeof error === "object" && error !== null
      ? (error as Partial<Envelope>)
      : undefined;
  if (!response.ok || payload?.status_code !== 0) {
    const fallbackKey =
      response.status === 401
        ? "api.unauthorized"
        : response.status === 403
          ? "api.forbidden"
          : response.status === 429 || payload?.status_code === 2011
            ? "api.rateLimited"
            : response.status === 501
              ? "api.notImplemented"
              : response.ok
                ? "api.invalidResponse"
                : "api.httpFailed";
    const serverMessage =
      typeof payload?.message === "string" && payload.message.trim()
        ? payload.message
        : undefined;
    const message = serverMessage ?? fallbackKey;
    const requestId =
      typeof payload?.request_id === "string" && payload.request_id
        ? payload.request_id
        : undefined;
    throw new ApiError(message, response.status, payload?.status_code, {
      key: serverMessage === undefined ? fallbackKey : undefined,
      message,
      requestId,
    });
  }
  return data?.data ?? null;
}
