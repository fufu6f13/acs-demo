import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  listDevices,
  listCandidates,
  claimDevice,
  canPreviewClaim,
  createBatchQR,
  type Candidate,
  type Device,
  type DeviceQuery,
  type ClaimRequest,
  type BatchQR,
} from "../api/deviceApi";
import { stepUpAuth } from "../api/authApi";
import { ApiError } from "../api/client";
type Props = {
  token?: string;
  preview?: boolean;
  permissions?: string[];
  onUnauthorized?: () => void;
};
type Role = ClaimRequest["device_role"];
type Tab = "registered" | "pending";
const roles: Record<Role, string> = {
  DOOR_READER: "门禁终端",
  DINING_KIOSK: "餐饮终端",
  TURNSTILE: "通道闸机",
  SENSOR: "传感器",
  GATEWAY: "网关",
};
const statuses = {
  ONLINE: "在线",
  OFFLINE: "离线",
  ALARM: "告警",
  MAINTENANCE: "维护",
} as const;
const modes = { IP_MQTT: "IP / MQTT", RS485_OSDP: "RS-485 / OSDP" };
const show = (v: unknown) => (v == null || v === "" ? "—" : String(v));
const time = (v?: string | null) =>
  v && Number.isFinite(Date.parse(v))
    ? new Date(v).toLocaleString("zh-CN")
    : "—";
