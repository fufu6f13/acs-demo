import { apiClient, callApi } from "./client";
import type { components, operations } from "./generated/schema";

export type AccessGroup = components["schemas"]["AccessGroup"];

export type AccessGroupBinding = components["schemas"]["AccessGroupBinding"];

export type CreateAccessGroupRequest =
  components["schemas"]["CreateAccessGroupRequest"];

export type UpdateAccessGroupRequest =
  components["schemas"]["UpdateAccessGroupRequest"];

export type AccessGroupQuery = NonNullable<
  operations["listAccessGroups"]["parameters"]["query"]
>;

type AccessGroupCreateData = NonNullable<
  operations["createAccessGroup"]["responses"][200]["content"]["application/json"]["data"]
>;

function options(token: string | undefined, signal?: AbortSignal) {
  return {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
      : AbortSignal.timeout(15000),
  };
}
// 查询权限组列表
export function listAccessGroups(
  token: string | undefined,
  query: AccessGroupQuery = {},
  signal?: AbortSignal,
) {
  return callApi<AccessGroup[]>(() =>
    apiClient.GET("/access-groups", {
      ...options(token, signal),
      params: { query },
    }),
  );
}
// 新增权限组
export function createAccessGroup(
  token: string | undefined,
  body: CreateAccessGroupRequest,
) {
  return callApi<AccessGroupCreateData>(() =>
    apiClient.POST("/access-groups", {
      ...options(token),
      body,
    }),
  );
}

// 获取权限组详情
export function getAccessGroup(
  token: string | undefined,
  groupId: number,
  signal?: AbortSignal,
) {
  return callApi<AccessGroup>(() =>
    apiClient.GET("/access-groups/{group_id}", {
      ...options(token, signal),
      params: {
        path: { group_id: groupId },
      },
    }),
  );
}

// 更新权限组
export function updateAccessGroup(
  token: string | undefined,
  groupId: number,
  body: UpdateAccessGroupRequest,
) {
  return callApi<unknown>(() =>
    apiClient.PUT("/access-groups/{group_id}", {
      ...options(token),
      params: {
        path: { group_id: groupId },
      },
      body,
    }),
  );
}

// 删除权限组
export function deleteAccessGroup(token: string | undefined, groupId: number) {
  return callApi<unknown>(() =>
    apiClient.DELETE("/access-groups/{group_id}", {
      ...options(token),
      params: {
        path: { group_id: groupId },
      },
    }),
  );
}

// 时间管理
export type AccessSchedule = components["schemas"]["AccessSchedule"];

export type AccessScheduleSlot = components["schemas"]["AccessScheduleSlot"];

export type CreateAccessScheduleRequest =
  components["schemas"]["CreateAccessScheduleRequest"];

export type UpdateAccessScheduleRequest =
  components["schemas"]["UpdateAccessScheduleRequest"];

export type AccessScheduleQuery = NonNullable<
  operations["listAccessSchedules"]["parameters"]["query"]
>;

type AccessScheduleCreateData = NonNullable<
  operations["createAccessSchedule"]["responses"][200]["content"]["application/json"]["data"]
>;

// 查询时间计划列表
export function listAccessSchedules(
  token: string | undefined,
  query: AccessScheduleQuery = {},
  signal?: AbortSignal,
) {
  return callApi<AccessSchedule[]>(() =>
    apiClient.GET("/access-schedules", {
      ...options(token, signal),
      params: { query },
    }),
  );
}

// 新增时间计划
export function createAccessSchedule(
  token: string | undefined,
  body: CreateAccessScheduleRequest,
) {
  return callApi<AccessScheduleCreateData>(() =>
    apiClient.POST("/access-schedules", {
      ...options(token),
      body,
    }),
  );
}

// 更新时间计划
export function updateAccessSchedule(
  token: string | undefined,
  scheduleId: number,
  body: UpdateAccessScheduleRequest,
) {
  return callApi<unknown>(() =>
    apiClient.PUT("/access-schedules/{schedule_id}", {
      ...options(token),
      params: {
        path: { schedule_id: scheduleId },
      },
      body,
    }),
  );
}

// 删除时间计划
export function deleteAccessSchedule(
  token: string | undefined,
  scheduleId: number,
) {
  return callApi<unknown>(() =>
    apiClient.DELETE("/access-schedules/{schedule_id}", {
      ...options(token),
      params: {
        path: { schedule_id: scheduleId },
      },
    }),
  );
}
