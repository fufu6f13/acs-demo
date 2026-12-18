export const navigationConfig = [
  {
    id: "monitor",
    label: "navigation.monitor",
    parent: null,
    path: "/monitor",
    permissions: ["MONITOR_VIEW"],
    enabled: true,
  },
  {
    id: "users",
    label: "navigation.users",
    parent: null,
    path: "/users",
    permissions: ["USER_READ"],
    enabled: true,
  },
  {
    id: "doors",
    label: "navigation.doors",
    parent: null,
    path: "/doors",
    permissions: ["DOOR_READ"],
    enabled: true,
  },
  {
    id: "access-groups",
    label: "navigation.access-groups",
    parent: null,
    path: "/access-groups",
    permissions: ["GROUP_READ", "SCHEDULE_READ"],
    enabled: true,
  },
  {
    id: "attendance",
    label: "navigation.attendance",
    parent: null,
    path: "/attendance",
    permissions: ["ATTENDANCE_READ"],
    enabled: true,
  },
  {
    id: "settings",
    label: "navigation.settings",
    parent: null,
    path: "/settings",
    permissions: ["SECURITY_POLICY_VIEW", "AUDIT_LOG_VIEW"],
    enabled: true,
  },
  {
    id: "security",
    label: "navigation.security",
    parent: null,
    path: "/security",
    permissions: [
      // "SECURITY_POLICY_VIEW",
      // "AUDIT_LOG_VIEW",
      // "PRIVACY_REQUEST",
      // "PRIVACY_APPROVE",
      "ALL_PERMISSIONS",
    ],
    enabled: true,
  },
] as const;

export type NavigationItem = (typeof navigationConfig)[number]["id"];

export function canViewPage(
  item: (typeof navigationConfig)[number],
  permissions: readonly string[]=[], // 暂停登录后的菜单权限判断。
  // _permissions?: readonly string[], // 暂时兼容 Navigation.tsx 中原有的调用参数。
) {
  // 【暂停登录】保留原有 JWT 权限码判断，正式登录恢复后取消注释。
  
  return (
    item.enabled &&
    (permissions.includes("ALL_PERMISSIONS") ||
      item.permissions.some((p) => permissions.includes(p)))
  );
  

  // 【Demo】菜单只根据 enabled 显示，不代表拥有后端 API 操作权限。
  // return item.enabled;
}
