import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import Pagination from "../layouts/Pagination";
import { QRCodeSVG } from "qrcode.react";
import {
  listDevices,
  listCandidates,
  claimDevice,
  canPreviewClaim,
  createBatchQR,
  createMaintenanceQR,
  type Candidate,
  type Device,
  type DeviceQuery,
  type ClaimRequest,
  type BatchQR,
  listDoors,
  getDoor,
  createDoor,
  updateDoor,
  listAvailableDoorDevices,
  type Door,
  type CreateDoorRequest,
  type UpdateDoorRequest,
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
type Tab = "doors" | "registered" | "pending";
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
const doorModes = {
  NORMAL: "正常模式",
  HOLD_OPEN: "常开模式",
  FIRE_RELEASE: "火警释放",
  LOCKDOWN: "封锁模式",
};
const exitTypes = {
  BUTTON_REX: "出门按钮",
  SLAVE_OSDP_CARD: "OSDP 副读卡器",
  SLAVE_WIEGAND: "Wiegand 副读卡器",
  MS5T18_FACE: "人脸终端",
};
const defaultDoorConfig = {
  lock_relay_owner: "ENTRY_UNIT",
  mfa_mode: "NONE",
  apb_mode: "NONE",
  in_cooldown_sec: 10,
  in_exceeded_sec: 30,
  is_direction_inverted: false,
  comm_mode: "IP_MQTT",
  relay_delay_ms: 3000,
  counts_occupancy: false,
  in_zone_id: null,
  out_zone_id: null,
} satisfies Partial<CreateDoorRequest>;
type DoorConfig = Required<
  Pick<CreateDoorRequest, keyof typeof defaultDoorConfig>
>;
function doorConfig(door?: Door | null): DoorConfig {
  return {
    ...defaultDoorConfig,
    ...Object.fromEntries(
      Object.keys(defaultDoorConfig).map((key) => [
        key,
        door?.[key as keyof Door] ??
          defaultDoorConfig[key as keyof typeof defaultDoorConfig],
      ]),
    ),
  };
}
const configOptions = {
  lock_relay_owner: {
    ENTRY_UNIT: "进入侧主机",
    EXIT_UNIT: "出门侧设备",
    EXTERNAL_POWER_BOX: "外接电源控制箱",
  },
  comm_mode: modes,
  mfa_mode: {
    NONE: "关闭",
    FACE_AND_CARD: "人脸 + 卡片",
    FACE_AND_PIN: "人脸 + PIN",
  },
  apb_mode: {
    NONE: "关闭",
    SOFT: "软防潜回",
    HARD: "硬防潜回",
    IN_COOLDOWN: "进门冷却",
  },
};
const normalizeMac = (value: string) =>
  value.trim().replace(/[:-]/g, "").toUpperCase();
function exitMacError(value: string, entryMac: string) {
  if (!value.trim()) return "";
  if (
    !/^(?:[0-9a-f]{12}|(?:[0-9a-f]{2}:){5}[0-9a-f]{2}|(?:[0-9a-f]{2}-){5}[0-9a-f]{2})$/i.test(
      value.trim(),
    )
  )
    return "请输入有效的出门端设备 MAC 地址。";
  if (normalizeMac(value) === normalizeMac(entryMac))
    return "进门端与出门端设备 MAC 不能相同。";
  return "";
}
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
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none bg-transparent p-0 text-primary backdrop:bg-overlay"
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
function DoorForm({
  token,
  door,
  close,
  completed,
  unauthorized,
}: {
  token?: string;
  door: Door | null;
  close: () => void;
  completed: () => void;
  unauthorized?: () => void;
}) {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [deviceError, setDeviceError] = useState("");
  const [config, setConfig] = useState<DoorConfig>(() => doorConfig(door));
  const changeConfig = <K extends keyof DoorConfig>(
    key: K,
    value: DoorConfig[K],
  ) => setConfig((old) => ({ ...old, [key]: value }));
  const [code, setCode] = useState(door?.door_code ?? "");
  const [name, setName] = useState(door?.door_name ?? "");
  const [mac, setMac] = useState("");
  const [exit, setExit] = useState<CreateDoorRequest["exit_device_type"]>(
    door?.exit_device_type ?? "BUTTON_REX",
  );
  const [exitMac, setExitMac] = useState(door?.exit_device_mac ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);

  useEffect(() => {
    if (door) return;
    const controller = new AbortController();
    listAvailableDoorDevices(token, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setDevices(rows);
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        setDeviceError(e instanceof Error ? e.message : "读取可用设备失败。");
        if (token && e instanceof ApiError && e.status === 401)
          unauthorized?.();
      });
    return () => controller.abort();
  }, [door, token, unauthorized]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (lock.current || !token) return;
    if (!code.trim() || !name.trim()) return setError("请填写门点代号和名称。");
    if (!door && !devices?.some((d) => d.device_mac === mac))
      return setError("请选择可绑定的门禁终端。");
    if (exit === "MS5T18_FACE") {
      const validation = exitMacError(exitMac, door?.device_mac ?? mac);
      if (validation) return setError(validation);
    }
    if (exit === "BUTTON_REX" && config.apb_mode === "HARD")
      return setError("出门按钮不支持硬防潜回。");
    if (
      [config.in_zone_id, config.out_zone_id].some(
        (v) => v != null && (!Number.isSafeInteger(v) || v <= 0),
      )
    )
      return setError("请输入有效区域 ID。");
    if (exit === "BUTTON_REX" && config.counts_occupancy)
      return setError("出门按钮不支持在场人数统计。");
    if (
      config.counts_occupancy &&
      config.in_zone_id == null &&
      config.out_zone_id == null
    )
      return setError("请配置在场计数所需的区域。");
    if (
      ![
        config.in_cooldown_sec,
        config.in_exceeded_sec,
        config.relay_delay_ms,
      ].every(Number.isInteger) ||
      config.in_cooldown_sec < 0 ||
      config.in_cooldown_sec > 600 ||
      config.relay_delay_ms < 0 ||
      config.in_exceeded_sec < 5 ||
      config.in_exceeded_sec > 600
    )
      return setError("请检查硬件配置数值。");
    if (door && (door.door_id == null || !Number.isInteger(door.version)))
      return setError("门点缺少 ID 或版本号，无法编辑。");

    lock.current = true;
    setBusy(true);
    setError("");
    const fields = {
      door_code: code.trim(),
      door_name: name.trim(),
      exit_device_type: exit,
      exit_device_mac:
        exit === "MS5T18_FACE" ? normalizeMac(exitMac) || null : null,
    };
    try {
      if (door) {
        const initialConfig = doorConfig(door);
        const changed = Object.fromEntries(
          Object.entries(config).filter(
            ([key, value]) => value !== initialConfig[key as keyof DoorConfig],
          ),
        );
        const body: UpdateDoorRequest = {
          ...fields,
          ...changed,
          version: door.version!,
        };
        await updateDoor(token, door.door_id!, body);
      } else {
        const body: CreateDoorRequest = {
          ...fields,
          device_mac: mac,
          ...config,
        };
        await createDoor(token, body);
      }
      completed();
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 409
          ? "门点代号或设备已被占用，或版本已变化，请刷新后重试。"
          : e instanceof Error
            ? e.message
            : "保存门点失败。",
      );
      if (e instanceof ApiError && e.status === 401) unauthorized?.();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <Overlay title={door ? "编辑门点" : "新增门点"} close={close} busy={busy}>
      <form className="acs-form" onSubmit={submit}>
        <fieldset disabled={busy} className="space-y-4">
          <label className="acs-label">
            门点代号 <span className="text-danger">*</span>
            <input
              className="acs-control"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          <label className="acs-label">
            门点名称 <span className="text-danger">*</span>
            <input
              className="acs-control"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {door ? (
            <label className="acs-label">
              进入侧主设备 MAC
              <input
                className="acs-control"
                value={door.device_mac ?? ""}
                disabled
              />
            </label>
          ) : (
            <label className="acs-label">
              进入侧主设备 <span className="text-danger">*</span>
              <select
                className="acs-control"
                required
                value={mac}
                onChange={(e) => setMac(e.target.value)}
              >
                <option value="">请选择未绑定的门禁终端</option>
                {(devices ?? []).map((d) => (
                  <option key={d.device_mac} value={d.device_mac}>
                    {d.device_name || d.device_mac}
                  </option>
                ))}
              </select>
              {devices === null && !deviceError ? (
                <span className="text-sm text-secondary">正在读取设备…</span>
              ) : deviceError ? (
                <span role="alert" className="text-sm text-danger">
                  {deviceError}
                </span>
              ) : (
                devices?.length === 0 && (
                  <span className="text-sm text-secondary">
                    暂无可绑定的已纳管门禁终端。
                  </span>
                )
              )}
            </label>
          )}
          <label className="acs-label">
            出门端设备类型 <span className="text-danger">*</span>
            <select
              className="acs-control"
              value={exit ?? "BUTTON_REX"}
              onChange={(e) => {
                const value = e.target.value as typeof exit;
                setExit(value);
                if (value === "BUTTON_REX") {
                  setConfig((old) => ({
                    ...old,
                    apb_mode: old.apb_mode === "HARD" ? "NONE" : old.apb_mode,
                    counts_occupancy: false,
                  }));
                }
              }}
            >
              {Object.entries(exitTypes).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          {exit === "MS5T18_FACE" && (
            <label className="acs-label">
              出门端设备 MAC（选填）
              <input
                className="acs-control"
                value={exitMac}
                onChange={(e) => setExitMac(e.target.value)}
              />
            </label>
          )}
          <details className="border-t border-border pt-3">
            <summary className="cursor-pointer text-sm font-semibold">
              高级配置
            </summary>
            <div className="mt-3 space-y-4">
              {(
                [
                  ["lock_relay_owner", "继电器归属"],
                  ["comm_mode", "通信方式"],
                  ["mfa_mode", "MFA 模式"],
                  ["apb_mode", "APB 模式"],
                ] as const
              ).map(([key, label]) => (
                <label className="acs-label" key={key}>
                  {label}
                  <select
                    className="acs-control"
                    value={config[key]}
                    onChange={(e) =>
                      changeConfig(
                        key,
                        e.target.value as DoorConfig[typeof key],
                      )
                    }
                  >
                    {Object.entries(configOptions[key]).map(([k, v]) => (
                      <option
                        key={k}
                        value={k}
                        disabled={
                          key === "apb_mode" &&
                          k === "HARD" &&
                          exit === "BUTTON_REX"
                        }
                      >
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              {(
                [
                  ["relay_delay_ms", "继电器延迟（毫秒）", 0, undefined],
                  ["in_cooldown_sec", "进门冷却时间（秒）", 0, 600],
                  ["in_exceeded_sec", "门逾时阈值（秒）", 5, 600],
                ] as const
              ).map(([key, label, min, max]) => (
                <label className="acs-label" key={key}>
                  {label}
                  <input
                    className="acs-control"
                    type="number"
                    required
                    min={min}
                    max={max}
                    step={1}
                    value={Number.isNaN(config[key]) ? "" : config[key]}
                    onChange={(e) => changeConfig(key, e.target.valueAsNumber)}
                  />
                </label>
              ))}
              {(
                [
                  ["in_zone_id", "进入区域 ID"],
                  ["out_zone_id", "离开区域 ID"],
                ] as const
              ).map(([key, label]) => (
                <label className="acs-label" key={key}>
                  {label}
                  <input
                    className="acs-control"
                    type="number"
                    min={1}
                    step={1}
                    value={config[key] ?? ""}
                    onChange={(e) =>
                      changeConfig(
                        key,
                        e.target.value === "" ? null : e.target.valueAsNumber,
                      )
                    }
                  />
                </label>
              ))}
              {(
                [
                  ["is_direction_inverted", "方向反转"],
                  ["counts_occupancy", "计入区域在场人数"],
                ] as const
              ).map(([key, label]) => (
                <label className="flex items-center gap-2 text-sm" key={key}>
                  <input
                    type="checkbox"
                    checked={config[key]}
                    disabled={
                      key === "counts_occupancy" &&
                      exit === "BUTTON_REX" &&
                      !config.counts_occupancy
                    }
                    onChange={(e) => changeConfig(key, e.target.checked)}
                  />
                  {label}
                </label>
              ))}
            </div>
          </details>
        </fieldset>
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
            disabled={!token || busy || (!door && (!devices?.length || !mac))}
          >
            {busy ? "正在保存…" : "保存门点"}
          </button>
        </div>
      </form>
    </Overlay>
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
  const [networkMode, setNetworkMode] = useState<"dhcp" | "static">("dhcp");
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
    if (networkMode === "static" && !ip.trim())
      return setError("请输入固定 IP。");
    if (
      networkMode === "static" &&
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
    if (role === "DOOR_READER" && (!doorCode.trim() || !doorName.trim())) {
      setError("请完整填写门点配置。");
      return;
    }
    if (role === "DOOR_READER" && exit === "MS5T18_FACE") {
      const validation = exitMacError(exitMac, device.device_mac);
      if (validation) return setError(validation);
    }
    const body: ClaimRequest = {
      claim_pin: pin,
      device_role: role,
      ...(name.trim() ? { device_name: name.trim() } : {}),
      ...(networkMode === "static" ? { static_ip: ip.trim() } : {}),
      ...(role === "DOOR_READER"
        ? {
            door: {
              door_code: doorCode.trim(),
              door_name: doorName.trim(),
              device_mac: device.device_mac,
              exit_device_type: exit,
              ...(exit === "MS5T18_FACE" && exitMac.trim()
                ? { exit_device_mac: normalizeMac(exitMac) }
                : {}),
              ...defaultDoorConfig,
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
            网络配置
            <select
              className="acs-control"
              value={networkMode}
              onChange={(e) =>
                setNetworkMode(e.target.value as typeof networkMode)
              }
            >
              <option value="dhcp">DHCP 自动获取</option>
              <option value="static">固定 IP</option>
            </select>
          </label>
          {networkMode === "static" && (
            <label className="acs-label">
              固定 IP <span className="text-danger">*</span>
              <input
                className="acs-control"
                required
                value={ip}
                onChange={(e) => setIp(e.target.value)}
              />
            </label>
          )}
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
                  {Object.entries(exitTypes).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              {exit === "MS5T18_FACE" && (
                <label className="acs-label">
                  出门设备 MAC（选填）
                  <input
                    className="acs-control"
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
  device,
  close,
  unauthorized,
}: {
  token?: string;
  previewWrite?: boolean;
  device?: Device;
  close: () => void;
  unauthorized?: () => void;
}) {
  const maintenance = Boolean(device);
  const [scope, setScope] = useState<"MAINT" | "DEBUG" | "LOG">("MAINT");
  const [ttl, setTtl] = useState(30);
  const [quota, setQuota] = useState(50);
  const [zone, setZone] = useState("");
  const [credential, setCredential] = useState("");
  const [kind, setKind] = useState<"PASSWORD" | "TOTP">("PASSWORD");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  type QRResult = Partial<BatchQR> & { device_mac?: string; scope?: string };
  const [qr, setQr] = useState<QRResult | null>(null);
  const [now, setNow] = useState(Date.now);
  const lock = useRef(false);
  const action = String(
    import.meta.env.VITE_BATCH_CLAIM_STEP_UP_ACTION ?? "",
  ).trim();
  const isPreviewWrite =
    !maintenance && !token && previewWrite && canPreviewClaim();
  const canGenerate = maintenance
    ? Boolean(token && device?.device_mac)
    : isPreviewWrite || Boolean(token && action);
  const expiry = qr?.expires_at ? Date.parse(qr.expires_at) : 0;
  const remaining = Math.max(0, Math.ceil((expiry - now) / 1000));
  useEffect(() => {
    if (!qr) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [qr]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (
      !canGenerate ||
      lock.current ||
      (!maintenance && !isPreviewWrite && !credential)
    )
      return;
    if (
      !Number.isInteger(ttl) ||
      ttl < 1 ||
      ttl > (maintenance ? 60 : 120) ||
      (!maintenance && (!Number.isInteger(quota) || quota < 1 || quota > 500))
    ) {
      setError(maintenance ? "请检查有效期。" : "请检查有效期和配额。");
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
      let result: QRResult | null;
      if (maintenance) {
        if (!token || !device?.device_mac)
          throw new Error("请正式登录并选择设备。");
        const response = await createMaintenanceQR(token, device.device_mac, {
          scope,
          ttl_minutes: ttl,
        });
        if (
          !response ||
          response.device_mac !== device.device_mac ||
          response.scope !== scope
        )
          throw new Error("维修授权响应与所选设备或授权类型不匹配。");
        result = { ...response };
      } else if (isPreviewWrite) {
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
    <Overlay
      title={maintenance ? "单机离线维修 QR" : "批次 QR 认领"}
      dialog
      close={close}
      busy={busy}
    >
      {qr ? (
        <div className="space-y-4">
          {remaining > 0 ? (
            <>
              <div className="acs-qr">
                <QRCodeSVG
                  value={qr.qr_payload!}
                  size={256}
                  level="M"
                  minVersion={maintenance ? 6 : 1}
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
              ...(maintenance
                ? ([
                    ["设备 MAC", qr.device_mac],
                    ["授权类型", qr.scope],
                  ] as [string, unknown][])
                : ([
                    ["最大认领数量", qr.max_devices],
                    ["区域标签", qr.zone_label],
                  ] as [string, unknown][])),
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
            {maintenance && (
              <>
                <Detail
                  fields={[
                    ["设备名称", device?.device_name],
                    ["MAC", device?.device_mac],
                  ]}
                />
                <label className="acs-label">
                  授权类型
                  <select
                    className="acs-control"
                    value={scope}
                    onChange={(e) => setScope(e.target.value as typeof scope)}
                  >
                    <option value="MAINT">维护模式</option>
                    <option value="DEBUG">调试</option>
                    <option value="LOG">导出日志</option>
                  </select>
                </label>
              </>
            )}
            <label className="acs-label">
              有效期（分钟）
              <input
                className="acs-control"
                type="number"
                min={1}
                max={maintenance ? 60 : 120}
                required
                value={ttl}
                onChange={(e) => setTtl(Number(e.target.value))}
              />
            </label>
            {!maintenance && (
              <>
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
            {maintenance || isPreviewWrite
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
  const [doors, setDoors] = useState<Door[]>([]);
  const [doorLoading, setDoorLoading] = useState(false);
  const [doorMessage, setDoorMessage] = useState("");
  const [doorDetail, setDoorDetail] = useState<Door | null>(null);
  const [doorForm, setDoorForm] = useState<Door | null | undefined>(undefined);
  const canOpenDoorForm =
    Boolean(writeToken) || (!token && import.meta.env.DEV && preview);
  const doorRequest = useRef<AbortController | null>(null);
  const [doorRequestState, setDoorRequestState] = useState<{
    edit: boolean;
    error?: string;
  } | null>(null);
  useEffect(() => () => doorRequest.current?.abort(), [token]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [revision, setRevision] = useState(0);
  const [keyword, setKeyword] = useState("");
  const [role, setRole] = useState<"" | Role>("");
  const [status, setStatus] = useState<"" | keyof typeof statuses>("");
  const [site, setSite] = useState("");
  const [filters, setFilters] = useState<DeviceQuery>({});
  const [doorFilters, setDoorFilters] = useState({
    keyword: "",
    status: "",
    exit: "",
  });
  const [pendingKeyword, setPendingKeyword] = useState("");
  const [reach, setReach] = useState("");
  const [detail, setDetail] = useState<Device | null>(null);
  const [claim, setClaim] = useState<Candidate | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [maintenanceOpen, setMaintenanceOpen] = useState(false);
  const [notice, setNotice] = useState("");
  // 操作成功提示在 3 秒后自动清除。
  useEffect(() => {
    if (!notice) return;

    const timer = window.setTimeout(() => {
      setNotice("");
    }, 3000);

    return () => window.clearTimeout(timer);
  }, [notice]);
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
  // 只有已纳管设备使用 Go 分页；其余页签在本地分页。
  const requestPage = tab === "registered" ? page : 1;
  const requestSize = tab === "registered" ? pageSize : 10;
  const current =
    result &&
    result.token === token &&
    result.tab === tab &&
    result.revision === revision &&
    result.page === requestPage &&
    result.pageSize === requestSize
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
  const filteredDoors = doors.filter(
    (door) =>
      [door.door_code, door.door_name, door.device_mac].some((value) =>
        String(value ?? "")
          .toLowerCase()
          .includes(doorFilters.keyword.toLowerCase()),
      ) &&
      (!doorFilters.status || door.status === doorFilters.status) &&
      (!doorFilters.exit || door.exit_device_type === doorFilters.exit),
  );
  const total =
    tab === "doors"
      ? filteredDoors.length
      : tab === "pending"
        ? candidates.length
        : (current?.total ?? 0);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const visiblePage = Math.min(page, pageCount);
  const start = (visiblePage - 1) * pageSize;

  useEffect(() => {
    if (!canRead) return;
    const controller = new AbortController();
    const request = {
      token,
      tab,
      revision,
      page: requestPage,
      pageSize: requestSize,
    };
    async function load() {
      try {
        if (tab === "doors") {
          setDoorLoading(true);
          setDoorMessage("");
          const rows = await listDoors(token, controller.signal);
          if (controller.signal.aborted) return;
          if (!Array.isArray(rows)) throw new Error("门点列表响应格式异常。");
          setDoors(rows);
          return;
        }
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
            { ...filters, page: requestPage, page_size: requestSize },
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
        if (tab === "doors") {
          setDoorMessage(e instanceof Error ? e.message : "读取门点失败。");
        } else {
          setResult({
            ...request,
            devices: [],
            candidates: [],
            total: 0,
            message: e instanceof Error ? e.message : "读取设备失败。",
          });
        }
        if (token && e instanceof ApiError && e.status === 401)
          onUnauthorized?.();
      } finally {
        if (tab === "doors" && !controller.signal.aborted)
          setDoorLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [
    canRead,
    token,
    tab,
    revision,
    requestPage,
    requestSize,
    filters,
    onUnauthorized,
  ]);
  function closeDoorRequest() {
    doorRequest.current?.abort();
    setDoorRequestState(null);
  }
  async function openDoorDetail(door: Door, edit = false) {
    if (door.door_id == null) return;
    doorRequest.current?.abort();
    const controller = new AbortController();
    doorRequest.current = controller;
    setDoorRequestState({ edit });
    try {
      const latest = await getDoor(token, door.door_id, controller.signal);
      if (controller.signal.aborted) return;
      if (!latest) throw new Error("门点详情为空。");
      if (
        edit &&
        (!latest.door_code ||
          !latest.door_name ||
          !latest.exit_device_type ||
          !Number.isInteger(latest.version))
      )
        throw new Error("门点详情缺少必要字段，无法编辑。");
      setDoorRequestState(null);
      if (edit) setDoorForm(latest);
      else setDoorDetail(latest);
    } catch (e) {
      if (controller.signal.aborted) return;
      setDoorRequestState({
        edit,
        error: e instanceof Error ? e.message : "读取门点详情失败。",
      });
      if (token && e instanceof ApiError && e.status === 401)
        onUnauthorized?.();
    }
  }

  function switchTab(next: Tab) {
    if (next === tab) return;
    closeDoorRequest();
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
    <section aria-label="设备发现与认领" className="acs-panel acs-page">
      <div className="acs-panel-header acs-panel-header-tabs">
        {(
          [
            ["doors", "门点管理"],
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
          className="acs-refresh-btn ml-auto self-center"
          title="刷新列表"
          aria-label="刷新列表"
          aria-busy={tab === "doors" ? doorLoading : loading}
          disabled={!canRead || (tab === "doors" ? doorLoading : loading)}
          onClick={() => {
            setRevision((v) => v + 1);
          }}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={
              (tab === "doors" ? doorLoading : loading) ? "animate-spin" : ""
            }
            aria-hidden="true"
          >
            <path d="M20 7v5h-5" />
            <path d="M4 17v-5h5" />
            <path d="M6 7a8 8 0 0 1 13 1l1 4" />
            <path d="M18 17a8 8 0 0 1-13-1l-1-4" />
          </svg>
        </button>
      </div>
      {tab === "doors" ? (
        <form
          className="acs-filter-bar"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            setDoorFilters({
              keyword: String(data.get("keyword") ?? "").trim(),
              status: String(data.get("status") ?? ""),
              exit: String(data.get("exit") ?? ""),
            });
            setPage(1);
          }}
          onReset={(e) => {
            e.preventDefault();
            for (const field of Array.from(e.currentTarget.elements)) {
              if (
                field instanceof HTMLInputElement ||
                field instanceof HTMLSelectElement
              )
                field.value = "";
            }
            setDoorFilters({ keyword: "", status: "", exit: "" });
            setPage(1);
          }}
        >
          <input
            name="keyword"
            aria-label="搜索门点"
            className="acs-control"
            placeholder="门点代号 / 名称 / MAC"
            defaultValue={doorFilters.keyword}
          />
          <select
            name="status"
            aria-label="门点状态"
            className="acs-control"
            defaultValue={doorFilters.status}
          >
            <option value="">全部状态</option>
            {Object.entries(statuses).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select
            name="exit"
            aria-label="出门端类型"
            className="acs-control"
            defaultValue={doorFilters.exit}
          >
            <option value="">全部出门端类型</option>
            {Object.entries(exitTypes).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <div className="acs-filter-actions xl:col-span-2">
            <button className="acs-btn-primary" disabled={!canRead}>
              查询
            </button>
            <button type="reset" className="acs-btn-outline">
              重置
            </button>
            {canOpenDoorForm && (
              <button
                type="button"
                className="acs-btn-primary "
                onClick={() => setDoorForm(null)}
              >
                新增门点
              </button>
            )}
          </div>
        </form>
      ) : tab === "registered" ? (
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
            onChange={(e) => {
              setPendingKeyword(e.target.value);
              setPage(1);
            }}
          />
          <select
            aria-label="可达状态"
            className="acs-control"
            value={reach}
            onChange={(e) => {
              setReach(e.target.value);
              setPage(1);
            }}
          >
            <option value="">全部状态</option>
            <option value="yes">可达</option>
            <option value="no">不可达</option>
          </select>
          <div className="acs-filter-actions xl:col-span-3">
            <button
              type="button"
              className="acs-btn-primary"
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
      ) : tab === "doors" && doorLoading ? (
        <p role="status" className="py-5 text-secondary">
          正在读取门点…
        </p>
      ) : tab === "doors" && doorMessage ? (
        <p role="alert" className="acs-alert-danger">
          {doorMessage}
        </p>
      ) : tab !== "doors" && loading ? (
        <p role="status" className="py-5 text-secondary">
          正在读取设备…
        </p>
      ) : tab !== "doors" && current?.message ? (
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
          {tab === "doors" ? (
            <div className="overflow-x-auto">
              <table className="acs-data-table">
                <thead>
                  <tr>
                    {[
                      "门点代号",
                      "门点名称",
                      "进入侧主设备 MAC",
                      "出门端类型",
                      "通信方式",
                      "状态",
                      "控制模式",
                      "操作",
                    ].map((h) => (
                      <th key={h} scope="col">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredDoors.slice(start, start + pageSize).map((door) => (
                    <tr key={door.door_id ?? door.door_code}>
                      <td>{show(door.door_code)}</td>
                      <td>{show(door.door_name)}</td>
                      <td>{show(door.device_mac)}</td>
                      <td>
                        {exitTypes[
                          door.exit_device_type as keyof typeof exitTypes
                        ] ?? show(door.exit_device_type)}
                      </td>
                      <td>
                        {door.comm_mode
                          ? (modes[door.comm_mode] ?? door.comm_mode)
                          : "—"}
                      </td>
                      <td>
                        <Status value={door.status} />
                      </td>
                      <td>
                        {door.lock_mode
                          ? (doorModes[
                              door.lock_mode as keyof typeof doorModes
                            ] ?? door.lock_mode)
                          : "—"}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="acs-btn-outline !bg-transparent"
                          onClick={() => void openDoorDetail(door)}
                        >
                          详情
                        </button>
                        {canOpenDoorForm && (
                          <button
                            type="button"
                            className="acs-btn-outline !bg-transparent ml-2"
                            onClick={() => void openDoorDetail(door, true)}
                          >
                            编辑
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredDoors.length === 0 && (
                <p className="py-5 text-center text-sm text-secondary">
                  暂无门点
                </p>
              )}
            </div>
          ) : (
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
                              className="acs-btn-outline !bg-transparent"
                              onClick={() => setDetail(d)}
                            >
                              详情
                            </button>
                          </td>
                        </tr>
                      ))
                    : candidates.slice(start, start + pageSize).map((d, i) => (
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
                              disabled={
                                !d.device_mac || d.is_reachable !== true
                              }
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
          )}
          {tab !== "doors" &&
            (tab === "pending"
              ? candidates.length
              : (current?.devices.length ?? 0)) === 0 && (
              <p className="py-5 text-center text-sm text-secondary">
                {tab === "pending" ? "暂无待认领设备" : "暂无已纳管设备"}
              </p>
            )}
          <Pagination
            page={visiblePage}
            pageSize={pageSize}
            total={total}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </>
      )}
      {doorRequestState && (
        <Overlay
          title={doorRequestState.edit ? "编辑门点" : "门点详情"}
          close={closeDoorRequest}
        >
          {doorRequestState.error ? (
            <p role="alert" className="acs-alert-danger">
              {doorRequestState.error}
            </p>
          ) : (
            <p role="status" className="text-secondary">
              正在读取门点…
            </p>
          )}
        </Overlay>
      )}
      {doorForm !== undefined && canOpenDoorForm && (
        <DoorForm
          token={writeToken}
          door={doorForm}
          close={() => setDoorForm(undefined)}
          unauthorized={onUnauthorized}
          completed={() => {
            setDoorForm(undefined);
            setDoorDetail(null);
            setNotice(doorForm ? "门点已更新。" : "门点已新增。");
            setRevision((v) => v + 1);
          }}
        />
      )}
      {doorDetail && (
        <Overlay title="门点详情" close={() => setDoorDetail(null)}>
          <Detail
            fields={[
              ["门点 ID", doorDetail.door_id],
              ["门点代号", doorDetail.door_code],
              ["门点名称", doorDetail.door_name],
              ["进入侧主设备 MAC", doorDetail.device_mac],
              [
                "出门端类型",
                doorDetail.exit_device_type
                  ? (exitTypes[
                      doorDetail.exit_device_type as keyof typeof exitTypes
                    ] ?? doorDetail.exit_device_type)
                  : null,
              ],
              [
                "门点状态",
                doorDetail.status
                  ? (statuses[doorDetail.status as keyof typeof statuses] ??
                    doorDetail.status)
                  : null,
              ],
              [
                "控制模式",
                doorDetail.lock_mode
                  ? (doorModes[
                      doorDetail.lock_mode as keyof typeof doorModes
                    ] ?? doorDetail.lock_mode)
                  : null,
              ],
              ["模式变更时间", time(doorDetail.lock_mode_changed_at)],
              ["模式变更管理员 ID", doorDetail.lock_mode_changed_by],
              ["出门端 MAC", doorDetail.exit_device_mac],
              ["继电器归属", doorDetail.lock_relay_owner],
              ["通信方式", doorDetail.comm_mode],
              ["MFA 模式", doorDetail.mfa_mode],
              ["APB 模式", doorDetail.apb_mode],
              ["冷却时间（秒）", doorDetail.in_cooldown_sec],
              ["门逾时阈值（秒）", doorDetail.in_exceeded_sec],
              ["继电器延迟（毫秒）", doorDetail.relay_delay_ms],
              [
                "方向反转",
                doorDetail.is_direction_inverted == null
                  ? null
                  : doorDetail.is_direction_inverted
                    ? "是"
                    : "否",
              ],
              [
                "计入在场人数",
                doorDetail.counts_occupancy == null
                  ? null
                  : doorDetail.counts_occupancy
                    ? "是"
                    : "否",
              ],
              ["进入区域 ID", doorDetail.in_zone_id],
              ["离开区域 ID", doorDetail.out_zone_id],
              ["版本", doorDetail.version],
            ]}
          />
        </Overlay>
      )}
      {detail && (!maintenanceOpen || !writeToken) && (
        <Overlay
          title="设备详情"
          close={() => {
            setMaintenanceOpen(false);
            setDetail(null);
          }}
        >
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
          {writeToken && detail.device_mac && (
            <button
              type="button"
              className="acs-btn-outline mt-4 w-full"
              onClick={() => setMaintenanceOpen(true)}
            >
              单机离线维修 QR
            </button>
          )}
        </Overlay>
      )}
      {detail && maintenanceOpen && writeToken && (
        <QRForm
          token={writeToken}
          device={detail}
          close={() => setMaintenanceOpen(false)}
          unauthorized={onUnauthorized}
        />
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
