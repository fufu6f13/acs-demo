import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import Pagination from "../layouts/Pagination";
import { ApiError, LocalizedError, getErrorText } from "../api/client";
import {
  listAccessGroups,
  createAccessGroup,
  getAccessGroup,
  updateAccessGroup,
  deleteAccessGroup,
  type AccessGroup,
  type CreateAccessGroupRequest,
  listAccessSchedules,
  createAccessSchedule,
  updateAccessSchedule,
  deleteAccessSchedule,
  type AccessSchedule,
  type AccessScheduleSlot,
  type CreateAccessScheduleRequest,
} from "../api/accessGroupApi";
import { listUsers, getUser } from "../api/userApi";
import { listDoors } from "../api/deviceApi";

type Props = {
  token?: string;
  permissions?: string[];
  onUnauthorized?: () => void;
  onBreadcrumbChange?: (label: string) => void;
};
type Mode = "create" | "detail" | "edit";
type Tab = "groups" | "schedules";
const tabs = [
  { id: "groups", label: "accessSchedules.groupsTab" },
  { id: "schedules", label: "accessSchedules.title" },
] as const;
type Kind = "user" | "door";
type Row = { id: string; name: string; extra: string };
type FormState = {
  group_name: string;
  description: string;
  user_ids: string[];
  door_bindings: { door_id: number; schedule_id: number | null }[];
};
const initialForm: FormState = {
  group_name: "",
  description: "",
  user_ids: [],
  door_bindings: [],
};
const show = (v: unknown) => (v == null || v === "" ? "—" : String(v));
const message = (e: unknown) =>
  e instanceof Error ? e : new LocalizedError("accessGroups.error");
