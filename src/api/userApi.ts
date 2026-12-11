import { apiClient, callApi } from "./client";
import type { components, operations } from "./generated/schema";

export type User = components["schemas"]["UserSummary"];
export type UserDetail = components["schemas"]["UserDetail"];
export type CreateUserRequest = components["schemas"]["CreateUserRequest"];
export type UpdateUserRequest = components["schemas"]["UpdateUserRequest"];
export type CreateCredentialRequest =
  components["schemas"]["CreateCredentialRequest"];
export type UpdateCredentialRequest =
  components["schemas"]["UpdateCredentialRequest"];
export type Credential = components["schemas"]["CredentialSummary"];
export type SecurityPolicy = components["schemas"]["SecurityPolicy"];
export type CredentialQuery = NonNullable<
  operations["listCredentials"]["parameters"]["query"]
>;
export type UserQuery = NonNullable<
  operations["listUsers"]["parameters"]["query"]
>;
type UserList = NonNullable<
  operations["listUsers"]["responses"][200]["content"]["application/json"]["data"]
>;

export type SyncStatus = NonNullable<
  operations["getSyncStatus"]["responses"][200]["content"]["application/json"]["data"]
>;

// 【暂停登录】原本地预览开关，后续恢复正式登录时参考。
// // 仅本地开发预览允许无 Token 调用真实接口；正式环境仍要求登录。
// export function isUserPreviewEnabled() {
// return (
// import.meta.env.DEV &&
// import.meta.env.VITE_PREVIEW_DEVICES === "true" &&
// ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)
// );
// }

function options(
  token: string | undefined,
  signal?: AbortSignal,
  timeout = 15000,
) {
  // 【暂停登录】Go 负责接口授权，前端不再依赖 Preview。
  // if (!token && !isUserPreviewEnabled())
  //   throw new Error("请正式登录后操作人员资料。");
  return {
    ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(timeout)])
      : AbortSignal.timeout(timeout),
  };
}

export async function listUsers(
  token: string | undefined,
  query: UserQuery,
  signal?: AbortSignal,
) {
  const request = options(token, signal);
  return callApi<UserList>(() =>
    apiClient.GET("/users", { ...request, params: { query } }),
  );
}
export function getUser(
  token: string | undefined,
  userId: string,
  signal?: AbortSignal,
) {
  return callApi<UserDetail>(() =>
    apiClient.GET("/users/{user_id}", {
      ...options(token, signal),
      params: { path: { user_id: userId } },
    }),
  );
}
export function createUser(token: string | undefined, body: CreateUserRequest) {
  return callApi<unknown>(() =>
    apiClient.POST("/users", { ...options(token), body }),
  );
}
export function updateUser(
  token: string | undefined,
  userId: string,
  body: UpdateUserRequest,
) {
  return callApi<unknown>(() =>
    apiClient.PUT("/users/{user_id}", {
      ...options(token),
      params: { path: { user_id: userId } },
      body,
    }),
  );
}
export function disableUser(token: string | undefined, userId: string) {
  return callApi<unknown>(() =>
    apiClient.DELETE("/users/{user_id}", {
      ...options(token),
      params: { path: { user_id: userId } },
    }),
  );
}
export function listCredentials(
  token: string | undefined,
  userId: string,
  query?: CredentialQuery,
  signal?: AbortSignal,
) {
  return callApi<Credential[]>(() =>
    apiClient.GET("/users/{user_id}/credentials", {
      ...options(token, signal),
      params: { path: { user_id: userId }, query },
    }),
  );
}
export function getSyncStatus(token: string | undefined, signal?: AbortSignal) {
  return callApi<SyncStatus>(() =>
    apiClient.GET("/sync/status", options(token, signal)),
  );
}
export function triggerSync(token: string | undefined, deviceMac?: string) {
  return callApi<unknown>(() =>
    apiClient.POST("/sync/trigger", {
      ...options(token),
      body: deviceMac === undefined ? {} : { device_mac: deviceMac },
    }),
  );
}
export function getSecurityPolicy(
  token: string | undefined,
  signal?: AbortSignal,
) {
  return callApi<SecurityPolicy>(() =>
    apiClient.GET("/security/policy", options(token, signal)),
  );
}
export function addCredential(
  token: string | undefined,
  userId: string,
  body: CreateCredentialRequest,
) {
  return callApi<unknown>(() =>
    apiClient.POST("/users/{user_id}/credentials", {
      ...options(token),
      params: { path: { user_id: userId } },
      body,
    }),
  );
}
export function updateCredential(
  token: string | undefined,
  userId: string,
  credId: number,
  body: UpdateCredentialRequest,
) {
  return callApi<unknown>(() =>
    apiClient.PUT("/users/{user_id}/credentials/{cred_id}", {
      ...options(token),
      params: { path: { user_id: userId, cred_id: credId } },
      body,
    }),
  );
}
export function uploadFace(
  token: string | undefined,
  userId: string,
  file: File,
  credId?: number,
) {
  const form = new FormData();
  form.append("file", file);
  if (credId === undefined) form.append("cred_type", "FACE");
  // The generated binary field is typed as string. The serializer sends the actual File instead.
  const request = {
    ...options(token, undefined, 60000),
    body: { file: file.name },
    bodySerializer: () => form,
  };
  return credId === undefined
    ? callApi<unknown>(() =>
        apiClient.POST("/users/{user_id}/credentials", {
          ...request,
          body: { ...request.body, cred_type: "FACE" },
          params: { path: { user_id: userId } },
        }),
      )
    : callApi<unknown>(() =>
        apiClient.PUT("/users/{user_id}/credentials/{cred_id}", {
          ...request,
          params: { path: { user_id: userId, cred_id: credId } },
        }),
      );
}
export function revokeCredential(
  token: string | undefined,
  userId: string,
  credId: number,
) {
  return callApi<unknown>(() =>
    apiClient.DELETE("/users/{user_id}/credentials/{cred_id}", {
      ...options(token),
      params: { path: { user_id: userId, cred_id: credId } },
    }),
  );
}
