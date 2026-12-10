import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import Pagination from "../layouts/Pagination";
import { ApiError } from "../api/client";
import { isUserPreviewEnabled } from "../api/userApi";
import {
  getDailyAttendance,
  exportAttendance,
  type Attendance,
  type AttendanceQuery,
} from "../api/attendanceApi";

type Props = {
  token?: string;
  preview?: boolean;
  permissions?: string[];
  onUnauthorized?: () => void;
};
const statuses = {
  NORMAL: "正常",
  LATE: "迟到",
  EARLY_LEAVE: "早退",
  ABSENT: "缺勤",
  HOLIDAY: "休假",
};
const show = (v: unknown) => (v == null || v === "" ? "—" : String(v));
const time = (v?: string | null) =>
  v && Number.isFinite(Date.parse(v))
    ? new Date(v).toLocaleString("zh-CN")
    : "—";
const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};
const message = (e: unknown) => (e instanceof Error ? e.message : "操作失败。");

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

export default function AttendancePage({
  token,
  preview = false,
  permissions = [],
  onUnauthorized,
}: Props) {
  const previewAdmin = !token && preview && isUserPreviewEnabled();
  const canRead =
    previewAdmin ||
    (Boolean(token) &&
      (permissions.includes("ALL_PERMISSIONS") ||
        permissions.includes("ATTENDANCE_READ")));
  const [filters, setFilters] = useState<AttendanceQuery>(() => ({
    work_date: today(),
  }));
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [result, setResult] = useState<{
    key: string;
    rows: Attendance[];
    error: string;
  } | null>(null);
  const [detail, setDetail] = useState<Attendance | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const exportRequest = useRef<AbortController | null>(null);
  const listKey = JSON.stringify([token, filters, revision]);
  const current = canRead && result?.key === listKey ? result : null;
  const rows = current?.rows ?? [];
  const loading = canRead && current === null;
  const error = current?.error ?? "";
  const visible = rows.slice((page - 1) * pageSize, page * pageSize);

  useEffect(() => () => exportRequest.current?.abort(), [token, canRead]);
  useEffect(() => {
    if (!canRead) return;
    const c = new AbortController();
    getDailyAttendance(token, filters, c.signal)
      .then((r) => {
        if (c.signal.aborted) return;
        if (!Array.isArray(r)) throw new Error("考勤列表响应格式异常。");
        setResult({ key: listKey, rows: r, error: "" });
        setPage(1);
      })
      .catch((e) => {
        if (c.signal.aborted) return;
        setResult({ key: listKey, rows: [], error: message(e) });
        if (token && e instanceof ApiError && e.status === 401)
          onUnauthorized?.();
      });
    return () => c.abort();
  }, [token, canRead, filters, listKey, onUnauthorized]);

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
    if (!canRead || exportRequest.current) return;
    const form = new FormData(e.currentTarget);
    const start_date = String(form.get("start_date"));
    const end_date = String(form.get("end_date"));
    if (start_date > end_date) {
      setExportError("结束日期不能早于开始日期。");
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
        if (token && e instanceof ApiError && e.status === 401)
          onUnauthorized?.();
      }
    } finally {
      exportRequest.current = null;
      setExporting(false);
    }
  }

  return (
    <section aria-label="考勤报表" className="acs-panel acs-page">
      <div className="acs-panel-header">
        <h2 className="acs-title">考勤报表</h2>
        <button
          type="button"
          className="acs-refresh-btn ml-auto"
          title="刷新列表"
          aria-label="刷新列表"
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
          aria-label="工作日期"
          defaultValue={today()}
          required
        />
        <input
          className="acs-control"
          name="dept_id"
          type="number"
          min={1}
          step={1}
          aria-label="部门 ID"
          placeholder="部门 ID"
        />
        <div className="acs-filter-actions sm:col-span-2 xl:col-span-3 xl:justify-self-end whitespace-nowrap">
          <button className="acs-btn-primary" disabled={!canRead}>
            查询
          </button>
          <button type="reset" className="acs-btn-outline">
            重置
          </button>
          <button
            type="button"
            className="acs-btn-outline"
            disabled={!canRead}
            onClick={() => {
              setExportError("");
              setExportOpen(true);
            }}
          >
            导出报表
          </button>
        </div>
      </form>
      {error && (
        <p role="alert" className="acs-alert-danger">
          {error}
        </p>
      )}
      {!canRead ? (
        <p className="py-5 text-secondary">
          请正式登录并取得考勤读取权限后操作。
        </p>
      ) : loading ? (
        <p role="status" className="py-5 text-secondary">
          正在读取考勤记录…
        </p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="acs-data-table">
              <thead>
                <tr>
                  {[
                    "人员 ID",
                    "工作日期",
                    "首次进入",
                    "最后离开",
                    "出勤时长（分钟）",
                    "考勤状态",
                    "操作",
                  ].map((h) => (
                    <th key={h} scope="col">
                      {h}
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
                      {time(r.first_in_time)}
                    </td>
                    <td className="whitespace-nowrap">
                      {time(r.last_out_time)}
                    </td>
                    <td>{show(r.total_duration_min)}</td>
                    <td>
                      <span
                        className={`acs-status ${r.attendance_status === "NORMAL" ? "text-success" : r.attendance_status === "ABSENT" ? "text-danger" : r.attendance_status === "LATE" || r.attendance_status === "EARLY_LEAVE" ? "text-warning" : "text-secondary"}`}
                      >
                        {show(
                          r.attendance_status && statuses[r.attendance_status],
                        )}
                      </span>
                    </td>
                    <td className="whitespace-nowrap">
                      <button
                        type="button"
                        className="acs-btn-outline !bg-transparent"
                        onClick={() => setDetail(r)}
                      >
                        详情
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!rows.length && !error && (
            <p className="py-5 text-center text-sm text-secondary">
              暂无考勤记录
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
      {canRead && detail && (
        <Overlay title="考勤详情" close={() => setDetail(null)}>
          <dl className="acs-detail-grid">
            {(
              [
                ["人员 ID", detail.user_id],
                ["工作日期", detail.work_date],
                ["首次进入时间", time(detail.first_in_time)],
                ["最后离开时间", time(detail.last_out_time)],
                ["出勤时长（分钟）", detail.total_duration_min],
                [
                  "考勤状态",
                  detail.attendance_status &&
                    statuses[detail.attendance_status],
                ],
                ["迟到（分钟）", detail.late_minutes],
                ["早退（分钟）", detail.early_leave_minutes],
              ] as [string, unknown][]
            ).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{show(v)}</dd>
              </div>
            ))}
          </dl>
        </Overlay>
      )}
      {canRead && exportOpen && (
        <Overlay
          title="导出报表"
          dialog
          busy={exporting}
          close={() => setExportOpen(false)}
        >
          <form className="acs-form" onSubmit={(e) => void download(e)}>
            <label className="acs-label">
              开始日期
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
              结束日期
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
              部门：{filters.dept_id ?? "全部部门"}
            </p>
            {exportError && (
              <p role="alert" className="acs-alert-danger">
                {exportError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="acs-btn-outline"
                disabled={exporting}
                onClick={() => setExportOpen(false)}
              >
                取消
              </button>
              <button className="acs-btn-primary" disabled={exporting}>
                {exporting ? "正在导出…" : "导出"}
              </button>
            </div>
          </form>
        </Overlay>
      )}
    </section>
  );
}
