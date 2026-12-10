import { apiClient, callApi } from "./client";
import type { components, operations } from "./generated/schema";

export type User = components["schemas"]["UserSummary"];
export type UserDetail = components["schemas"]["UserDetail"];
export type CreateUserRequest = components["schemas"]["CreateUserRequest"];
export type UpdateUserRequest = components["schemas"]["UpdateUserRequest"];
export type Credential = components["schemas"]["CredentialSummary"];
export type SecurityPolicy = components["schemas"]["SecurityPolicy"];
export type UserQuery = NonNullable<
  operations["listUsers"]["parameters"]["query"]
>;
type UserList = NonNullable<
  operations["listUsers"]["responses"][200]["content"]["application/json"]["data"]
>;

function options(token: string, signal?: AbortSignal, timeout = 15000) {
  if (!token) throw new Error("请正式登录后操作人员资料。");
  return {
    headers: { Authorization: `Bearer ${token}` },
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
  if (
    !token &&
    !(
      import.meta.env.DEV &&
      import.meta.env.VITE_PREVIEW_DEVICES === "true" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)
    )
  ) {
    throw new Error("请正式登录后操作人员资料。");
  }
  const request = token
    ? options(token, signal)
    : {
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
          : AbortSignal.timeout(15000),
      };
  return callApi<UserList>(() =>
    apiClient.GET("/users", { ...request, params: { query } }),
  );
}
export function getUser(token: string, userId: string, signal?: AbortSignal) {
  return callApi<UserDetail>(() =>
    apiClient.GET("/users/{user_id}", {
      ...options(token, signal),
      params: { path: { user_id: userId } },
    }),
  );
}
export function createUser(token: string, body: CreateUserRequest) {
  return callApi<unknown>(() =>
    apiClient.POST("/users", { ...options(token), body }),
  );
}
export function updateUser(
  token: string,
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
export function disableUser(token: string, userId: string) {
  return callApi<unknown>(() =>
    apiClient.DELETE("/users/{user_id}", {
      ...options(token),
      params: { path: { user_id: userId } },
    }),
  );
}
export function listCredentials(
  token: string,
  userId: string,
  signal?: AbortSignal,
) {
  return callApi<Credential[]>(() =>
    apiClient.GET("/users/{user_id}/credentials", {
      ...options(token, signal),
      params: { path: { user_id: userId }, query: { cred_type: "FACE" } },
    }),
  );
}
export function getSecurityPolicy(token: string, signal?: AbortSignal) {
  return callApi<SecurityPolicy>(() =>
    apiClient.GET("/security/policy", options(token, signal)),
  );
}
export function uploadFace(
  token: string,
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
  token: string,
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
