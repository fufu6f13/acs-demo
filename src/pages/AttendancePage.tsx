import { useTranslation } from "react-i18next";
import { getErrorText, LocalizedError } from "../api/client";
import {
  useEffect,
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
              className="acs-btn-outline !bg-transparent"
              aria-label={t("devices.close")}
              disabled={busy}
              onClick={close}
            >
              X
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
// 【Demo】直接初始化考勤页面，接口授权仍由 Go 负责。
export default function AttendancePage() {
  const { t, i18n } = useTranslation();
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
  const listKey = JSON.stringify([filters, revision]);
  // const current = canRead && result?.key === listKey ? result : null;
  const current = result?.key === listKey ? result : null;
  const rows = current?.rows ?? [];
  // const loading = canRead && current === null;
  const loading = current === null;
  const error = current?.error ?? "";
  const visible = rows.slice((page - 1) * pageSize, page * pageSize);

  // useEffect(() => () => exportRequest.current?.abort(), [token, canRead]);
  useEffect(() => () => exportRequest.current?.abort(), []);
  useEffect(() => {
    // if (!canRead) return;
    const c = new AbortController();
    // getDailyAttendance(token, filters, c.signal)
    getDailyAttendance(undefined, filters, c.signal)
      .then((r) => {
        if (c.signal.aborted) return;
        if (!Array.isArray(r))
          throw new LocalizedError(
            "attendance.error.invalidList",
          );
        setResult({ key: listKey, rows: r, error: "" });
        setPage(1);
      })
      .catch((e) => {
        if (c.signal.aborted) return;
        setResult({ key: listKey, rows: [], error: message(e) });
        // if (token && e instanceof ApiError && e.status === 401)
        //   onUnauthorized?.();
      });
    return () => c.abort();
    // }, [token, canRead, filters, listKey, onUnauthorized]);
  }, [filters, listKey]);

  function query(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const dept = String(form.get("dept_id") ?? "");
    setFilters({
      work_date: String(form.get("work_date")),
      ...(dept ? { dept_id: Number(dept) } : {}),
    });
    setPage(1);
    setRevision((v) => v + 1);
  }

  async function download(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // if (!canRead || exportRequest.current) return;
    if (exportRequest.current) return;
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
        // token,
        undefined,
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
        // if (token && e instanceof ApiError && e.status === 401)
        //   onUnauthorized?.();
      }
    } finally {
      exportRequest.current = null;
      setExporting(false);
    }
  }

  return (
    <section aria-label={t("attendance.title")} className="acs-panel acs-page">
      <div className="acs-panel-header">
        <h2 className="acs-title">{t("attendance.title")}</h2>
        <button
          type="button"
          className="acs-refresh-btn ml-auto"
          title={t("devices.refresh")}
          aria-label={t("devices.refresh")}
          // disabled={!canRead || loading}
          disabled={loading}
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
        </button>
      </div>
      <form
        className="acs-filter-bar"
        onSubmit={query}
        onReset={() => {
          setFilters({ work_date: today() });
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
        <div className="acs-filter-actions sm:col-span-2 xl:col-span-3 xl:justify-self-end whitespace-nowrap">
          {/* <button className="acs-btn-primary" disabled={!canRead}> */}
          <button className="acs-btn-primary">{t("devices.query")}</button>
          <button type="reset" className="acs-btn-outline">
            {t("devices.reset")}
          </button>
          <button
            type="button"
            className="acs-btn-outline"
            // disabled={!canRead}
            onClick={() => {
              setExportError("");
              setExportOpen(true);
            }}
          >
            {t("attendance.exportReport")}
          </button>
        </div>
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
      {loading ? (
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
                    "users.userId",
                    "attendance.workDate",
                    "attendance.firstIn",
                    "attendance.lastOut",
                    "attendance.duration",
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
                  <tr key={`${r.user_id}-${r.work_date}-${i}`}>
                    <td>{show(r.user_id)}</td>
                    <td className="whitespace-nowrap">{show(r.work_date)}</td>
                    <td className="whitespace-nowrap">
                      {time(r.first_in_time, locale)}
                    </td>
                    <td className="whitespace-nowrap">
                      {time(r.last_out_time, locale)}
                    </td>
                    <td>{show(r.total_duration_min)}</td>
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
          {!rows.length && !error && (
            <p className="py-5 text-center text-sm text-secondary">
              {t("attendance.empty")}
            </p>
          )}
          <Pagination
            page={page}
            pageSize={pageSize}
            total={rows.length}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </>
      )}
      {/* {canRead && detail && ( */}
      {detail && (
        <Overlay title={t("attendance.detail")} close={() => setDetail(null)}>
          <dl className="acs-detail-grid">
            {(
              [
                ["users.userId", detail.user_id],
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
      {exportOpen && (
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
