export const navigationConfig = [
  {
    id: "monitor",
    label: "实时中控",
    parent: null,
    path: "/monitor",
    permissions: ["MONITOR_VIEW"],
    enabled: true,
  },
  {
    id: "users",
    label: "人员凭证",
    parent: null,
    path: "/users",
    permissions: ["USER_READ"],
    enabled: true,
  },
  {
    id: "doors",
    label: "门点设备",
    parent: null,
    path: "/doors",
    permissions: ["DOOR_READ"],
    enabled: true,
  },
  {
    id: "access-groups",
    label: "权限组",
    parent: null,
    path: "/access-groups",
    permissions: ["GROUP_READ", "SCHEDULE_READ"],
    enabled: true,
  },
  {
    id: "attendance",
    label: "智慧考勤",
    parent: null,
    path: "/attendance",
    permissions: ["ATTENDANCE_READ"],
    enabled: true,
  },
  {
    id: "settings",
    label: "系统设置",
    parent: null,
    path: "/settings",
    permissions: ["SECURITY_POLICY_VIEW", "AUDIT_LOG_VIEW"],
    enabled: true,
  },
  {
    id: "security",
    label: "账号治理",
    parent: null,
    path: "/security",
    permissions: [
      "SECURITY_POLICY_VIEW",
      "AUDIT_LOG_VIEW",
      "PRIVACY_REQUEST",
      "PRIVACY_APPROVE",
    ],
    enabled: true,
  },
] as const;

export type NavigationItem = (typeof navigationConfig)[number]["id"];

export function canViewPage(
  item: (typeof navigationConfig)[number],
  permissions?: readonly string[],
) {
  return (
    permissions !== undefined &&
    (permissions.includes("ALL_PERMISSIONS") ||
      item.permissions.some((p) => permissions.includes(p)))
  );
}
