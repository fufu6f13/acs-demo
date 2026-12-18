import { apiClient, callApi } from "./client";
import type { components, operations } from "./generated/schema";

export type AdminRole = components["schemas"]["AdminRole"];

export type AdminUser = components["schemas"]["AdminUserSummary"];

export type AdminUserDetail = components["schemas"]["AdminUserDetail"];

export type DataScope = components["schemas"]["DataScope"];

export type CreateAdminUserRequest =
  components["schemas"]["CreateAdminUserRequest"];

export type UpdateAdminUserRequest =
  components["schemas"]["UpdateAdminUserRequest"];

export type AdminUserQuery = NonNullable<
  operations["listAdminUsers"]["parameters"]["query"]
>;

type CreateAdminUserResult = NonNullable<
  operations["createAdminUser"]["responses"][200]["content"]["application/json"]["data"]
>;

type ResetAdminPasswordResult = NonNullable<
  operations["resetAdminPassword"]["responses"][200]["content"]["application/json"]["data"]
>;

function options(token: string, signal?: AbortSignal) {
  return {
    headers: {
      Authorization: `Bearer ${token}`,
    },
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
      : AbortSignal.timeout(15000),
  };
}

// GET /admin/roles
export function listAdminRoles(token: string, signal?: AbortSignal) {
  return callApi<AdminRole[]>(() =>
    apiClient.GET("/admin/roles", options(token, signal)),
  );
}

// GET /admin/users
export function listAdminUsers(
  token: string,
  query: AdminUserQuery = {},
  signal?: AbortSignal,
) {
  return callApi<AdminUser[]>(() =>
    apiClient.GET("/admin/users", {
      ...options(token, signal),
      params: { query },
    }),
  );
}

// GET /admin/users/{admin_id}
export function getAdminUser(
  token: string,
  adminId: number,
  signal?: AbortSignal,
) {
  return callApi<AdminUserDetail>(() =>
    apiClient.GET("/admin/users/{admin_id}", {
      ...options(token, signal),
      params: {
        path: { admin_id: adminId },
      },
    }),
  );
}

// POST /admin/users
export function createAdminUser(token: string, body: CreateAdminUserRequest) {
  return callApi<CreateAdminUserResult>(() =>
    apiClient.POST("/admin/users", {
      ...options(token),
      body,
    }),
  );
}

// PUT /admin/users/{admin_id}
export function updateAdminUser(
  token: string,
  adminId: number,
  body: UpdateAdminUserRequest,
) {
  return callApi<unknown>(() =>
    apiClient.PUT("/admin/users/{admin_id}", {
      ...options(token),
      params: {
        path: { admin_id: adminId },
      },
      body,
    }),
  );
}

// DELETE /admin/users/{admin_id}
export function disableAdminUser(token: string, adminId: number) {
  return callApi<unknown>(() =>
    apiClient.DELETE("/admin/users/{admin_id}", {
      ...options(token),
      params: {
        path: { admin_id: adminId },
      },
    }),
  );
}

// POST /admin/users/{admin_id}/reset-password
export function resetAdminPassword(
  token: string,
  adminId: number,
  stepUpToken: string,
) {
  const request = options(token);

  return callApi<ResetAdminPasswordResult>(() =>
    apiClient.POST("/admin/users/{admin_id}/reset-password", {
      ...request,
      headers: {
        ...request.headers,
        "X-Step-Up-Token": stepUpToken,
      },
      params: {
        path: { admin_id: adminId },
      },
    }),
  );
}