function Status({ value }: { value?: string }) {
  const color =
    value === "ONLINE" || value === "可达"
      ? "text-success"
      : value === "ALARM"
        ? "text-danger"
        : value === "MAINTENANCE"
          ? "text-warning"
          : "text-secondary";
  return (
    <span className={`acs-status ${color}`}>
      {value && value in statuses
        ? statuses[value as keyof typeof statuses]
        : show(value)}
    </span>
  );
}
function Overlay({
  title,
  children,
  close,
  busy = false,
  dialog = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
  dialog?: boolean;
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
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none bg-transparent p-0 text-primary backdrop:bg-black/50"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div
        className={`flex h-full ${dialog ? "items-center justify-center" : "justify-end"}`}
      >
        <section className={dialog ? "acs-dialog" : "acs-drawer"}>
          <header className="mb-4 flex items-center justify-between border-b border-border pb-3">
            <h2 className="text-lg font-semibold">{title}</h2>
            <button
              type="button"
              className="acs-btn-outline"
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
function Detail({ fields }: { fields: [string, unknown][] }) {
  return (
    <dl className="acs-detail-grid">
      {fields.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{show(v)}</dd>
        </div>
      ))}
    </dl>
  );
}
function ClaimForm({
  device,
  token,
  previewWrite = false,
  close,
  completed,
  unauthorized,
}: {
  device: Candidate;
  token?: string;
  previewWrite?: boolean;
  close: () => void;
  completed: (message: string) => void;
  unauthorized?: () => void;
}) {
  const [pin, setPin] = useState("");
  const [ip, setIp] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("DOOR_READER");
  const [doorCode, setDoorCode] = useState("");
  const [doorName, setDoorName] = useState("");
  const [exit, setExit] =
    useState<NonNullable<ClaimRequest["door"]>["exit_device_type"]>(
      "BUTTON_REX",
    );
  const [exitMac, setExitMac] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const canSubmit = Boolean(token) || (previewWrite && canPreviewClaim());
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (
      !canSubmit ||
      !device.device_mac ||
      device.is_reachable !== true ||
      lock.current
    )
      return;
    if (!/^\d{6}$/.test(pin)) {
      setError("请输入六位 PIN。");
      return;
    }
    if (
      ip.trim() &&
      !(
        ip.trim().split(".").length === 4 &&
        ip
          .trim()
          .split(".")
          .every((x) => /^\d{1,3}$/.test(x) && Number(x) <= 255)
      )
    ) {
      setError("请输入有效 IPv4 地址。");
      return;
    }
    if (role === "DOOR_READER" && !confirmed) {
      setError("请确认门点默认配置适用于现场。");
      return;
    }
    if (
      role === "DOOR_READER" &&
      (!doorCode.trim() ||
        !doorName.trim() ||
        (exit !== "BUTTON_REX" && !exitMac.trim()))
    ) {
      setError("请完整填写门点配置。");
      return;
    }
    const body: ClaimRequest = {
      claim_pin: pin,
      device_role: role,
      ...(name.trim() ? { device_name: name.trim() } : {}),
      ...(ip.trim() ? { static_ip: ip.trim() } : {}),
      ...(role === "DOOR_READER"
        ? {
            door: {
              door_code: doorCode.trim(),
              door_name: doorName.trim(),
              device_mac: device.device_mac,
              exit_device_type: exit,
              ...(exit !== "BUTTON_REX"
                ? { exit_device_mac: exitMac.trim() }
                : {}),
              lock_relay_owner: "ENTRY_UNIT",
              mfa_mode: "NONE",
              apb_mode: "NONE",
              in_cooldown_sec: 10,
              in_exceeded_sec: 30,
              is_direction_inverted: false,
              comm_mode: "IP_MQTT",
              relay_delay_ms: 3000,
              counts_occupancy: false,
            },
          }
        : {}),
    };
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const r = await claimDevice(token, device.device_mac, body, previewWrite);
      if (r?.claim_status !== "CLAIMED")
        throw new Error("后端未确认认领成功，请刷新核实。");
      const states = {
        NOT_REQUESTED: "未请求固定 IP",
        QUEUED: "等待设备接收配置",
        DELIVERED: "配置已送达，等待确认",
        ACKED: "设备已确认配置",
      };
      completed(
        `认领成功：${states[r.provision_status] ?? show(r.provision_status)}`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "认领失败");
      if (token && e instanceof ApiError && e.status === 401) unauthorized?.();
    } finally {
      lock.current = false;
      setBusy(false);
      setPin("");
    }
  }
  return (
    <Overlay title="设备认领" close={close} busy={busy}>
      <Detail
        fields={[
          ["MAC", device.device_mac],
          ["当前 IP", device.ip_address],
          ["UID", device.device_uid],
          ["PIN 上报时间", time(device.pin_reported_at)],
        ]}
      />
      <form className="acs-form mt-5" onSubmit={submit}>
        <fieldset disabled={busy} className="space-y-4">
          <label className="acs-label">
            动态 PIN <span className="text-danger">*</span>
            <input
              className="acs-control"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              required
              pattern="[0-9]{6}"
              maxLength={6}
              value={pin}
              onChange={(e) =>
                setPin(e.target.value.replace(/\D/g, "").slice(0, 6))
              }
            />
          </label>
          <label className="acs-label">
            固定 IP（选填）
            <input
              className="acs-control"
              value={ip}
              onChange={(e) => setIp(e.target.value)}
              placeholder="不填写则保留 DHCP"
            />
          </label>
          <label className="acs-label">
            设备名称（选填）
            <input
              className="acs-control"
              maxLength={96}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="acs-label">
            设备类型
            <select
              className="acs-control"
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
            >
              {Object.entries(roles).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          {role === "DOOR_READER" && (
            <>
              <label className="acs-label">
                门点代号 <span className="text-danger">*</span>
                <input
                  className="acs-control"
                  required
                  value={doorCode}
                  onChange={(e) => setDoorCode(e.target.value)}
                />
              </label>
              <label className="acs-label">
                门点名称 <span className="text-danger">*</span>
                <input
                  className="acs-control"
                  required
                  value={doorName}
                  onChange={(e) => setDoorName(e.target.value)}
                />
              </label>
              <label className="acs-label">
                出门设备类型
                <select
                  className="acs-control"
                  value={exit}
                  onChange={(e) => setExit(e.target.value as typeof exit)}
                >
                  {Object.entries({
                    BUTTON_REX: "出门按钮",
                    SLAVE_OSDP_CARD: "OSDP 读卡器",
                    SLAVE_WIEGAND: "Wiegand 读卡器",
                    MS5T18_FACE: "人脸终端",
                  }).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              {exit !== "BUTTON_REX" && (
                <label className="acs-label">
                  出门设备 MAC <span className="text-danger">*</span>
                  <input
                    className="acs-control"
                    required
                    value={exitMac}
                    onChange={(e) => setExitMac(e.target.value)}
                  />
                </label>
              )}
              <p className="text-sm text-secondary">
                其余门点参数采用契约默认值：入口继电器、IP/MQTT、无
                MFA/APB、开锁 3000ms。请确认适用于现场。
              </p>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  required
                />
                确认上述默认配置适用于现场
              </label>
            </>
          )}
        </fieldset>
        {/* {previewWrite && !token && (
          <p className="text-sm text-warning">
            POC 联调模式：仅限授权测试环境，认领会写入 Go 数据库。
          </p>
        )} */}
        {/* {!canSubmit && (
          <p className="text-sm text-secondary">
            请使用具备设备认领权限的管理员正式登录后提交。
          </p>
        )} */}
        {error && (
          <p role="alert" className="acs-alert-danger">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="acs-btn-outline"
            disabled={busy}
            onClick={close}
          >
            取消
          </button>
          <button
            className="acs-btn-primary"
            disabled={
              !canSubmit ||
              busy ||
              !device.device_mac ||
              device.is_reachable !== true
            }
          >
            {busy ? "正在认领…" : "确认认领"}
          </button>
        </div>
      </form>
    </Overlay>
  );
}
function QRForm({
  token,
  previewWrite = false,
  close,
  unauthorized,
}: {
  token?: string;
  previewWrite?: boolean;
  close: () => void;
  unauthorized?: () => void;
}) {
  const [ttl, setTtl] = useState(30);
  const [quota, setQuota] = useState(50);
  const [zone, setZone] = useState("");
  const [credential, setCredential] = useState("");
  const [kind, setKind] = useState<"PASSWORD" | "TOTP">("PASSWORD");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [qr, setQr] = useState<BatchQR | null>(null);
  const [now, setNow] = useState(Date.now);
  const lock = useRef(false);
  const action = String(
    import.meta.env.VITE_BATCH_CLAIM_STEP_UP_ACTION ?? "",
  ).trim();
  const isPreviewWrite = !token && previewWrite && canPreviewClaim();
  const canGenerate = isPreviewWrite || Boolean(token && action);
  const expiry = qr?.expires_at ? Date.parse(qr.expires_at) : 0;
  const remaining = Math.max(0, Math.ceil((expiry - now) / 1000));
  useEffect(() => {
    if (!qr) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [qr]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canGenerate || lock.current || (!isPreviewWrite && !credential))
      return;
    if (
      !Number.isInteger(ttl) ||
      ttl < 1 ||
      ttl > 120 ||
      !Number.isInteger(quota) ||
      quota < 1 ||
      quota > 500
    ) {
      setError("请检查有效期和配额。");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const body = {
        ttl_minutes: ttl,
        max_devices: quota,
        ...(zone.trim() ? { zone_label: zone.trim() } : {}),
      };
      let result: BatchQR | null;
      if (isPreviewWrite) {
        result = await createBatchQR(undefined, undefined, body, true);
      } else {
        if (!token || !action || !credential)
          throw new Error("请正式登录并完成二次认证。");
        const step = await stepUpAuth(token, {
          reauth_credential: { type: kind, value: credential },
          target_action: action,
        });
        if (!step?.step_up_token || step.authorized_action !== action)
          throw new Error("二次认证未返回匹配的授权令牌。");
        result = await createBatchQR(token, step.step_up_token, body);
      }
      if (
        !result?.qr_payload ||
        !result.expires_at ||
        !Number.isFinite(Date.parse(result.expires_at))
      )
        throw new Error("二维码响应不完整。");
      setNow(Date.now());
      setQr(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "生成失败");
      if (token && e instanceof ApiError && e.status === 401) unauthorized?.();
    } finally {
      setCredential("");
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Overlay title="批次 QR 认领" dialog close={close} busy={busy}>
      {qr ? (
        <div className="space-y-4">
          {remaining > 0 ? (
            <>
              <div className="acs-qr">
                <QRCodeSVG
                  value={qr.qr_payload!}
                  size={256}
                  level="M"
                  marginSize={4}
                />
              </div>
              <p className="text-center text-sm">
                剩余有效期：{Math.floor(remaining / 60)} 分 {remaining % 60} 秒
              </p>
            </>
          ) : (
            <p role="status" className="text-center text-warning">
              二维码已过期
            </p>
          )}
          <Detail
            fields={[
              ["最大认领数量", qr.max_devices],
              ["区域标签", qr.zone_label],
              ["到期时间", time(qr.expires_at)],
            ]}
          />
          <p className="text-sm text-secondary">
            关闭窗口后，二维码在有效期内仍可使用
          </p>
          {/* <button className="acs-btn-outline" onClick={close}>
            X
          </button> */}
        </div>
      ) : (
        <form className="acs-form" onSubmit={submit}>
          <fieldset disabled={busy} className="space-y-4">
            <label className="acs-label">
              有效期（分钟）
              <input
                className="acs-control"
                type="number"
                min={1}
                max={120}
                required
                value={ttl}
                onChange={(e) => setTtl(Number(e.target.value))}
              />
            </label>
            <label className="acs-label">
              最大认领数量
              <input
                className="acs-control"
                type="number"
                min={1}
                max={500}
                required
                value={quota}
                onChange={(e) => setQuota(Number(e.target.value))}
              />
            </label>
            <label className="acs-label">
              区域标签（选填）
              <input
                className="acs-control"
                maxLength={32}
                value={zone}
                onChange={(e) => setZone(e.target.value)}
              />
            </label>
            {!isPreviewWrite && (
              <>
                <label className="acs-label">
                  二次验证方式
                  <select
                    className="acs-control"
                    value={kind}
                    onChange={(e) => {
                      setKind(e.target.value as typeof kind);
                      setCredential("");
                    }}
                  >
                    <option value="PASSWORD">管理员密码</option>
                    <option value="TOTP">动态验证码</option>
                  </select>
                </label>
                <label className="acs-label">
                  验证凭证 <span className="text-danger">*</span>
                  <input
                    className="acs-control"
                    type="password"
                    autoComplete="off"
                    required
                    value={credential}
                    onChange={(e) => setCredential(e.target.value)}
                  />
                </label>
              </>
            )}
          </fieldset>
          {/* {isPreviewWrite && (
            <p className="text-sm text-warning">
              POC 联调模式：仅限授权测试环境，将生成真实批次认领令牌。
            </p>
          )}
          {!token && !isPreviewWrite && (
            <p className="text-sm text-secondary">
              请使用具备批次认领权限的管理员正式登录后生成。
            </p>
          )}
          {!action && !isPreviewWrite && (
            <p className="text-sm text-secondary">
              尚未配置后端确认的批次认领二次验证动作码。
            </p>
          )} */}
          {error && (
            <p role="alert" className="acs-alert-danger">
              {error}
            </p>
          )}
          <button
            className="acs-btn-primary w-full"
            disabled={!canGenerate || busy}
          >
            {isPreviewWrite
              ? busy
                ? "正在生成…"
                : "生成二维码"
              : busy
                ? "正在验证并生成…"
                : "验证并生成二维码"}
          </button>
        </form>
      )}
    </Overlay>
  );
}
export default function DevicesPage({
  token,
  preview = false,
  permissions = [],
  onUnauthorized,
}: Props) {
  const writeToken =
    token && permissions.includes("ALL_PERMISSIONS") ? token : undefined;
  const previewWrite = !token && preview && canPreviewClaim();
  const canRead = Boolean(token) || (import.meta.env.DEV && preview);
  const [tab, setTab] = useState<Tab>("pending");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [revision, setRevision] = useState(0);
  const [keyword, setKeyword] = useState("");
  const [role, setRole] = useState<"" | Role>("");
  const [status, setStatus] = useState<"" | keyof typeof statuses>("");
  const [site, setSite] = useState("");
  const [filters, setFilters] = useState<DeviceQuery>({});
  const [pendingKeyword, setPendingKeyword] = useState("");
  const [reach, setReach] = useState("");
  const [detail, setDetail] = useState<Device | null>(null);
  const [claim, setClaim] = useState<Candidate | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState<{
    token?: string;
    tab: Tab;
    revision: number;
    page: number;
    pageSize: number;
    devices: Device[];
    candidates: Candidate[];
    total: number;
    subnet?: string;
    message: string;
  } | null>(null);
  const current =
    result &&
    result.token === token &&
    result.tab === tab &&
    result.revision === revision &&
    result.page === page &&
    result.pageSize === pageSize
      ? result
      : null;
  const loading = canRead && !current;
  const candidates = (current?.candidates ?? []).filter(
    (d) =>
      [d.device_mac, d.device_uid, d.ip_address].some((v) =>
        String(v ?? "")
          .toLowerCase()
          .includes(pendingKeyword.trim().toLowerCase()),
      ) &&
      (!reach || d.is_reachable === (reach === "yes")),
  );
  useEffect(() => {
    if (!canRead) return;
    const controller = new AbortController();
    const request = { token, tab, revision, page, pageSize };
    async function load() {
      try {
        if (tab === "pending") {
          const r = await listCandidates(token, controller.signal);
          if (controller.signal.aborted) return;
          if (!Array.isArray(r?.candidates))
            throw new Error("候选设备响应格式异常。");
          const rows = r.candidates.filter((d) => d.is_registered === false);
          setResult({
            ...request,
            devices: [],
            candidates: rows,
            total: rows.length,
            subnet: r.subnet ?? undefined,
            message: "",
          });
        } else {
          const r = await listDevices(
            token,
            { ...filters, page, page_size: pageSize },
            controller.signal,
          );
          if (controller.signal.aborted) return;
          if (!Array.isArray(r?.items))
            throw new Error("设备列表响应格式异常。");
          setResult({
            ...request,
            devices: r.items,
            candidates: [],
            total: r.total ?? r.items.length,
            message: "",
          });
        }
      } catch (e) {
        if (controller.signal.aborted) return;
        setResult({
          ...request,
          devices: [],
          candidates: [],
          total: 0,
          message: e instanceof Error ? e.message : "读取设备失败。",
        });
        if (token && e instanceof ApiError && e.status === 401)
          onUnauthorized?.();
      }
    }
    void load();
    return () => controller.abort();
  }, [canRead, token, tab, revision, page, pageSize, filters, onUnauthorized]);
  function switchTab(next: Tab) {
    if (next === tab) return;
    setTab(next);
    setPage(1);
    setRevision((v) => v + 1);
    setNotice("");
  }
  function query(e: FormEvent) {
    e.preventDefault();
    setFilters({
      keyword: keyword.trim() || undefined,
      device_role: role || undefined,
      status: status || undefined,
      site_id: site.trim() || undefined,
    });
    setPage(1);
    setRevision((v) => v + 1);
  }
  function reset() {
    setKeyword("");
    setRole("");
    setStatus("");
    setSite("");
    setFilters({});
    setPage(1);
    setRevision((v) => v + 1);
  }
  return (
    <section aria-label="设备发现与认领" className="acs-panel p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-3 border-b border-border">
        {(
          [
            ["registered", "已纳管设备"],
            ["pending", "待认领设备"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            className={`acs-tab ${tab === id ? "acs-tab-active" : ""}`}
            onClick={() => switchTab(id)}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          className="acs-refresh-btn ml-auto"
          title="刷新列表"
          aria-label="刷新列表"
          aria-busy={loading}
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
            <path d="M20 7v5h-5" />
            <path d="M4 17v-5h5" />
            <path d="M6 7a8 8 0 0 1 13 1l1 4" />
            <path d="M18 17a8 8 0 0 1-13-1l-1-4" />
          </svg>
        </button>
      </div>
      {tab === "registered" ? (
        <form className="acs-filter-bar" onSubmit={query}>
          <input
            aria-label="搜索设备"
            className="acs-control"
            placeholder="设备名称 / MAC"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
          <select
            aria-label="设备类型"
            className="acs-control"
            value={role}
            onChange={(e) => setRole(e.target.value as typeof role)}
          >
            <option value="">全部设备类型</option>
            {Object.entries(roles).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select
            aria-label="设备状态"
            className="acs-control"
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
          >
            <option value="">全部状态</option>
            {Object.entries(statuses).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <input
            aria-label="厂区 ID"
            className="acs-control"
            placeholder="厂区 ID"
            value={site}
            onChange={(e) => setSite(e.target.value)}
          />
          <div className="acs-filter-actions">
            <button className="acs-btn-primary" disabled={!canRead}>
              查询
            </button>
            <button type="button" className="acs-btn-outline" onClick={reset}>
              重置
            </button>
          </div>
        </form>
      ) : (
        <div className="acs-filter-bar">
          <input
            aria-label="搜索候选设备"
            className="acs-control"
            placeholder="MAC / UID / IP"
            value={pendingKeyword}
            onChange={(e) => setPendingKeyword(e.target.value)}
          />
          <select
            aria-label="可达状态"
            className="acs-control"
            value={reach}
            onChange={(e) => setReach(e.target.value)}
          >
            <option value="">全部状态</option>
            <option value="yes">可达</option>
            <option value="no">不可达</option>
          </select>
          <div className="acs-filter-actions xl:col-span-3">
            <button
              type="button"
              className="acs-btn-primary text-sm"
              onClick={() => setQrOpen(true)}
            >
              批次 QR 认领
            </button>
          </div>
        </div>
      )}
      {notice && (
        <p role="status" className="py-2 text-sm text-success">
          {notice}
        </p>
      )}
      {!canRead ? (
        <p className="py-5 text-secondary">请登录后读取设备列表。</p>
      ) : loading ? (
        <p role="status" className="py-5 text-secondary">
          正在读取设备…
        </p>
      ) : current?.message ? (
        <p role="alert" className="acs-alert-danger">
          {current.message}
        </p>
      ) : (
        <>
          {/* {tab === "pending" && (
            <p className="pb-3 text-sm text-secondary">
              当前网段：{show(current?.subnet)}
            </p>
          )} */}
          <div className="overflow-x-auto">
            <table className="acs-data-table">
              <thead>
                <tr>
                  {(tab === "registered"
                    ? [
                        "设备名称",
                        "MAC 地址",
                        "IP 地址",
                        "设备类型",
                        "通信方式",
                        "固件版本",
                        "状态",
                        "最后心跳时间",
                        "操作",
                      ]
                    : [
                        "MAC 地址",
                        "UID",
                        "IP 地址",
                        "固件版本",
                        "可达状态",
                        "发现来源",
                        "最近发现时间",
                        "PIN 上报时间",
                        "操作",
                      ]
                  ).map((h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tab === "registered"
                  ? (current?.devices ?? []).map((d, i) => (
                      <tr key={d.device_mac ?? i}>
                        <td>{show(d.device_name)}</td>
                        <td>{show(d.device_mac)}</td>
                        <td>{show(d.ip_address)}</td>
                        <td>
                          {d.device_role
                            ? (roles[d.device_role] ?? d.device_role)
                            : "—"}
                        </td>
                        <td>
                          {d.comm_mode
                            ? (modes[d.comm_mode] ?? d.comm_mode)
                            : "—"}
                        </td>
                        <td>{show(d.firmware_ver)}</td>
                        <td>
                          <Status value={d.status} />
                        </td>
                        <td className="whitespace-nowrap">
                          {time(d.last_heartbeat)}
                        </td>
                        <td>
                          <button
                            className="acs-btn-outline"
                            onClick={() => setDetail(d)}
                          >
                            详情
                          </button>
                        </td>
                      </tr>
                    ))
                  : candidates.map((d, i) => (
                      <tr key={d.device_mac ?? i}>
                        <td>{show(d.device_mac)}</td>
                        <td>{show(d.device_uid)}</td>
                        <td>{show(d.ip_address)}</td>
                        <td>{show(d.firmware_ver)}</td>
                        <td>
                          <Status
                            value={
                              d.is_reachable === true
                                ? "可达"
                                : d.is_reachable === false
                                  ? "不可达"
                                  : "未知"
                            }
                          />
                        </td>
                        <td>{show(d.source)}</td>
                        <td className="whitespace-nowrap">
                          {time(d.last_seen_at)}
                        </td>
                        <td className="whitespace-nowrap">
                          {time(d.pin_reported_at)}
                        </td>
                        <td>
                          <button
                            className="acs-btn-outline"
                            disabled={!d.device_mac || d.is_reachable !== true}
                            onClick={() => setClaim(d)}
                          >
                            认领
                          </button>
                        </td>
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>
          {(tab === "pending"
            ? candidates.length
            : (current?.devices.length ?? 0)) === 0 && (
            <p className="py-5 text-center text-sm text-secondary">
              {tab === "pending" ? "暂无待认领设备" : "暂无已纳管设备"}
            </p>
          )}
          {tab === "registered" ? (
            <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
              <span className="text-sm text-secondary">
                共 {current?.total ?? 0} 台
              </span>
              <button
                className="acs-btn-outline"
                disabled={page <= 1}
                onClick={() => {
                  setPage((p) => p - 1);
                  setRevision((v) => v + 1);
                }}
              >
                上一页
              </button>
              <span>
                {page} /{" "}
                {Math.max(1, Math.ceil((current?.total ?? 0) / pageSize))}
              </span>
              <button
                className="acs-btn-outline"
                disabled={page * pageSize >= (current?.total ?? 0)}
                onClick={() => {
                  setPage((p) => p + 1);
                  setRevision((v) => v + 1);
                }}
              >
                下一页
              </button>
              <select
                aria-label="每页数量"
                className="acs-control !w-auto"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                  setRevision((v) => v + 1);
                }}
              >
                {[20, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n} 条/页
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <p className="mt-3 text-sm text-secondary">
              显示 {candidates.length} / {current?.total ?? 0} 台
            </p>
          )}
        </>
      )}
      {detail && (
        <Overlay title="设备详情" close={() => setDetail(null)}>
          <Detail
            fields={[
              ["设备名称", detail.device_name],
              ["MAC", detail.device_mac],
              ["UID", detail.device_uid],
              ["IP", detail.ip_address],
              [
                "设备类型",
                detail.device_role ? roles[detail.device_role] : null,
              ],
              ["通信方式", detail.comm_mode],
              ["固件版本", detail.firmware_ver],
              ["状态", detail.status ? statuses[detail.status] : null],
              ["最后心跳", time(detail.last_heartbeat)],
              ["厂区 ID", detail.site_id],
              ["区域 ID", detail.zone_id],
              ["门点 ID", detail.door_id],
              ["网关地址", detail.gateway_endpoint],
              ["网关 MAC", detail.gw_device_mac],
              ["OSDP 地址", detail.osdp_addr],
              ["防拆策略", detail.tamper_action],
              [
                "Reset 锁定",
                detail.reset_lock_enabled == null
                  ? null
                  : detail.reset_lock_enabled
                    ? "是"
                    : "否",
              ],
              [
                "证书吊销",
                detail.cert_revoked == null
                  ? null
                  : detail.cert_revoked
                    ? "是"
                    : "否",
              ],
            ]}
          />
        </Overlay>
      )}
      {claim && (
        <ClaimForm
          device={claim}
          token={writeToken}
          previewWrite={previewWrite}
          close={() => setClaim(null)}
          unauthorized={onUnauthorized}
          completed={(message) => {
            setClaim(null);
            setNotice(message);
            setRevision((v) => v + 1);
          }}
        />
      )}
      {qrOpen && (
        <QRForm
          token={writeToken}
          previewWrite={previewWrite}
          close={() => {
            setQrOpen(false);
            setRevision((v) => v + 1);
          }}
          unauthorized={onUnauthorized}
        />
      )}
    </section>
  );
}
