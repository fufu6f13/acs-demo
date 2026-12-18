import { useTranslation } from "react-i18next";
import { ApiError, getErrorText, LocalizedError } from "../api/client";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import Pagination from "../layouts/Pagination";
// 【暂停登录】原会话失效及 Preview 判断。
// import { ApiError } from "../api/client";
// import { isUserPreviewEnabled } from "../api/userApi";
import {
  getDailyAttendance,
  exportAttendance,
  type Attendance,
  type AttendanceQuery,
} from "../api/attendanceApi";

// 【暂停登录】保留原页面认证参数。
// type Props = {
//   token?: string;
//   preview?: boolean;
//   permissions?: string[];
//   onUnauthorized?: () => void;
// };
type Props = {
  token?: string;
  permissions?: string[];
  onUnauthorized?: () => void;
  onBreadcrumbChange?: (label: string) => void;
};

// 待 Go 确认导出接口已实现后启用。
const exportEnabled: boolean = false;

const statuses = {
  NORMAL: "attendance.status.NORMAL",
  LATE: "attendance.status.LATE",
  EARLY_LEAVE: "attendance.status.EARLY_LEAVE",
  ABSENT: "attendance.status.ABSENT",
  HOLIDAY: "attendance.status.HOLIDAY",
};
const show = (v: unknown) => (v == null || v === "" ? "—" : String(v));
const time = (v: string | null | undefined, locale: string) =>
  v && Number.isFinite(Date.parse(v))
    ? new Date(v).toLocaleString(locale)
    : "—";
const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};
const message = (e: unknown): string | Error =>
  e instanceof Error ? e : "attendance.error.failed";

// 沿用 UsersPage 的原生 dialog 与公共抽屉样式。
function Overlay({
  title,
  close,
  children,
  dialog = false,
  busy = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  dialog?: boolean;
  busy?: boolean;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none bg-transparent p-0 text-primary backdrop:bg-overlay"
      onCancel={(e) => {
        e.preventDefault();
        if (dialog && !busy) close();
      }}
    >
      <div
        className={`flex h-full ${dialog ? "items-center justify-center" : "justify-end"}`}
      >
        <section className={dialog ? "acs-dialog" : "acs-drawer"}>
          <header className="acs-drawer-header">
            <h2 className="acs-title">{title}</h2>
            <button
              type="button"
              className="acs-icon-btn acs-close-btn"
              aria-label={t("devices.close")}
              disabled={busy}
              onClick={close}
            >
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </header>
          {children}
        </section>
      </div>
    </dialog>
  );
}

// 【暂停登录】原组件入口及权限判断。
// export default function AttendancePage({
//   token,
//   preview = false,
//   permissions = [],
//   onUnauthorized,
// }: Props) {
//   const previewAdmin = !token && preview && isUserPreviewEnabled();
//   const canRead =
//     previewAdmin ||
//     (Boolean(token) &&
//       (permissions.includes("ALL_PERMISSIONS") ||
//         permissions.includes("ATTENDANCE_READ")));
// 恢复正式登录；身份或权限变化时重置页面状态。
export default function AttendancePage(props: Props) {
  const scope = JSON.stringify([
    props.token,
    [...(props.permissions ?? [])].sort(),
  ]);
  return <AttendancePageContent key={scope} {...props} />;
}