function unauthorized(e: unknown, cb?: () => void) {
  if (e instanceof ApiError && e.status === 401) cb?.();
}
function Overlay({
  title,
  children,
  close,
  busy = false,
  wide = false,
  dialog = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
  wide?: boolean;
  dialog?: boolean;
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
        e.stopPropagation();
        if (!busy) close();
      }}
    >
      <div
        className={`flex h-full ${dialog ? "items-center justify-center" : "justify-end"}`}
      >
        <section
          className={
            dialog ? "acs-dialog" : `acs-drawer ${wide ? "max-w-3xl" : ""}`
          }
        >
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
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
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
async function userPage(
  token: string,
  keyword: string,
  page: number,
  pageSize: number,
  signal: AbortSignal,
) {
  const r = await listUsers(
    token,
    { keyword: keyword || undefined, page, page_size: pageSize },
    signal,
  );
  if (!Array.isArray(r?.items) || typeof r.total !== "number" || r.total < 0)
    throw new LocalizedError("accessGroups.invalidList");
  const rows = r.items.flatMap((u) =>
    u.user_id
      ? [{ id: u.user_id, name: show(u.name), extra: show(u.emp_no) }]
      : [],
  );
  return { rows, total: r.total };
}
async function doorRows(token: string, signal: AbortSignal): Promise<Row[]> {
  const r = await listDoors(token, signal);
  if (!Array.isArray(r)) throw new LocalizedError("accessGroups.invalidList");
  return r.flatMap((d) =>
    typeof d.door_id === "number"
      ? [{ id: String(d.door_id), name: show(d.door_name), extra: "" }]
      : [],
  );
}
function SelectionDrawer({
  kind,
  token,
  ids,
  cache,
  remember,
  close,
  confirm,
  onUnauthorized,
  readOnly,
  selectedOnly,
  renderSchedule,
}: {
  kind: Kind;
  token: string;
  ids: string[];
  cache: Map<string, Row>;
  remember: (rows: Row[]) => void;
  close: () => void;
  confirm: (ids: string[], changes?: Record<string, number>) => void;
  onUnauthorized?: () => void;
  readOnly: boolean;
  selectedOnly: boolean;
  renderSchedule?: (
    id: string,
    value?: number,
    onChange?: (value: number) => void,
    disabled?: boolean,
  ) => ReactNode;
}) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState(() => new Set(ids));
  const [scheduleChanges, setScheduleChanges] = useState<
    Record<string, number>
  >({});
  const [only, setOnly] = useState(selectedOnly || readOnly);
  const [keyword, setKeyword] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [revision, setRevision] = useState(0);
  const request = useRef<AbortController | null>(null);
  const allRequest = useRef<AbortController | null>(null);
  const cacheRef = useRef(cache);
  const rememberRef = useRef(remember);

  useEffect(() => {
    cacheRef.current = cache;
    rememberRef.current = remember;
  }, [cache, remember]);
  const selectedKey = only ? JSON.stringify([...selected]) : "";
  useEffect(() => () => allRequest.current?.abort(), []);
  useEffect(() => {
    const c = new AbortController();
    request.current = c;
    setLoading(true);
    setError(null);
    setRows([]);
    async function load() {
      if (only) {
        const all: string[] = JSON.parse(selectedKey);
        const filtered = all.filter((id) => {
          const row = cacheRef.current.get(id);
          return (
            !query ||
            `${id} ${row?.name ?? ""} ${row?.extra ?? ""}`
              .toLowerCase()
              .includes(query.toLowerCase())
          );
        });
        const last = Math.max(1, Math.ceil(filtered.length / pageSize));
        if (page > last) {
          setPage(last);
          return;
        }
        const visible = filtered.slice((page - 1) * pageSize, page * pageSize);
        const result: Row[] = [];
        for (const id of visible) {
          let row = cacheRef.current.get(id);
          if (!row && kind === "user") {
            try {
              const u = await getUser(token, id, c.signal);
              if (u) row = { id, name: show(u.name), extra: show(u.emp_no) };
            } catch (e) {
              if (
                c.signal.aborted ||
                !(e instanceof ApiError) ||
                e.status !== 404
              )
                throw e;
            }
          }
          result.push(row ?? { id, name: "—", extra: "—" });
        }
        if (!c.signal.aborted) {
          rememberRef.current(result);
          setRows(result);
          setTotal(filtered.length);
        }
      } else if (kind === "user") {
        const r = await userPage(token, query, page, pageSize, c.signal);
        if (!c.signal.aborted) {
          const last = Math.max(1, Math.ceil(r.total / pageSize));
          if (page > last) {
            setPage(last);
            return;
          }
          rememberRef.current(r.rows);
          setRows(r.rows);
          setTotal(r.total);
        }
      } else {
        const all = await doorRows(token, c.signal);
        const filtered = all.filter((r) =>
          `${r.id} ${r.name}`.toLowerCase().includes(query.toLowerCase()),
        );
        if (!c.signal.aborted) {
          rememberRef.current(all);
          setTotal(filtered.length);
          const last = Math.max(1, Math.ceil(filtered.length / pageSize));
          if (page > last) {
            setPage(last);
            return;
          }
          setRows(filtered.slice((page - 1) * pageSize, page * pageSize));
        }
      }
    }
    load()
      .catch((e) => {
        if (!c.signal.aborted) {
          setError(message(e));
          unauthorized(e, onUnauthorized);
        }
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [
    token,
    kind,
    only,
    selectedKey,
    query,
    page,
    pageSize,
    revision,
    onUnauthorized,
  ]);
  function toggle(items: string[], checked: boolean) {
    setSelected((old) => {
      const next = new Set(old);
      items.forEach((id) => (checked ? next.add(id) : next.delete(id)));
      return next;
    });
  }
  async function selectAll() {
    if (busy || loading || readOnly) return;
    const c = new AbortController();
    allRequest.current = c;
    setBusy(true);
    setError(null);
    try {
      let all: Row[] = [];
      if (kind === "door")
        all = (await doorRows(token, c.signal)).filter((r) =>
          `${r.id} ${r.name}`.toLowerCase().includes(query.toLowerCase()),
        );
      else {
        const seen = new Set<string>();
        let p = 1;
        let expected: number | undefined;
        while (true) {
          const r = await userPage(token, query, p++, 100, c.signal);
          if (expected === undefined) expected = r.total;
          if (r.total !== expected)
            throw new LocalizedError("accessGroups.invalidList");
          for (const row of r.rows) {
            if (seen.has(row.id))
              throw new LocalizedError("accessGroups.invalidList");
            seen.add(row.id);
            all.push(row);
          }
          if (all.length === expected) break;
          if (!r.rows.length || all.length > expected)
            throw new LocalizedError("accessGroups.invalidList");
        }
      }
      if (!c.signal.aborted) {
        remember(all);
        toggle(
          all.map((r) => r.id),
          true,
        );
      }
    } catch (e) {
      if (!c.signal.aborted) {
        setError(message(e));
        unauthorized(e, onUnauthorized);
      }
    } finally {
      if (!c.signal.aborted) setBusy(false);
    }
  }
  return (
    <Overlay
      wide
      title={t(
        kind === "user"
          ? "accessGroups.selectUsers"
          : "accessGroups.selectDoors",
      )}
      close={close}
      busy={busy}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(keyword.trim());
            setPage(1);
            setRevision((v) => v + 1);
          }}
        >
          <input
            className="acs-control !w-60 min-w-0"
            aria-label={t(
              kind === "user"
                ? "users.searchPlaceholder"
                : "accessGroups.doorKeyword",
            )}
            value={keyword}
            disabled={busy}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={t(
              kind === "user"
                ? "users.searchPlaceholder"
                : "accessGroups.doorKeyword",
            )}
          />
          <div className="acs-filter-actions ml-auto shrink-0 flex-nowrap">
            <button type="submit" className="acs-btn-primary" disabled={busy}>
              {t("devices.query")}
            </button>
            <button
              type="button"
              className="acs-btn-outline"
              disabled={busy}
              onClick={() => {
                setKeyword("");
                setQuery("");
                setPage(1);
                setRevision((v) => v + 1);
              }}
            >
              {t("devices.reset")}
            </button>
          </div>
        </form>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>
            {t(
              kind === "user"
                ? "accessGroups.selectedUsers"
                : "accessGroups.selectedDoors",
              { count: selected.size },
            )}
          </span>
          {!readOnly && (
            <>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={only}
                  disabled={busy}
                  onChange={(e) => {
                    setOnly(e.target.checked);
                    setPage(1);
                    setKeyword("");
                    setQuery("");
                  }}
                />
                {t("accessGroups.onlySelected")}
              </label>
              <button
                className="acs-btn-outline ml-auto !border-0 !bg-transparent hover:text-accent"
                disabled={busy || loading || only || !!error}
                onClick={() => void selectAll()}
              >
                {t("accessGroups.selectAllResults")}
              </button>
              <button
                className="acs-btn-outline !border-0 !bg-transparent hover:text-accent"
                disabled={busy}
                onClick={() => setSelected(new Set())}
              >
                {t("accessGroups.clear")}
              </button>
            </>
          )}
        </div>
        {error && (
          <p role="alert" className="acs-alert-danger">
            {getErrorText(t, error)}
          </p>
        )}
        {(loading || busy) && (
          <p role="status" className="text-sm text-secondary">
            {t(kind === "user" ? "users.loadingUsers" : "devices.loadingDoors")}
          </p>
        )}
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="acs-data-table table-fixed [&_td]:py-2">
            <colgroup>
              {!readOnly && <col className="w-[8%]" />}
              <col className={kind === "user" ? "w-[30%]" : "w-[12%]"} />
              <col />
              {kind === "user" && <col className="w-[30%]" />}
              {renderSchedule && <col className="w-[35%]" />}
            </colgroup>
            <thead>
              <tr>
                {!readOnly && (
                  <th>
                    <input
                      type="checkbox"
                      aria-label={t("accessGroups.selectAllResults")}
                      disabled={busy || loading || !rows.length}
                      checked={
                        rows.length > 0 && rows.every((r) => selected.has(r.id))
                      }
                      onChange={(e) =>
                        toggle(
                          rows.map((r) => r.id),
                          e.target.checked,
                        )
                      }
                    />
                  </th>
                )}
                <th>ID</th>
                <th>
                  {kind === "user"
                    ? t("users.name")
                    : t("accessGroups.doorName", { defaultValue: "门点名称" })}
                </th>
                {kind === "user" && <th>{t("users.empNo")}</th>}
                {renderSchedule && <th>{t("accessSchedules.scheduleName")}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  {!readOnly && (
                    <td>
                      <input
                        type="checkbox"
                        aria-label={r.id}
                        checked={selected.has(r.id)}
                        disabled={busy || loading}
                        onChange={(e) => toggle([r.id], e.target.checked)}
                      />
                    </td>
                  )}
                  <td className="break-all">{r.id}</td>
                  <td className="break-words">{r.name}</td>
                  {kind === "user" && <td className="break-all">{r.extra}</td>}
                  {renderSchedule && (
                    <td>
                      {selected.has(r.id)
                        ? renderSchedule(
                            r.id,
                            scheduleChanges[r.id],
                            (value) =>
                              setScheduleChanges((old) => ({
                                ...old,
                                [r.id]: value,
                              })),
                            busy || loading,
                          )
                        : "—"}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div
          className="
  shrink-0 pb-3
  [&_.acs-pagination-row]:flex-nowrap
  [&_.acs-pagination-row]:gap-x-2
  [&_.acs-page-size]:!w-14
  [&_.acs-page-size-label]:gap-1
  [&_.acs-page-btn]:min-w-7
  [&_.acs-page-btn]:px-1.5
  [&_.acs-page-gap]:min-w-7
  [&_.acs-page-gap]:px-1
  [&_.acs-page-nav]:min-w-0
"
        >
          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            onPageChange={(p) => {
              if (!busy) setPage(p);
            }}
            onPageSizeChange={(s) => {
              if (!busy) {
                setPageSize(s);
                setPage(1);
              }
            }}
          />
        </div>
      </div>
      <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border pt-3">
        <button className="acs-btn-outline" disabled={busy} onClick={close}>
          {t("devices.cancel", { defaultValue: "取消" })}
        </button>
        {!readOnly && (
          <button
            className="acs-btn-primary"
            disabled={busy || loading}
            onClick={() => confirm([...selected], scheduleChanges)}
          >
            {t("users.confirm")}
          </button>
        )}
      </div>
    </Overlay>
  );
}

export default function AccessGroupsPage({
  token,
  permissions = [],
  onUnauthorized,
  onBreadcrumbChange,
}: Props) {
  const { t } = useTranslation();
  const canRead =
    permissions.includes("ALL_PERMISSIONS") ||
    permissions.includes("GROUP_READ");
  // 写权限码未核实前仅开放超级管理员写入，避免把读取权限当作写入权限。
  const canWrite = permissions.includes("ALL_PERMISSIONS");
  const [tab, setTab] = useState<Tab>("groups");
  const [schedules, setSchedules] = useState<AccessSchedule[]>([]);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleError, setScheduleError] = useState<Error | null>(null);
  const [groups, setGroups] = useState<AccessGroup[]>([]);
  const [keyword, setKeyword] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [listError, setListError] = useState<Error | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [detail, setDetail] = useState<AccessGroup | null>(null);
  const [form, setForm] = useState<FormState>(initialForm);
  const [selection, setSelection] = useState<{
    kind: Kind;
    only: boolean;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AccessGroup | null>(null);
  const [users, setUsers] = useState(new Map<string, Row>());
  const [doors, setDoors] = useState(new Map<string, Row>());
  const lock = useRef(false);
  const detailRequest = useRef<AbortController | null>(null);
  const title = t("accessGroups.title");
  const tabTitle = t(tab === "groups" ? tabs[0].label : tabs[1].label);
  useEffect(() => {
    onBreadcrumbChange?.(tabTitle);
  }, [tabTitle, onBreadcrumbChange]);
  useEffect(() => {
    if (!token || !canRead || !mode || tab !== "groups") return;
    const c = new AbortController();
    setSchedules([]);
    setScheduleLoading(true);
    setScheduleError(null);
    listAccessSchedules(token, {}, c.signal)
      .then((r) => {
        if (c.signal.aborted) return;
        if (!Array.isArray(r))
          throw new LocalizedError("accessGroups.invalidList");
        setSchedules(r);
      })
      .catch((e) => {
        if (!c.signal.aborted) {
          setScheduleError(message(e));
          unauthorized(e, onUnauthorized);
        }
      })
      .finally(() => {
        if (!c.signal.aborted) setScheduleLoading(false);
      });
    return () => c.abort();
  }, [token, canRead, mode, tab, onUnauthorized]);
  useEffect(() => () => detailRequest.current?.abort(), [token]);
  useEffect(() => {
    if (!token || !canRead || tab !== "groups") return;
    const c = new AbortController();
    setLoading(true);
    setListError(null);
    setGroups([]);
    listAccessGroups(token, { keyword: query || undefined }, c.signal)
      .then((r) => {
        if (c.signal.aborted) return;
        if (!Array.isArray(r))
          throw new LocalizedError("accessGroups.invalidList");
        setGroups(r);
      })
      .catch((e) => {
        if (!c.signal.aborted) {
          setListError(message(e));
          unauthorized(e, onUnauthorized);
        }
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [token, canRead, query, revision, tab, onUnauthorized]);
  function remember(kind: Kind, rows: Row[]) {
    (kind === "user" ? setUsers : setDoors)((old) => {
      const next = new Map(old);
      rows.forEach((r) => next.set(r.id, r));
      return next;
    });
  }
  function close() {
    if (lock.current) return;
    setMode(null);
    setSelection(null);
    setError(null);
    setDetail(null);
  }
  function openCreate() {
    if (!canWrite || busy) return;
    setForm({ ...initialForm, user_ids: [], door_bindings: [] });
    setDetail(null);
    setError(null);
    setMode("create");
  }
  async function openGroup(id: number, edit: boolean) {
    if (!token || lock.current || !canRead || (edit && !canWrite)) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    const c = new AbortController();
    detailRequest.current = c;
    try {
      const r = await getAccessGroup(token, id, c.signal);
      if (c.signal.aborted) return;
      if (
        !r ||
        r.group_id !== id ||
        (edit &&
          (typeof r.version !== "number" ||
            !Array.isArray(r.user_ids) ||
            !Array.isArray(r.door_bindings)))
      )
        throw new LocalizedError("accessGroups.invalidDetail");
      setDetail(r);
      setForm({
        group_name: r.group_name ?? "",
        description: r.description ?? "",
        user_ids: [...(r.user_ids ?? [])],
        door_bindings: (r.door_bindings ?? []).map((b) => ({ ...b })),
      });
      setMode(edit ? "edit" : "detail");
      // 仅加载首屏人员资料；其余在查看全部时按页加载。
      if (
        permissions.includes("ALL_PERMISSIONS") ||
        permissions.includes("USER_READ")
      ) {
        for (const uid of (r.user_ids ?? []).slice(0, 3)) {
          try {
            const u = await getUser(token, uid, c.signal);
            if (u && !c.signal.aborted)
              remember("user", [
                { id: uid, name: show(u.name), extra: show(u.emp_no) },
              ]);
          } catch (e) {
            if (!c.signal.aborted) unauthorized(e, onUnauthorized);
          }
        }
      }
      if (
        (r.door_bindings ?? []).length &&
        (permissions.includes("ALL_PERMISSIONS") ||
          permissions.includes("DOOR_READ"))
      ) {
        try {
          const rows = await doorRows(token, c.signal);
          if (!c.signal.aborted) remember("door", rows);
        } catch (e) {
          if (!c.signal.aborted) unauthorized(e, onUnauthorized);
        }
      }
    } catch (e) {
      if (!c.signal.aborted) {
        setError(message(e));
        unauthorized(e, onUnauthorized);
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function confirm(ids: string[], changes?: Record<string, number>) {
    if (!canWrite || mode === "detail") return;
    if (selection?.kind === "user")
      setForm((old) => ({ ...old, user_ids: [...new Set(ids)] }));
    else
      setForm((old) => ({
        ...old,
        door_bindings: [...new Set(ids)].map((id) => ({
          door_id: Number(id),
          schedule_id:
            changes?.[id] ??
            old.door_bindings.find((b) => b.door_id === Number(id))
              ?.schedule_id ??
            null,
        })),
      }));
    setSelection(null);
  }
  async function saveGroup() {
    if (
      !token ||
      !canWrite ||
      lock.current ||
      !form.group_name.trim() ||
      (mode !== "create" && mode !== "edit")
    )
      return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      const body: CreateAccessGroupRequest = {
        group_name: form.group_name.trim(),
        description: form.description.trim(),
        user_ids: form.user_ids,
        door_bindings: form.door_bindings.map((b) => {
          if (b.schedule_id == null)
            throw new LocalizedError("accessSchedules.requiredSchedule");
          const previous = detail?.door_bindings?.find(
            (item) => item.door_id === b.door_id,
          );
          if (
            previous?.schedule_id !== b.schedule_id &&
            (scheduleLoading ||
              scheduleError ||
              !schedules.some(
                (item) =>
                  item.schedule_id === b.schedule_id && item.is_active === true,
              ))
          )
            throw new LocalizedError("accessSchedules.requiredSchedule");
          return { door_id: b.door_id, schedule_id: b.schedule_id };
        }),
      };
      if (mode === "create") await createAccessGroup(token, body);
      else {
        if (
          typeof detail?.group_id !== "number" ||
          typeof detail.version !== "number"
        )
          throw new LocalizedError("accessGroups.invalidDetail");
        await updateAccessGroup(token, detail.group_id, {
          ...body,
          version: detail.version,
        });
      }
      setMode(null);
      setDetail(null);
      setRevision((v) => v + 1);
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === 9006
          ? new LocalizedError("accessGroups.conflict")
          : message(e),
      );
      unauthorized(e, onUnauthorized);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function removeGroup() {
    if (
      !token ||
      !canWrite ||
      lock.current ||
      typeof deleteTarget?.group_id !== "number"
    )
      return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      await deleteAccessGroup(token, deleteTarget.group_id);
      setDeleteTarget(null);
      setRevision((v) => v + 1);
    } catch (e) {
      setError(message(e));
      unauthorized(e, onUnauthorized);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const currentPage = Math.min(
    page,
    Math.max(1, Math.ceil(groups.length / pageSize)),
  );
  const rows = groups.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );
  const readOnly = mode === "detail" || !canWrite;
  const cancel = t("devices.cancel", { defaultValue: "取消" });
  function renderSchedule(
    id: string,
    value?: number,
    onChange?: (value: number) => void,
    disabled = false,
  ) {
    const schedule =
      value ??
      form.door_bindings.find((b) => String(b.door_id) === id)?.schedule_id;
    if (readOnly || !onChange)
      return show(
        schedules.find((s) => s.schedule_id === schedule)?.schedule_name ??
          schedule,
      );
    return (
      <select
        className="acs-control w-full min-w-0"
        aria-label={t("accessSchedules.scheduleName")}
        value={schedule ?? ""}
        disabled={busy || disabled || scheduleLoading || !!scheduleError}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        <option value="" hidden disabled>
          {t("accessSchedules.selectSchedule")}
        </option>
        {schedules
          .filter(
            (s) =>
              s.schedule_id != null &&
              (s.is_active === true || s.schedule_id === schedule),
          )
          .map((s) => (
            <option
              key={s.schedule_id}
              value={s.schedule_id}
              disabled={s.is_active !== true}
            >
              {show(s.schedule_name ?? s.schedule_code ?? s.schedule_id)}
              {s.is_active === false
                ? ` (${t("accessSchedules.inactive")})`
                : ""}
            </option>
          ))}
        {schedule != null &&
          !schedules.some((s) => s.schedule_id === schedule) && (
            <option value={schedule} disabled>
              {show(schedule)}
            </option>
          )}
      </select>
    );
  }
  return (
    <section aria-label={title} className="acs-panel acs-page">
      <div className="acs-panel-header acs-panel-header-tabs">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`acs-tab ${tab === item.id ? "acs-tab-active" : ""}`}
            aria-current={tab === item.id ? "page" : undefined}
            disabled={busy || !!mode || !!deleteTarget}
            onClick={() => setTab(item.id)}
          >
            {t(item.label)}
          </button>
        ))}
        {/* <button
          type="button"
          className="acs-refresh-btn ml-auto self-center"
          title={t("devices.refresh")}
          aria-label={t("devices.refresh", { defaultValue: "刷新" })}
          disabled={loading || !canRead}
          onClick={() => setRevision((v) => v + 1)}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            className={loading ? "animate-spin" : ""}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M20 7v5h-5M4 17v-5h5M6 7a8 8 0 0 1 13 1l1 4M18 17a8 8 0 0 1-13-1l-1-4" />
          </svg>
        </button> */}
      </div>
      {tab === "groups" ? (
        <>
          <form
            className="acs-filter-bar"
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(keyword.trim());
              setPage(1);
              setRevision((v) => v + 1);
            }}
          >
            <input
              className="acs-control"
              aria-label={t("accessGroups.keyword")}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={t("accessGroups.keyword")}
            />
            <div className="acs-filter-actions xl:col-span-4 xl:justify-self-end whitespace-nowrap">
              <button
                type="submit"
                className="acs-btn-primary"
                disabled={!canRead || loading}
              >
                {t("devices.query")}
              </button>
              <button
                type="button"
                className="acs-btn-outline"
                onClick={() => {
                  setKeyword("");
                  setQuery("");
                  setPage(1);
                  setRevision((v) => v + 1);
                }}
              >
                {t("devices.reset")}
              </button>
              {canWrite && (
                <button
                  type="button"
                  className="acs-btn-primary"
                  disabled={busy}
                  onClick={openCreate}
                >
                  {t("accessGroups.create")}
                </button>
              )}
            </div>
          </form>
          {listError && (
            <p className="acs-alert-danger" role="alert">
              {getErrorText(t, listError)}
            </p>
          )}
          {error && !mode && !deleteTarget && (
            <p className="acs-alert-danger" role="alert">
              {getErrorText(t, error)}
            </p>
          )}
          {!canRead ? (
            <p className="py-5 text-secondary">{t("api.forbidden")}</p>
          ) : loading ? (
            <p role="status" className="py-5 text-secondary">
              {t("accessGroups.loading")}
            </p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="acs-data-table">
                  <thead>
                    <tr>
                      {[
                        "accessGroups.groupId",
                        "accessGroups.groupName",
                        "accessGroups.userCount",
                        "accessGroups.doorCount",
                        "accessGroups.description",
                        "devices.actions",
                      ].map((k) => (
                        <th key={k} scope="col">
                          {t(k)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((g, i) => (
                      <tr key={g.group_id ?? i}>
                        <td>{show(g.group_id)}</td>
                        <td>{show(g.group_name)}</td>
                        <td>{g.user_ids?.length ?? "—"}</td>
                        <td>{g.door_bindings?.length ?? "—"}</td>
                        <td>{show(g.description)}</td>
                        <td className="whitespace-nowrap">
                          <button
                            type="button"
                            className="acs-btn-outline !bg-transparent"
                            disabled={busy || g.group_id == null}
                            onClick={() =>
                              g.group_id != null &&
                              void openGroup(g.group_id, false)
                            }
                          >
                            {t("devices.detail", { defaultValue: "详情" })}
                          </button>
                          {canWrite && (
                            <>
                              <button
                                type="button"
                                className="acs-btn-outline !bg-transparent ml-2"
                                disabled={busy || g.group_id == null}
                                onClick={() =>
                                  g.group_id != null &&
                                  void openGroup(g.group_id, true)
                                }
                              >
                                {t("devices.edit", { defaultValue: "编辑" })}
                              </button>
                              <button
                                type="button"
                                className="acs-btn-outline !bg-transparent ml-2 text-danger"
                                disabled={busy || g.group_id == null}
                                onClick={() => {
                                  setError(null);
                                  setDeleteTarget(g);
                                }}
                              >
                                {t("accessGroups.deleteAction")}
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!rows.length && !listError && (
                <p className="py-5 text-center text-sm text-secondary">
                  {t("accessGroups.empty")}
                </p>
              )}
              <Pagination
                page={currentPage}
                pageSize={pageSize}
                total={groups.length}
                onPageChange={setPage}
                onPageSizeChange={(s) => {
                  setPageSize(s);
                  setPage(1);
                }}
              />
            </>
          )}
          {mode && (
            <Overlay
              wide
              title={t(`accessGroups.${mode}`)}
              close={close}
              busy={busy}
            >
              <div className="min-h-0 flex-1 overflow-auto space-y-3 p-px">
                {error && (
                  <p role="alert" className="acs-alert-danger">
                    {getErrorText(t, error)}
                  </p>
                )}
                <h3 className="text-sm font-medium">
                  {t("accessGroups.basicInfo")}
                </h3>
                {readOnly ? (
                  <dl className="acs-detail-grid">
                    <div>
                      <dt>{t("accessGroups.groupName")}</dt>
                      <dd>{show(form.group_name)}</dd>
                    </div>
                    <div>
                      <dt>{t("accessGroups.description")}</dt>
                      <dd>{show(form.description)}</dd>
                    </div>
                  </dl>
                ) : (
                  <>
                    <label className="acs-label font-normal">
                      {t("accessGroups.groupName")}{" "}
                      <span className="text-danger">*</span>
                      <input
                        className="acs-control"
                        disabled={busy}
                        value={form.group_name}
                        onChange={(e) =>
                          setForm((old) => ({
                            ...old,
                            group_name: e.target.value,
                          }))
                        }
                      />
                    </label>
                    <label className="acs-label font-normal">
                      {t("accessGroups.description")}
                      <textarea
                        className="acs-control !h-auto"
                        rows={2}
                        disabled={busy}
                        value={form.description}
                        onChange={(e) =>
                          setForm((old) => ({
                            ...old,
                            description: e.target.value,
                          }))
                        }
                      />
                    </label>
                  </>
                )}
                {(["user", "door"] as const).map((kind) => {
                  const isUser = kind === "user";
                  const ids = isUser
                    ? form.user_ids
                    : form.door_bindings.map((b) => String(b.door_id));
                  const cache = isUser ? users : doors;
                  const countKey = isUser
                    ? "accessGroups.selectedUsers"
                    : "accessGroups.selectedDoors";
                  return (
                    <section
                      key={kind}
                      className="border-t border-border pt-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-medium">
                            {t(
                              isUser
                                ? "accessGroups.userConfig"
                                : "accessGroups.doorConfig",
                            )}
                          </h3>
                          <span className="text-xs text-secondary">
                            {t(countKey, { count: ids.length })}
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {!readOnly && (
                            <button
                              className="acs-btn-outline"
                              disabled={busy}
                              onClick={() =>
                                setSelection({ kind, only: false })
                              }
                            >
                              {t(
                                isUser
                                  ? "accessGroups.addUsers"
                                  : "accessGroups.addDoors",
                              )}
                            </button>
                          )}

                          {ids.length > 0 && (
                            <button
                              className="acs-btn-outline !border-0 !bg-transparent hover:text-accent"
                              disabled={busy}
                              onClick={() => setSelection({ kind, only: true })}
                            >
                              {t("accessGroups.viewAll")}
                            </button>
                          )}
                        </div>
                      </div>

                      {!isUser && scheduleError && (
                        <p className="acs-alert-danger" role="alert">
                          {getErrorText(t, scheduleError)}
                        </p>
                      )}
                      {!isUser && scheduleLoading && (
                        <p className="text-sm text-secondary" role="status">
                          {t("accessGroups.loading")}
                        </p>
                      )}
                      <div className="overflow-x-auto">
                        <table className="acs-data-table table-fixed [&_td]:py-2">
                          <colgroup>
                            <col className={isUser ? "w-[25%]" : "w-[10%]"} />
                            <col className={isUser ? "w-[30%]" : "w-[40%]"} />
                            <col className={isUser ? "w-[25%]" : "w-[35%]"} />
                            {!readOnly && (
                              <col className={isUser ? "w-[20%]" : "w-[15%]"} />
                            )}
                          </colgroup>
                          <thead>
                            <tr>
                              <th>ID</th>
                              <th>
                                {isUser
                                  ? t("users.name")
                                  : t("accessGroups.doorName", {
                                      defaultValue: "门点名称",
                                    })}
                              </th>
                              <th>
                                {t(
                                  isUser
                                    ? "users.empNo"
                                    : "accessSchedules.scheduleName",
                                )}
                              </th>
                              {!readOnly && <th>{t("devices.actions")}</th>}
                            </tr>
                          </thead>
                          <tbody>
                            {ids.slice(0, 3).map((id) => {
                              return (
                                <tr key={id}>
                                  <td>{id}</td>
                                  <td className="break-words">
                                    {show(cache.get(id)?.name)}
                                  </td>
                                  <td>
                                    {isUser
                                      ? show(cache.get(id)?.extra)
                                      : renderSchedule(
                                          id,
                                          undefined,
                                          (scheduleId) =>
                                            setForm((old) => ({
                                              ...old,
                                              door_bindings:
                                                old.door_bindings.map((b) =>
                                                  String(b.door_id) === id
                                                    ? {
                                                        ...b,
                                                        schedule_id: scheduleId,
                                                      }
                                                    : b,
                                                ),
                                            })),
                                        )}
                                  </td>
                                  {!readOnly && (
                                    <td>
                                      <button
                                        className="acs-btn-outline text-danger"
                                        disabled={busy}
                                        onClick={() =>
                                          setForm((old) =>
                                            isUser
                                              ? {
                                                  ...old,
                                                  user_ids: old.user_ids.filter(
                                                    (v) => v !== id,
                                                  ),
                                                }
                                              : {
                                                  ...old,
                                                  door_bindings:
                                                    old.door_bindings.filter(
                                                      (b) =>
                                                        String(b.door_id) !==
                                                        id,
                                                    ),
                                                },
                                          )
                                        }
                                      >
                                        {t("accessGroups.remove")}
                                      </button>
                                    </td>
                                  )}
                                </tr>
                              );
                            })}
                            {!ids.length && (
                              <tr>
                                <td colSpan={readOnly ? 3 : 4}>
                                  {t(
                                    isUser
                                      ? "accessGroups.emptyUsers"
                                      : "accessGroups.emptyDoors",
                                  )}
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                      {ids.length > 3 && (
                        <p className="text-xs text-secondary">
                          {t(
                            isUser
                              ? "accessGroups.remainingUsers"
                              : "accessGroups.remainingDoors",
                            { count: ids.length - 3 },
                          )}
                        </p>
                      )}
                    </section>
                  );
                })}
              </div>
              {!readOnly && (
                <div className="flex shrink-0 justify-end gap-2 border-t border-border pt-3">
                  <button
                    className="acs-btn-outline"
                    disabled={busy}
                    onClick={close}
                  >
                    {cancel}
                  </button>
                  <button
                    className="acs-btn-primary"
                    disabled={
                      busy ||
                      !form.group_name.trim() ||
                      form.door_bindings.some((b) => b.schedule_id == null)
                    }
                    onClick={() => void saveGroup()}
                  >
                    {t("users.save")}
                  </button>
                </div>
              )}
            </Overlay>
          )}
          {mode && selection && token && (
            <SelectionDrawer
              key={selection.kind}
              kind={selection.kind}
              token={token}
              ids={
                selection.kind === "user"
                  ? form.user_ids
                  : form.door_bindings.map((b) => String(b.door_id))
              }
              cache={selection.kind === "user" ? users : doors}
              remember={(rows) => remember(selection.kind, rows)}
              close={() => setSelection(null)}
              confirm={confirm}
              onUnauthorized={onUnauthorized}
              readOnly={readOnly}
              selectedOnly={selection.only}
              renderSchedule={
                selection.kind === "door" ? renderSchedule : undefined
              }
            />
          )}
          {deleteTarget && (
            <Overlay
              dialog
              title={t("accessGroups.delete")}
              close={() => {
                setDeleteTarget(null);
                setError(null);
              }}
              busy={busy}
            >
              <p>
                {t("accessGroups.confirmDelete", {
                  name: deleteTarget.group_name,
                })}
              </p>
              <p className="my-3 text-sm text-danger">
                {t("accessGroups.deleteWarning")}
              </p>
              {error && (
                <p className="acs-alert-danger">{getErrorText(t, error)}</p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  className="acs-btn-outline"
                  disabled={busy}
                  onClick={() => {
                    setDeleteTarget(null);
                    setError(null);
                  }}
                >
                  {cancel}
                </button>
                <button
                  className="acs-btn-primary"
                  disabled={busy}
                  onClick={() => void removeGroup()}
                >
                  {t("users.confirm")}
                </button>
              </div>
            </Overlay>
          )}
        </>
      ) : (
        <AccessSchedulesPanel
          token={token}
          canRead={canRead}
          canWrite={canWrite}
          onUnauthorized={onUnauthorized}
        />
      )}
    </section>
  );
}

// 时间管理：复用 Overlay、Pagination、Mode 和现有 Design Tokens。
const weekdays = [1, 2, 3, 4, 5, 6, 0];
const emptySchedule: CreateAccessScheduleRequest = {
  schedule_code: "",
  schedule_name: "",
  description: "",
  is_active: true,
  slots: [],
};

function scheduleSlot(weekday: number): AccessScheduleSlot {
  return {
    weekday,
    start_time: "08:00:00",
    end_time: "18:00:00",
    is_cross_day: false,
  };
}

function fullTime(value: string) {
  return /^\d{2}:\d{2}$/.test(value) ? value + ":00" : value;
}

// 在提交前检查时间范围及重叠（含周六到周日等跨天时段）。
function validSlots(slots: AccessScheduleSlot[]) {
  const day = 86400;
  const week = day * 7;
  const seconds = (v: string) => {
    if (!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(v)) return NaN;
    const [h, m, s] = v.split(":").map(Number);
    return h * 3600 + m * 60 + s;
  };
  const ranges: [number, number][] = [];
  for (const slot of slots) {
    const start = seconds(slot.start_time);
    const end = seconds(slot.end_time);
    if (
      !weekdays.includes(slot.weekday) ||
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      (slot.is_cross_day ? end >= start : end <= start)
    )
      return false;
    const a = slot.weekday * day + start;
    const b = slot.weekday * day + end + (slot.is_cross_day ? day : 0);
    ranges.push([a, Math.min(b, week)]);
    if (b > week) ranges.push([0, b - week]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  return ranges.every((range, i) => i === 0 || range[0] >= ranges[i - 1][1]);
}

function AccessSchedulesPanel({
  token,
  canRead,
  canWrite,
  onUnauthorized,
}: {
  token?: string;
  canRead: boolean;
  canWrite: boolean;
  onUnauthorized?: () => void;
}) {
  const { t } = useTranslation();
  const [schedules, setSchedules] = useState<AccessSchedule[]>([]);
  const [keyword, setKeyword] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [listError, setListError] = useState<Error | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [detail, setDetail] = useState<AccessSchedule | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AccessSchedule | null>(null);
  const [form, setForm] = useState<CreateAccessScheduleRequest>(emptySchedule);
  const lock = useRef(false);
  const readOnly = mode === "detail" || !canWrite;
  const slots = form.slots ?? [];
  const cancel = t("devices.cancel", { defaultValue: "取消" });

  const statusText = (active?: boolean) =>
    active == null
      ? show(active)
      : t(active ? "accessSchedules.active" : "accessSchedules.inactive");

  function scheduleSummary(schedule: AccessSchedule) {
    if (!Array.isArray(schedule.slots)) return "—";
    if (!schedule.slots.length) return t("accessSchedules.noSlot");
    const periods = new Map<string, number[]>();
    schedule.slots.forEach((slot) => {
      const range =
        slot.start_time.slice(0, 5) +
        "–" +
        (slot.is_cross_day ? t("accessSchedules.nextDay") : "") +
        slot.end_time.slice(0, 5);
      const days = periods.get(range) ?? [];
      if (!days.includes(slot.weekday)) days.push(slot.weekday);
      periods.set(range, days);
    });
    return Array.from(
      periods,
      ([range, days]) =>
        weekdays
          .filter((d) => days.includes(d))
          .map((d) => t(`accessSchedules.weekday${d}`))
          .join("、") +
        " " +
        range,
    ).join("；");
  }

  useEffect(() => {
    if (!token || !canRead) return;
    const c = new AbortController();
    setLoading(true);
    setSchedules([]);
    setListError(null);
    listAccessSchedules(
      token,
      activeQuery === "" ? {} : { is_active: activeQuery === "true" },
      c.signal,
    )
      .then((r) => {
        if (c.signal.aborted) return;
        if (!Array.isArray(r))
          throw new LocalizedError("accessGroups.invalidList");
        setSchedules(r);
      })
      .catch((e) => {
        if (!c.signal.aborted) {
          setListError(message(e));
          unauthorized(e, onUnauthorized);
        }
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [token, canRead, activeQuery, revision, onUnauthorized]);

  const filtered = schedules.filter((s) =>
    [s.schedule_code, s.schedule_name].some((v) =>
      (v ?? "").toLowerCase().includes(query.toLowerCase()),
    ),
  );
  const currentPage = Math.min(
    page,
    Math.max(1, Math.ceil(filtered.length / pageSize)),
  );
  const rows = filtered.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );

  function close() {
    if (lock.current) return;
    setMode(null);
    setDetail(null);
    setDeleteTarget(null);
    setError(null);
  }

  function openCreate() {
    if (!token || !canWrite || lock.current) return;
    setForm({ ...emptySchedule, slots: [] });
    setDetail(null);
    setError(null);
    setMode("create");
  }

  function openSchedule(row: AccessSchedule, edit: boolean) {
    if (!canRead || lock.current || (edit && !canWrite)) return;
    setError(null);
    if (
      edit &&
      (typeof row.schedule_id !== "number" ||
        typeof row.version !== "number" ||
        typeof row.is_active !== "boolean" ||
        typeof row.schedule_code !== "string" ||
        typeof row.schedule_name !== "string" ||
        !Array.isArray(row.slots))
    ) {
      setError(new LocalizedError("accessSchedules.invalidDetail"));
      return;
    }
    setDetail(row);
    setForm({
      schedule_code: row.schedule_code ?? "",
      schedule_name: row.schedule_name ?? "",
      description: row.description ?? "",
      is_active: row.is_active ?? false,
      slots: (row.slots ?? []).map((slot) => ({
        ...slot,
        start_time: fullTime(slot.start_time),
        end_time: fullTime(slot.end_time),
        is_cross_day: slot.is_cross_day ?? false,
      })),
    });
    setMode(edit ? "edit" : "detail");
  }

  function setSlots(next: AccessScheduleSlot[]) {
    setForm((old) => ({ ...old, slots: next }));
  }

  function changeSlot(index: number, change: Partial<AccessScheduleSlot>) {
    setSlots(
      slots.map((slot, i) => (i === index ? { ...slot, ...change } : slot)),
    );
  }

  async function saveSchedule() {
    if (
      !token ||
      !canWrite ||
      lock.current ||
      (mode !== "create" && mode !== "edit")
    )
      return;
    setError(null);
    if (!form.schedule_code.trim() || !form.schedule_name.trim()) {
      setError(new LocalizedError("accessSchedules.required"));
      return;
    }
    if (form.is_active && slots.length === 0) {
      setError(new LocalizedError("accessSchedules.requiredSlots"));
      return;
    }
    if (!validSlots(slots)) {
      setError(new LocalizedError("accessSchedules.invalidSlots"));
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      const body: CreateAccessScheduleRequest = {
        ...form,
        schedule_code: form.schedule_code.trim(),
        schedule_name: form.schedule_name.trim(),
        description: form.description?.trim(),
        slots,
      };
      if (mode === "create") await createAccessSchedule(token, body);
      else {
        if (
          typeof detail?.schedule_id !== "number" ||
          typeof detail.version !== "number"
        )
          throw new LocalizedError("accessSchedules.invalidDetail");
        await updateAccessSchedule(token, detail.schedule_id, {
          ...body,
          version: detail.version,
        });
      }
      setMode(null);
      setDetail(null);
      setRevision((v) => v + 1);
    } catch (e) {
      if (e instanceof ApiError && e.code === 9006) {
        setError(new LocalizedError("accessSchedules.conflict"));
        setRevision((v) => v + 1);
      } else setError(message(e));
      unauthorized(e, onUnauthorized);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function removeSchedule() {
    if (
      !token ||
      !canWrite ||
      lock.current ||
      typeof deleteTarget?.schedule_id !== "number"
    )
      return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      await deleteAccessSchedule(token, deleteTarget.schedule_id);
      setDeleteTarget(null);
      setRevision((v) => v + 1);
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 409
          ? new LocalizedError("accessSchedules.deleteConflict")
          : message(e),
      );
      unauthorized(e, onUnauthorized);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <form
        className="acs-filter-bar"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(keyword.trim());
          setActiveQuery(status);
          setPage(1);
          setRevision((v) => v + 1);
        }}
      >
        <input
          className="acs-control"
          aria-label={t("accessSchedules.keyword")}
          placeholder={t("accessSchedules.keyword")}
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <select
          className="acs-control"
          aria-label={t("accessSchedules.status")}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">{t("accessSchedules.allStatus")}</option>
          <option value="true">{t("accessSchedules.active")}</option>
          <option value="false">{t("accessSchedules.inactive")}</option>
        </select>
        <div className="acs-filter-actions xl:col-span-3 xl:justify-self-end whitespace-nowrap">
          <button
            type="submit"
            className="acs-btn-primary"
            disabled={!canRead || loading}
          >
            {t("devices.query")}
          </button>
          <button
            type="button"
            className="acs-btn-outline"
            onClick={() => {
              setKeyword("");
              setQuery("");
              setStatus("");
              setActiveQuery("");
              setPage(1);
              setRevision((v) => v + 1);
            }}
          >
            {t("devices.reset")}
          </button>
          {canWrite && (
            <button
              type="button"
              className="acs-btn-primary"
              disabled={!token || busy}
              onClick={openCreate}
            >
              {t("accessSchedules.create")}
            </button>
          )}
        </div>
      </form>
      {listError && (
        <p className="acs-alert-danger" role="alert">
          {getErrorText(t, listError)}
        </p>
      )}
      {error && !mode && !deleteTarget && (
        <p className="acs-alert-danger" role="alert">
          {getErrorText(t, error)}
        </p>
      )}
      {!canRead ? (
        <p className="py-5 text-secondary">{t("api.forbidden")}</p>
      ) : loading ? (
        <p role="status" className="py-5 text-secondary">
          {t("accessGroups.loading")}
        </p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="acs-data-table">
              <thead>
                <tr>
                  {[
                    "accessSchedules.id",
                    "accessSchedules.scheduleName",
                    "accessSchedules.code",
                    "accessSchedules.period",
                    "accessSchedules.status",
                    "accessGroups.description",
                    "devices.actions",
                  ].map((key) => (
                    <th scope="col" key={key}>
                      {t(key)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((s, i) => (
                  <tr key={s.schedule_id ?? i}>
                    <td>{show(s.schedule_id)}</td>
                    <td>{show(s.schedule_name)}</td>
                    <td>{show(s.schedule_code)}</td>
                    <td>
                      <div
                        className="max-w-64 truncate"
                        title={scheduleSummary(s)}
                      >
                        {scheduleSummary(s)}
                      </div>
                    </td>
                    <td>{statusText(s.is_active)}</td>
                    <td>{show(s.description)}</td>
                    <td className="whitespace-nowrap">
                      <button
                        type="button"
                        className="acs-btn-outline !bg-transparent"
                        disabled={busy}
                        onClick={() => openSchedule(s, false)}
                      >
                        {t("devices.detail", { defaultValue: "详情" })}
                      </button>
                      {canWrite && (
                        <>
                          <button
                            type="button"
                            className="acs-btn-outline !bg-transparent ml-2"
                            disabled={busy || s.schedule_id == null}
                            onClick={() => openSchedule(s, true)}
                          >
                            {t("devices.edit", { defaultValue: "编辑" })}
                          </button>
                          <button
                            type="button"
                            className="acs-btn-outline !bg-transparent ml-2 text-danger"
                            disabled={busy || s.schedule_id == null}
                            onClick={() => {
                              setError(null);
                              setDeleteTarget(s);
                            }}
                          >
                            {t("accessGroups.deleteAction")}
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!rows.length && !listError && (
            <p className="py-5 text-center text-sm text-secondary">
              {t("accessSchedules.empty")}
            </p>
          )}
          <Pagination
            page={currentPage}
            pageSize={pageSize}
            total={filtered.length}
            onPageChange={setPage}
            onPageSizeChange={(s) => {
              setPageSize(s);
              setPage(1);
            }}
          />
        </>
      )}
      {mode && (
        <Overlay
          title={t(`accessSchedules.${mode}`)}
          close={close}
          busy={busy}
          wide
        >
          <div className="min-h-0 flex-1 overflow-auto space-y-3 p-px">
            {error && (
              <p role="alert" className="acs-alert-danger">
                {getErrorText(t, error)}
              </p>
            )}
            <h3 className="text-sm font-medium">
              {t("accessGroups.basicInfo")}
            </h3>
            {readOnly ? (
              <dl className="acs-detail-grid">
                <div>
                  <dt>{t("accessSchedules.id")}</dt>
                  <dd>{show(detail?.schedule_id)}</dd>
                </div>
                <div>
                  <dt>{t("accessSchedules.code")}</dt>
                  <dd>{show(form.schedule_code)}</dd>
                </div>
                <div>
                  <dt>{t("accessSchedules.scheduleName")}</dt>
                  <dd>{show(form.schedule_name)}</dd>
                </div>
                <div>
                  <dt>{t("accessSchedules.status")}</dt>
                  <dd>{statusText(detail?.is_active)}</dd>
                </div>
                <div>
                  <dt>{t("accessGroups.description")}</dt>
                  <dd>{show(form.description)}</dd>
                </div>
              </dl>
            ) : (
              <>
                <label className="acs-label font-normal">
                  {t("accessSchedules.code")}{" "}
                  <span className="text-danger">*</span>
                  <input
                    className="acs-control"
                    value={form.schedule_code}
                    disabled={busy}
                    onChange={(e) =>
                      setForm((old) => ({
                        ...old,
                        schedule_code: e.target.value,
                      }))
                    }
                  />
                </label>
                <label className="acs-label font-normal">
                  {t("accessSchedules.scheduleName")}{" "}
                  <span className="text-danger">*</span>
                  <input
                    className="acs-control"
                    value={form.schedule_name}
                    disabled={busy}
                    onChange={(e) =>
                      setForm((old) => ({
                        ...old,
                        schedule_name: e.target.value,
                      }))
                    }
                  />
                </label>
                <label className="acs-label font-normal">
                  {t("accessGroups.description")}
                  <textarea
                    className="acs-control !h-auto"
                    rows={2}
                    disabled={busy}
                    value={form.description ?? ""}
                    onChange={(e) =>
                      setForm((old) => ({
                        ...old,
                        description: e.target.value,
                      }))
                    }
                  />
                </label>
                <label className="acs-label font-normal">
                  {t("accessSchedules.status")}
                  <select
                    className="acs-control"
                    value={String(form.is_active)}
                    disabled={busy}
                    onChange={(e) =>
                      setForm((old) => ({
                        ...old,
                        is_active: e.target.value === "true",
                      }))
                    }
                  >
                    <option value="true">{t("accessSchedules.active")}</option>
                    <option value="false">
                      {t("accessSchedules.inactive")}
                    </option>
                  </select>
                </label>
              </>
            )}
            <section className="border-t border-border pt-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium">
                  {t("accessSchedules.period")}
                </h3>
                {!readOnly && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="acs-btn-outline"
                      disabled={busy}
                      onClick={() =>
                        setSlots([
                          ...slots,
                          ...weekdays
                            .filter(
                              (d) =>
                                d >= 1 &&
                                d <= 5 &&
                                !slots.some((slot) => slot.weekday === d),
                            )
                            .map(scheduleSlot),
                        ])
                      }
                    >
                      {t("accessSchedules.workdays")}
                    </button>
                    <button
                      type="button"
                      className="acs-btn-outline"
                      disabled={busy}
                      onClick={() =>
                        setSlots([
                          ...slots,
                          ...weekdays
                            .filter(
                              (d) => !slots.some((slot) => slot.weekday === d),
                            )
                            .map(scheduleSlot),
                        ])
                      }
                    >
                      {t("accessSchedules.everyday")}
                    </button>
                    <button
                      type="button"
                      className="acs-btn-outline"
                      disabled={busy || !slots.length}
                      onClick={() => setSlots([])}
                    >
                      {t("accessSchedules.clear")}
                    </button>
                  </div>
                )}
              </div>
              {readOnly && !Array.isArray(detail?.slots) ? (
                <p className="text-sm text-secondary">
                  {t("accessSchedules.slotsUnavailable")}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="acs-data-table table-fixed [&_td]:py-2">
                    <colgroup>
                      <col className="w-[15%]" />
                      <col className={readOnly ? "w-[35%]" : "w-[25%]"} />
                      <col className={readOnly ? "w-[35%]" : "w-[25%]"} />
                      <col className="w-[15%]" />
                      {!readOnly && <col className="w-[20%]" />}
                    </colgroup>
                    <thead>
                      <tr>
                        <th>
                          {t("accessSchedules.weekday", {
                            defaultValue: "星期",
                          })}
                        </th>
                        <th>{t("accessSchedules.start")}</th>
                        <th>{t("accessSchedules.end")}</th>
                        <th className="text-center">
                          {t("accessSchedules.crossDay")}
                        </th>
                        {!readOnly && <th>{t("devices.actions")}</th>}
                      </tr>
                    </thead>
                    {weekdays.map((weekday) => {
                      const daySlots = slots
                        .map((slot, index) => ({ slot, index }))
                        .filter(({ slot }) => slot.weekday === weekday);
                      return (
                        <tbody key={weekday}>
                          {!daySlots.length && (
                            <tr>
                              <td>{t(`accessSchedules.weekday${weekday}`)}</td>
                              <td colSpan={3} className="text-secondary">
                                {t("accessSchedules.noSlot")}
                              </td>
                              {!readOnly && (
                                <td>
                                  <button
                                    type="button"
                                    className="acs-icon-btn"
                                    disabled={busy}
                                    title={t("accessSchedules.addSlot")}
                                    aria-label={t("accessSchedules.addSlot")}
                                    onClick={() =>
                                      setSlots([
                                        ...slots,
                                        scheduleSlot(weekday),
                                      ])
                                    }
                                  >
                                    +
                                  </button>
                                </td>
                              )}
                            </tr>
                          )}
                          {daySlots.map(({ slot, index }, i) => (
                            <tr key={index}>
                              <td>
                                {i === 0
                                  ? t(`accessSchedules.weekday${weekday}`)
                                  : ""}
                              </td>
                              <td>
                                {readOnly ? (
                                  slot.start_time
                                ) : (
                                  <input
                                    className="acs-control w-full min-w-0"
                                    type="time"
                                    step={1}
                                    aria-label={t("accessSchedules.start")}
                                    disabled={busy}
                                    value={slot.start_time}
                                    onChange={(e) =>
                                      changeSlot(index, {
                                        start_time: fullTime(e.target.value),
                                      })
                                    }
                                  />
                                )}
                              </td>
                              <td>
                                {readOnly ? (
                                  slot.end_time
                                ) : (
                                  <input
                                    className="acs-control w-full min-w-0"
                                    type="time"
                                    step={1}
                                    aria-label={t("accessSchedules.end")}
                                    disabled={busy}
                                    value={slot.end_time}
                                    onChange={(e) =>
                                      changeSlot(index, {
                                        end_time: fullTime(e.target.value),
                                      })
                                    }
                                  />
                                )}
                              </td>
                              <td>
                                <div className="flex justify-center">
                                  <input
                                    type="checkbox"
                                    aria-label={t("accessSchedules.crossDay")}
                                    checked={slot.is_cross_day}
                                    disabled={busy || readOnly}
                                    onChange={(e) =>
                                      changeSlot(index, {
                                        is_cross_day: e.target.checked,
                                      })
                                    }
                                  />
                                </div>
                              </td>
                              {!readOnly && (
                                <td>
                                  <div className="flex items-center gap-1">
                                    {i === 0 && (
                                      <button
                                        type="button"
                                        className="acs-icon-btn"
                                        disabled={busy}
                                        title={t("accessSchedules.addSlot")}
                                        aria-label={t(
                                          "accessSchedules.addSlot",
                                        )}
                                        onClick={() =>
                                          setSlots([
                                            ...slots,
                                            scheduleSlot(weekday),
                                          ])
                                        }
                                      >
                                        +
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      className="acs-icon-btn text-danger"
                                      disabled={busy}
                                      title={t("accessGroups.remove")}
                                      aria-label={t("accessGroups.remove")}
                                      onClick={() =>
                                        setSlots(
                                          slots.filter((_, i) => i !== index),
                                        )
                                      }
                                    >
                                      −
                                    </button>
                                  </div>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      );
                    })}
                  </table>
                </div>
              )}
            </section>
          </div>
          {!readOnly && (
            <div className="flex shrink-0 justify-end gap-2 border-t border-border pt-3">
              <button
                type="button"
                className="acs-btn-outline"
                disabled={busy}
                onClick={close}
              >
                {cancel}
              </button>
              <button
                type="button"
                className="acs-btn-primary"
                disabled={
                  busy ||
                  !form.schedule_name.trim() ||
                  !form.schedule_code.trim()
                }
                onClick={() => void saveSchedule()}
              >
                {t("users.save")}
              </button>
            </div>
          )}
        </Overlay>
      )}
      {deleteTarget && (
        <Overlay
          dialog
          title={t("accessSchedules.delete")}
          close={close}
          busy={busy}
        >
          <p>
            {t("accessSchedules.confirmDelete", {
              name: deleteTarget.schedule_name,
            })}
          </p>
          {error && (
            <p role="alert" className="acs-alert-danger">
              {getErrorText(t, error)}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="acs-btn-outline"
              disabled={busy}
              onClick={close}
            >
              {cancel}
            </button>
            <button
              type="button"
              className="acs-btn-primary"
              disabled={busy}
              onClick={() => void removeSchedule()}
            >
              {t("users.confirm")}
            </button>
          </div>
        </Overlay>
      )}
    </>
  );
}
