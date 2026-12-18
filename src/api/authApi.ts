import { apiClient, callApi } from "./client";
import type { components } from "./generated/schema";

export type LoginRequest = components["schemas"]["LoginRequest"];
export type LoginResult = components["schemas"]["LoginResult"];
export type AdminProfile = components["schemas"]["AdminProfile"];
export type SecurityPolicy = components["schemas"]["SecurityPolicy"];
export type ChangePasswordRequest =
  components["schemas"]["ChangePasswordRequest"];

function authOptions(token: string) {
  return {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15000),
  };
}

export function loginAdmin(body: LoginRequest) {
  return callApi<LoginResult>(() =>
    apiClient.POST("/auth/login", {
      body,
      signal: AbortSignal.timeout(15000),
    }),
  );
}

export function getCurrentAdmin(token: string) {
  return callApi<AdminProfile>(() =>
    apiClient.GET("/auth/me", authOptions(token)),
  );
}

export function getSecurityPolicy(token: string) {
  return callApi<SecurityPolicy>(() =>
    apiClient.GET("/security/policy", authOptions(token)),
  );
}

export function logoutAdmin(token: string) {
  return callApi<unknown>(() =>
    apiClient.POST("/auth/logout", authOptions(token)),
  );
}

export function stepUpAuth(
  token: string,
  body: components["schemas"]["StepUpRequest"],
) {
  return callApi<components["schemas"]["StepUpResult"]>(() =>
    apiClient.POST("/auth/step-up", { ...authOptions(token), body }),
  );
}

export function changeAdminPassword(
  token: string,
  body: ChangePasswordRequest,
) {
  return callApi<unknown>(() =>
    apiClient.POST("/auth/change-password", { ...authOptions(token), body }),
  );
}