function AttendancePageContent({
  token,
  permissions = [],
  onUnauthorized,
  onBreadcrumbChange,
}: Props) {
  const canRead =
    Boolean(token) &&
    (permissions.includes("ALL_PERMISSIONS") ||
      permissions.includes("ATTENDANCE_READ"));
  // Demo 暂限超级管理员；正式版应按 data_scopes 判断 ALL。
  // const canIncludeUnassigned =
  //   canRead && permissions.includes("ALL_PERMISSIONS");
  const { t, i18n } = useTranslation();

  // 与系统状态页面一致，同步公共面包屑。
  useLayoutEffect(() => {
    onBreadcrumbChange?.(t("attendance.title"));
  }, [t, onBreadcrumbChange]);
  const locale = i18n.resolvedLanguage || i18n.language;
  const renderMessage = (value: string | Error) =>
    typeof value === "string"
      ? value
        ? t(value)
        : ""
      : getErrorText(t, value);
  const statusLabel = (value?: keyof typeof statuses | null) =>
    value && statuses[value] ? t(statuses[value]) : "—";
  const [filters, setFilters] = useState<AttendanceQuery>(() => ({
    work_date: today(),
  }));
  const [localFilters, setLocalFilters] = useState({ keyword: "", status: "" });
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [result, setResult] = useState<{
    key: string;
    rows: Attendance[];
    error: string | Error;
  } | null>(null);
  const [detail, setDetail] = useState<Attendance | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | Error>("");
  const exportRequest = useRef<AbortController | null>(null);
  // const listKey = JSON.stringify([token, filters, revision]);
  const listKey = JSON.stringify([token, filters, revision]);
  // const current = canRead && result?.key === listKey ? result : null;
  const current = canRead && result?.key === listKey ? result : null;
  const rows = current?.rows ?? [];
  // const loading = canRead && current === null;
  const loading = canRead && current === null;
  const error = current?.error ?? "";
  const filteredRows = rows.filter((r) => {
    const keyword = localFilters.keyword;
    return (
      (!keyword ||
        (r.display_name ?? "").toLowerCase().includes(keyword) ||
        (r.emp_no ?? "").toLowerCase().includes(keyword)) &&
      (!localFilters.status || r.attendance_status === localFilters.status)
    );
  });
  const visible = filteredRows.slice((page - 1) * pageSize, page * pageSize);

  // useEffect(() => () => exportRequest.current?.abort(), [token, canRead]);
  useEffect(() => () => exportRequest.current?.abort(), [token, canRead]);
  useEffect(() => {
    if (!canRead || !token) return;
    const c = new AbortController();
    // getDailyAttendance(token, filters, c.signal)
    getDailyAttendance(token, filters, c.signal)
      .then((r) => {
        if (c.signal.aborted) return;
        if (!Array.isArray(r))
          throw new LocalizedError("attendance.error.invalidList");
        setResult({ key: listKey, rows: r, error: "" });
        setPage(1);
      })
      .catch((e) => {
        if (c.signal.aborted) return;
        setResult({ key: listKey, rows: [], error: message(e) });
        if (e instanceof ApiError && e.status === 401) onUnauthorized?.();
      });
    return () => c.abort();
    // }, [token, canRead, filters, listKey, onUnauthorized]);
  }, [token, canRead, filters, listKey, onUnauthorized]);

  function query(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canRead) return;
    const form = new FormData(e.currentTarget);
    const dept = String(form.get("dept_id") ?? "");
    setLocalFilters({
      keyword: String(form.get("keyword") ?? "")
        .trim()
        .toLowerCase(),
      status: String(form.get("attendance_status") ?? ""),
    });
    setFilters({
      work_date: String(form.get("work_date")),
      ...(dept ? { dept_id: Number(dept) } : {}),
      // ...(canIncludeUnassigned && form.get("include_unassigned") === "on"
      //   ? { include_unassigned: true }
      //   : {}),
    });
    setDetail(null);
    setPage(1);
    setRevision((v) => v + 1);
  }

  async function download(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // if (!canRead || exportRequest.current) return;
    if (!canRead || !token || !exportEnabled || exportRequest.current) return;
    const form = new FormData(e.currentTarget);
    const start_date = String(form.get("start_date"));
    const end_date = String(form.get("end_date"));
    if (start_date > end_date) {
      setExportError("attendance.error.invalidRange");
      return;
    }
    const c = new AbortController();
    exportRequest.current = c;
    setExporting(true);
    setExportError("");
    try {
      const blob = await exportAttendance(
        token,
        { start_date, end_date, dept_id: filters.dept_id },
        c.signal,
      );
      if (c.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `attendance_${start_date}_${end_date}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setExportOpen(false);
    } catch (e) {
      if (!c.signal.aborted) {
        setExportError(message(e));
        if (e instanceof ApiError && e.status === 401) onUnauthorized?.();
      }
    } finally {
      exportRequest.current = null;
      setExporting(false);
    }
  }

  return (
    <section aria-label={t("attendance.title")} className="acs-panel acs-page">
      <div className="acs-panel-header acs-panel-header-tabs">
        <button
          type="button"
          aria-pressed={true}
          className="acs-tab acs-tab-active"
        >
          {t("attendance.title")}
        </button>
        {/* <button
          type="button"
          className="acs-refresh-btn ml-auto"
          title={t("devices.refresh")}
          aria-label={t("devices.refresh")}
          // disabled={!canRead || loading}
          disabled={!canRead || loading}
          onClick={() => setRevision((v) => v + 1)}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={loading ? "animate-spin" : ""}
            aria-hidden="true"
          >
            <path d="M20 7v5h-5M4 17v-5h5M6 7a8 8 0 0 1 13 1l1 4M18 17a8 8 0 0 1-13-1l-1-4" />
          </svg>
        </button> */}
      </div>
      <form
        className="acs-filter-bar"
        onSubmit={query}
        onReset={() => {
          setFilters({ work_date: today() });
          setLocalFilters({ keyword: "", status: "" });
          setDetail(null);
          setPage(1);
          setRevision((v) => v + 1);
        }}
      >
        <input
          className="acs-control"
          type="date"
          name="work_date"
          aria-label={t("attendance.workDate")}
          defaultValue={today()}
          required
        />
        <input
          className="acs-control"
          name="dept_id"
          type="number"
          min={1}
          step={1}
          aria-label={t("users.deptId")}
          placeholder={t("users.deptId")}
        />
        <input
          className="acs-control"
          name="keyword"
          aria-label={t("attendance.searchPlaceholder")}
          placeholder={t("attendance.searchPlaceholder")}
        />
        <select
          className="acs-control"
          name="attendance_status"
          aria-label={t("attendance.statusLabel")}
        >
          <option value="">{t("devices.allStatuses")}</option>
          {Object.entries(statuses).map(([key, label]) => (
            <option key={key} value={key}>
              {t(label)}
            </option>
          ))}
        </select>
        <div className="acs-filter-actions sm:col-span-2 xl:col-span-1 xl:justify-self-end whitespace-nowrap">
          {/* <button className="acs-btn-primary" disabled={!canRead}> */}
          <button className="acs-btn-primary" disabled={!canRead}>
            {t("devices.query")}
          </button>
          <button type="reset" className="acs-btn-outline">
            {t("devices.reset")}
          </button>
          {exportEnabled && (
            <button
              type="button"
              className="acs-btn-outline"
              disabled={!canRead}
              onClick={() => {
                setExportError("");
                setExportOpen(true);
              }}
            >
              {t("attendance.exportReport")}
            </button>
          )}
        </div>
        {/* {canIncludeUnassigned && (
          <label className="col-span-full inline-flex items-center gap-2 whitespace-nowrap">
            <input type="checkbox" name="include_unassigned" />
            <span>{t("attendance.includeUnassigned")}</span>
          </label>
        )} */}
      </form>
      {error && (
        <p role="alert" className="acs-alert-danger">
          {renderMessage(error)}
        </p>
      )}
      {/* 【暂停登录】原未登录提示。
      {!canRead ? (
        <p className="py-5 text-secondary">
          请正式登录并取得考勤读取权限后操作。
        </p>
      ) : loading ? (
      */}
      {!canRead ? (
        <p className="py-5 text-secondary">{t("api.forbidden")}</p>
      ) : loading ? (
        <p role="status" className="py-5 text-secondary">
          {t("attendance.loading")}
        </p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="acs-data-table">
              <thead>
                <tr>
                  {[
                    "attendance.empNo",
                    "attendance.displayName",
                    "attendance.workDate",
                    "attendance.firstIn",
                    "attendance.lastOut",
                    "attendance.duration",
                    "attendance.lateMinutes",
                    "attendance.earlyMinutes",
                    "attendance.statusLabel",
                    "devices.actions",
                  ].map((h) => (
                    <th key={h} scope="col">
                      {t(h)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((r, i) => (
                  <tr key={`${r.user_uuid}-${r.work_date}-${i}`}>
                    <td>{show(r.emp_no)}</td>
                    <td>{show(r.display_name)}</td>
                    <td className="whitespace-nowrap">{show(r.work_date)}</td>
                    <td className="whitespace-nowrap">
                      {time(r.first_in_time, locale)}
                    </td>
                    <td className="whitespace-nowrap">
                      {time(r.last_out_time, locale)}
                    </td>
                    <td>{show(r.total_duration_min)}</td>
                    <td>{show(r.late_minutes)}</td>
                    <td>{show(r.early_leave_minutes)}</td>
                    <td>
                      <span
                        className={`acs-status ${r.attendance_status === "NORMAL" ? "text-success" : r.attendance_status === "ABSENT" ? "text-danger" : r.attendance_status === "LATE" || r.attendance_status === "EARLY_LEAVE" ? "text-warning" : "text-secondary"}`}
                      >
                        {statusLabel(r.attendance_status)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap">
                      <button
                        type="button"
                        className="acs-btn-outline !bg-transparent"
                        onClick={() => setDetail(r)}
                      >
                        {t("devices.detail")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!filteredRows.length && !error && (
            <p className="py-5 text-center text-sm text-secondary">
              {t("attendance.empty")}
            </p>
          )}
          <Pagination
            page={page}
            pageSize={pageSize}
            total={filteredRows.length}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </>
      )}
      {/* {canRead && detail && ( */}
      {canRead && detail && (
        <Overlay title={t("attendance.detail")} close={() => setDetail(null)}>
          <dl className="acs-detail-grid">
            {(
              [
                ["attendance.userUuid", detail.user_uuid],
                ["attendance.empNo", detail.emp_no],
                ["attendance.displayName", detail.display_name],
                ["attendance.workDate", detail.work_date],
                ["attendance.firstInTime", time(detail.first_in_time, locale)],
                ["attendance.lastOutTime", time(detail.last_out_time, locale)],
                ["attendance.duration", detail.total_duration_min],
                [
                  "attendance.statusLabel",
                  statusLabel(detail.attendance_status),
                ],
                ["attendance.lateMinutes", detail.late_minutes],
                ["attendance.earlyMinutes", detail.early_leave_minutes],
              ] as [string, unknown][]
            ).map(([k, v]) => (
              <div key={k}>
                <dt>{t(k)}</dt>
                <dd>{show(v)}</dd>
              </div>
            ))}
          </dl>
        </Overlay>
      )}
      {/* {canRead && exportOpen && ( */}
      {exportEnabled && canRead && exportOpen && (
        <Overlay
          title={t("attendance.exportReport")}
          dialog
          busy={exporting}
          close={() => setExportOpen(false)}
        >
          <form className="acs-form" onSubmit={(e) => void download(e)}>
            <label className="acs-label">
              {t("attendance.startDate")}
              <input
                className="acs-control"
                type="date"
                name="start_date"
                defaultValue={filters.work_date}
                required
                disabled={exporting}
              />
            </label>
            <label className="acs-label">
              {t("attendance.endDate")}
              <input
                className="acs-control"
                type="date"
                name="end_date"
                defaultValue={filters.work_date}
                required
                disabled={exporting}
              />
            </label>
            <p className="text-sm text-secondary">
              {t("users.dept")}：
              {filters.dept_id ?? t("attendance.allDepartments")}
            </p>
            {exportError && (
              <p role="alert" className="acs-alert-danger">
                {renderMessage(exportError)}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="acs-btn-outline"
                disabled={exporting}
                onClick={() => setExportOpen(false)}
              >
                {t("devices.cancel")}
              </button>
              <button className="acs-btn-primary" disabled={exporting}>
                {exporting ? t("attendance.exporting") : t("attendance.export")}
              </button>
            </div>
          </form>
        </Overlay>
      )}
    </section>
  );
}
