import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import Pagination from "../layouts/Pagination";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { QRCodeSVG } from "qrcode.react";
import {
  listDevices,
  listCandidates,
  suggestStaticIp,
  claimDevice,
  unclaimDevice,
  // canPreviewClaim,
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
import { ApiError, LocalizedError, getErrorText } from "../api/client";
type Props = {
  token?: string;
  permissions?: string[];
  onUnauthorized?: () => void;
  onBreadcrumbChange?: (label: string) => void;
};
type Role = ClaimRequest["device_role"];
type Tab = "doors" | "registered" | "pending";
const roles: Record<Role, string> = {
  DOOR_READER: "devices.role.DOOR_READER",
  DINING_KIOSK: "devices.role.DINING_KIOSK",
  TURNSTILE: "devices.role.TURNSTILE",
  SENSOR: "devices.role.SENSOR",
  GATEWAY: "devices.role.GATEWAY",
};
const statuses = {
  ONLINE: "devices.status.ONLINE",
  OFFLINE: "devices.status.OFFLINE",
  ALARM: "devices.status.ALARM",
  MAINTENANCE: "devices.status.MAINTENANCE",
} as const;
const modes = { IP_MQTT: "IP / MQTT", RS485_OSDP: "RS-485 / OSDP" };
const doorModes = {
  NORMAL: "devices.lockMode.NORMAL",
  HOLD_OPEN: "devices.lockMode.HOLD_OPEN",
  FIRE_RELEASE: "devices.lockMode.FIRE_RELEASE",
  LOCKDOWN: "devices.lockMode.LOCKDOWN",
};
const exitTypes = {
  BUTTON_REX: "devices.exitType.BUTTON_REX",
  SLAVE_OSDP_CARD: "devices.exitType.SLAVE_OSDP_CARD",
  SLAVE_WIEGAND: "devices.exitType.SLAVE_WIEGAND",
  MS5T18_FACE: "devices.exitType.MS5T18_FACE",
};
const discoverySources = {
  MDNS: "devices.discoverySource.MDNS",
  RESCAN: "devices.discoverySource.RESCAN",
};
const tamperActions = {
  LOCK_DOOR: "devices.tamper.LOCK_DOOR",
  ZEROIZE: "devices.tamper.ZEROIZE",
};
const scopes = {
  MAINT: "devices.scope.MAINT",
  DEBUG: "devices.scope.DEBUG",
  LOG: "devices.scope.LOG",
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
    ENTRY_UNIT: "devices.relayOwner.ENTRY_UNIT",
    EXIT_UNIT: "devices.relayOwner.EXIT_UNIT",
    EXTERNAL_POWER_BOX: "devices.relayOwner.EXTERNAL_POWER_BOX",
  },
  comm_mode: modes,
  mfa_mode: {
    NONE: "devices.close",
    FACE_AND_CARD: "devices.mfa.FACE_AND_CARD",
    FACE_AND_PIN: "devices.mfa.FACE_AND_PIN",
  },
  apb_mode: {
    NONE: "devices.close",
    SOFT: "devices.apb.SOFT",
    HARD: "devices.apb.HARD",
    IN_COOLDOWN: "devices.apb.IN_COOLDOWN",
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
    return "devices.error.invalidExitMac";
  if (normalizeMac(value) === normalizeMac(entryMac))
    return "devices.error.sameMac";
  return "";
}
// 字符串保存翻译 Key；Error 保存原始错误及可选翻译信息。
type DeviceMessage = string | Error;
type Notice = string | { provisionStatus: string };
const provisionStates = {
  NOT_REQUESTED: "devices.provision.NOT_REQUESTED",
  QUEUED: "devices.provision.QUEUED",
  DELIVERED: "devices.provision.DELIVERED",
  ACKED: "devices.provision.ACKED",
};
function renderMessage(t: TFunction, message: DeviceMessage) {
  return typeof message === "string"
    ? message
      ? t(message)
      : ""
    : getErrorText(t, message);
}

const show = (v: unknown) => (v == null || v === "" ? "—" : String(v));
const time = (v: string | null | undefined, locale: string) =>
  v && Number.isFinite(Date.parse(v))
    ? new Date(v).toLocaleString(locale)
    : "—";
function enumLabel(
  t: TFunction,
  options: Record<string, string>,
  value?: string | null,
) {
  if (!value) return null;
  const label = Object.prototype.hasOwnProperty.call(options, value)
    ? options[value]
    : undefined;
  return label?.startsWith("devices.") ? t(label) : (label ?? value);
}
function Status({ value }: { value?: string }) {
  const { t } = useTranslation();
  const color =
    value === "ONLINE" || value === "devices.reach.reachable"
      ? "text-success"
      : value === "ALARM"
        ? "text-danger"
        : value === "MAINTENANCE"
          ? "text-warning"
          : "text-secondary";
  return (
    <span className={`acs-status ${color}`}>
      {value && value in statuses
        ? t(statuses[value as keyof typeof statuses])
        : value?.startsWith("devices.reach.")
          ? t(value)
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
              className="acs-icon-btn acs-close-btn"
              aria-label={t("devices.close")}
              disabled={busy}
              onClick={close}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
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
function Detail({ fields }: { fields: [string, unknown][] }) {
  const { t } = useTranslation();
  return (
    <dl className="acs-detail-grid">
      {fields.map(([k, v]) => (
        <div key={k}>
          <dt>{k.startsWith("devices.") ? t(k) : k}</dt>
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
  const { t } = useTranslation();
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [deviceError, setDeviceError] = useState<DeviceMessage>("");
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
  const [error, setError] = useState<DeviceMessage>("");
  const lock = useRef(false);

  useEffect(() => {
    if (door || !token) return;
    const controller = new AbortController();
    // listAvailableDoorDevices(token, controller.signal)
    listAvailableDoorDevices(token, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setDevices(rows);
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        setDeviceError(
          e instanceof Error ? e : "devices.error.availableDevices",
        );
        if (e instanceof ApiError && e.status === 401) unauthorized?.();
      });
    return () => controller.abort();
    // }, [door, token, unauthorized]);
  }, [door, token, unauthorized]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    // if (lock.current || !token) return;
    if (!token || lock.current) return;
    if (!code.trim() || !name.trim())
      return setError("devices.error.requiredDoor");
    if (!door && !devices?.some((d) => d.device_mac === mac))
      return setError("devices.error.selectDoorReader");
    if (exit === "MS5T18_FACE") {
      const validation = exitMacError(exitMac, door?.device_mac ?? mac);
      if (validation) return setError(validation);
    }
    if (exit === "BUTTON_REX" && config.apb_mode === "HARD")
      return setError("devices.error.hardApb");
    if (
      [config.in_zone_id, config.out_zone_id].some(
        (v) => v != null && (!Number.isSafeInteger(v) || v <= 0),
      )
    )
      return setError("devices.error.invalidZone");
    if (exit === "BUTTON_REX" && config.counts_occupancy)
      return setError("devices.error.buttonOccupancy");
    if (
      config.counts_occupancy &&
      config.in_zone_id == null &&
      config.out_zone_id == null
    )
      return setError("devices.error.occupancyZone");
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
      return setError("devices.error.hardwareValues");
    if (door && (door.door_id == null || !Number.isInteger(door.version)))
      return setError("devices.error.missingDoorVersion");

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
        // await updateDoor(token, door.door_id!, body);
        await updateDoor(token, door.door_id!, body);
      } else {
        const body: CreateDoorRequest = {
          ...fields,
          device_mac: mac,
          ...config,
        };
        // await createDoor(token, body);
        await createDoor(token, body);
      }
      completed();
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 409
          ? "devices.error.doorConflict"
          : e instanceof Error
            ? e
            : "devices.error.saveDoor",
      );
      if (e instanceof ApiError && e.status === 401) unauthorized?.();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <Overlay
      title={door ? t("devices.editDoor") : t("devices.addDoor")}
      close={close}
      busy={busy}
    >
      <form className="acs-form" onSubmit={submit}>
        <fieldset disabled={busy} className="space-y-4">
          <label className="acs-label">
            {t("devices.doorCode")} <span className="text-danger">*</span>
            <input
              className="acs-control"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          <label className="acs-label">
            {t("devices.doorName")} <span className="text-danger">*</span>
            <input
              className="acs-control"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {door ? (
            <label className="acs-label">
              {t("devices.entryMac")}
              <input
                className="acs-control"
                value={door.device_mac ?? ""}
                disabled
              />
            </label>
          ) : (
            <label className="acs-label">
              {t("devices.entryDevice")} <span className="text-danger">*</span>
              <select
                className="acs-control"
                required
                value={mac}
                onChange={(e) => setMac(e.target.value)}
              >
                <option value="">{t("devices.selectUnbound")}</option>
                {(devices ?? []).map((d) => (
                  <option key={d.device_mac} value={d.device_mac}>
                    {d.device_name || d.device_mac}
                  </option>
                ))}
              </select>
              {devices === null && !deviceError ? (
                <span className="text-sm text-secondary">
                  {t("devices.loadingDevices")}
                </span>
              ) : deviceError ? (
                <span role="alert" className="text-sm text-danger">
                  {renderMessage(t, deviceError)}
                </span>
              ) : (
                devices?.length === 0 && (
                  <span className="text-sm text-secondary">
                    {t("devices.noBindableDevices")}
                  </span>
                )
              )}
            </label>
          )}
          <label className="acs-label">
            {t("devices.exitDeviceType")} <span className="text-danger">*</span>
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
                  {v.startsWith("devices.") ? t(v) : v}
                </option>
              ))}
            </select>
          </label>
          {exit === "MS5T18_FACE" && (
            <label className="acs-label">
              {t("devices.exitMacOptional")}
              <input
                className="acs-control"
                value={exitMac}
                onChange={(e) => setExitMac(e.target.value)}
              />
            </label>
          )}
          <details className="border-t border-border pt-3">
            <summary className="cursor-pointer text-sm font-semibold">
              {t("devices.advanced")}
            </summary>
            <div className="mt-3 space-y-4">
              {(
                [
                  ["lock_relay_owner", "devices.relayOwnerLabel"],
                  ["comm_mode", "devices.commMode"],
                  ["mfa_mode", "devices.mfaMode"],
                  ["apb_mode", "devices.apbMode"],
                ] as const
              ).map(([key, label]) => (
                <label className="acs-label" key={key}>
                  {t(label)}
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
                        {v.startsWith("devices.") ? t(v) : v}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              {(
                [
                  ["relay_delay_ms", "devices.relayDelay", 0, undefined],
                  ["in_cooldown_sec", "devices.inCooldown", 0, 600],
                  ["in_exceeded_sec", "devices.exceeded", 5, 600],
                ] as const
              ).map(([key, label, min, max]) => (
                <label className="acs-label" key={key}>
                  {t(label)}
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
                  ["in_zone_id", "devices.inZone"],
                  ["out_zone_id", "devices.outZone"],
                ] as const
              ).map(([key, label]) => (
                <label className="acs-label" key={key}>
                  {t(label)}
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
                  ["is_direction_inverted", "devices.inverted"],
                  ["counts_occupancy", "devices.countsOccupancy"],
                ] as const
              ).map(([key, label]) => (
                <label
                  className="flex items-center gap-2 text-sm leading-5"
                  key={key}
                >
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
                  <span>{t(label)}</span>
                </label>
              ))}
            </div>
          </details>
        </fieldset>
        {error && (
          <p role="alert" className="acs-alert-danger">
            {renderMessage(t, error)}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="acs-btn-outline"
            disabled={busy}
            onClick={close}
          >
            {t("devices.cancel")}
          </button>
          <button
            className="acs-btn-primary"
            // disabled={!token || busy || (!door && (!devices?.length || !mac))}
            disabled={!token || busy || (!door && (!devices?.length || !mac))}
          >
            {busy ? t("devices.saving") : t("devices.saveDoor")}
          </button>
        </div>
      </form>
    </Overlay>
  );
}

function UnclaimForm({
  token,
  unauthorized,
  device,
  close,
  completed,
}: {
  token?: string;
  unauthorized?: () => void;
  device: Device;
  close: () => void;
  completed: () => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<DeviceMessage>("");
  const lock = useRef(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!token || lock.current || !device.device_mac) return;
    const data = new FormData(e.currentTarget);
    const reason = String(data.get("reason") ?? "").trim();
    if (!reason || reason.length > 200)
      return setError("devices.error.unclaimReason");

    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const r = await unclaimDevice(token, device.device_mac, {
        reason,
        purge: data.has("purge"),
        revoke_cert: data.has("revoke_cert"),
      });
      if (r?.claim_status !== "PENDING")
        throw new LocalizedError("devices.error.unclaimUnconfirmed");
      completed();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) unauthorized?.();
      setError(e instanceof Error ? e : "devices.error.unclaimFailed");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <Overlay title={t("devices.unclaim")} close={close} busy={busy}>
      <Detail
        fields={[
          ["devices.deviceName", device.device_name],
          ["MAC", device.device_mac],
          ["devices.currentIp", device.ip_address],
          ["devices.deviceType", enumLabel(t, roles, device.device_role)],
        ]}
      />
      <form className="acs-form mt-5" onSubmit={submit}>
        <fieldset disabled={busy} className="space-y-4">
          <label className="acs-label">
            {t("devices.unclaimReason")} <span className="text-danger">*</span>
            <textarea
              className="acs-control !h-24"
              name="reason"
              required
              maxLength={200}
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="purge" />
            {t("devices.unclaimPurge")}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="revoke_cert" defaultChecked />
            {t("devices.unclaimRevokeCert")}
          </label>
          <p className="text-sm text-secondary">{t("devices.unclaimNotice")}</p>
        </fieldset>
        {error && (
          <p role="alert" className="acs-alert-danger mt-3">
            {renderMessage(t, error)}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="acs-btn-outline"
            disabled={busy}
            onClick={close}
          >
            {t("devices.cancel")}
          </button>
          <button
            className="acs-btn-primary"
            disabled={!token || busy || !device.device_mac}
          >
            {t(busy ? "devices.unclaiming" : "devices.confirmUnclaim")}
          </button>
        </div>
      </form>
    </Overlay>
  );
}

function ClaimForm({
  device,
  token,
  // previewWrite = false,
  close,
  completed,
  unauthorized,
}: {
  device: Candidate;
  token?: string;
  // previewWrite?: boolean;
  close: () => void;
  completed: (message: Notice) => void;
  unauthorized?: () => void;
}) {
  const { t, i18n } = useTranslation();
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
  const [suggesting, setSuggesting] = useState(false);
  const [error, setError] = useState<DeviceMessage>("");
  const lock = useRef(false);
  // const canSubmit = Boolean(token) || (previewWrite && canPreviewClaim());
  async function requestSuggestedIp() {
    if (!token || lock.current || networkMode !== "static") return;
    lock.current = true;
    setSuggesting(true);
    setError("");
    try {
      const result = await suggestStaticIp(token);
      const address = result?.suggestions?.[0]?.address;
      if (!address) throw new LocalizedError("devices.error.noSuggestedIp");
      setIp(address);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) unauthorized?.();
      setError(e instanceof Error ? e : "devices.error.suggestIpFailed");
    } finally {
      lock.current = false;
      setSuggesting(false);
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (
      !token ||
      !device.device_mac ||
      device.is_reachable !== true ||
      lock.current
    )
      return;
    if (!/^\d{6}$/.test(pin)) {
      setError("devices.error.pin");
      return;
    }
    if (networkMode === "static" && !ip.trim())
      return setError("devices.error.staticIp");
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
      setError("devices.error.invalidIp");
      return;
    }
    if (role === "DOOR_READER" && !confirmed) {
      setError("devices.error.confirmDefaults");
      return;
    }
    if (role === "DOOR_READER" && (!doorCode.trim() || !doorName.trim())) {
      setError("devices.error.doorConfig");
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
      // const r = await claimDevice(token, device.device_mac, body, previewWrite);
      const r = await claimDevice(token, device.device_mac, body);
      if (r?.claim_status !== "CLAIMED")
        throw new LocalizedError("devices.error.claimUnconfirmed");
      completed({ provisionStatus: show(r.provision_status) });
    } catch (e) {
      setError(e instanceof Error ? e : "devices.error.claimFailed");
      if (e instanceof ApiError && e.status === 401) unauthorized?.();
    } finally {
      lock.current = false;
      setBusy(false);
      setPin("");
    }
  }
  return (
    <Overlay
      title={t("devices.claimTitle")}
      close={close}
      busy={busy || suggesting}
    >
      <Detail
        fields={[
          ["MAC", device.device_mac],
          ["devices.currentIp", device.ip_address],
          ["UID", device.device_uid],
          [
            "devices.pinReportedAt",
            time(
              device.pin_reported_at,
              i18n.resolvedLanguage || i18n.language,
            ),
          ],
        ]}
      />
      <form className="acs-form mt-5" onSubmit={submit}>
        <fieldset disabled={busy || suggesting} className="space-y-4">
          <label className="acs-label">
            {t("devices.dynamicPin")} <span className="text-danger">*</span>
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
            {t("devices.networkConfig")}
            <select
              className="acs-control"
              value={networkMode}
              onChange={(e) =>
                setNetworkMode(e.target.value as typeof networkMode)
              }
            >
              <option value="dhcp">{t("devices.dhcp")}</option>
              <option value="static">{t("devices.staticIp")}</option>
            </select>
          </label>
          {networkMode === "static" && (
            <div className="acs-label">
              <label htmlFor="claim-static-ip">
                {t("devices.staticIp")} <span className="text-danger">*</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="claim-static-ip"
                  className="acs-control min-w-0 flex-1"
                  required
                  value={ip}
                  onChange={(e) => setIp(e.target.value)}
                />
                <button
                  type="button"
                  className="acs-btn-primary shrink-0 whitespace-nowrap"
                  onClick={() => void requestSuggestedIp()}
                >
                  {t(suggesting ? "devices.suggestingIp" : "devices.suggestIp")}
                </button>
              </div>
            </div>
          )}
          <label className="acs-label">
            {t("devices.nameOptional")}
            <input
              className="acs-control"
              maxLength={96}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="acs-label">
            {t("devices.deviceType")}
            <select
              className="acs-control"
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
            >
              {Object.entries(roles).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.startsWith("devices.") ? t(v) : v}
                </option>
              ))}
            </select>
          </label>
          {role === "DOOR_READER" && (
            <>
              <label className="acs-label">
                {t("devices.doorCode")} <span className="text-danger">*</span>
                <input
                  className="acs-control"
                  required
                  value={doorCode}
                  onChange={(e) => setDoorCode(e.target.value)}
                />
              </label>
              <label className="acs-label">
                {t("devices.doorName")} <span className="text-danger">*</span>
                <input
                  className="acs-control"
                  required
                  value={doorName}
                  onChange={(e) => setDoorName(e.target.value)}
                />
              </label>
              <label className="acs-label">
                {t("devices.claimExitType")}
                <select
                  className="acs-control"
                  value={exit}
                  onChange={(e) => setExit(e.target.value as typeof exit)}
                >
                  {Object.entries(exitTypes).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.startsWith("devices.") ? t(v) : v}
                    </option>
                  ))}
                </select>
              </label>
              {exit === "MS5T18_FACE" && (
                <label className="acs-label">
                  {t("devices.claimExitMac")}
                  <input
                    className="acs-control"
                    value={exitMac}
                    onChange={(e) => setExitMac(e.target.value)}
                  />
                </label>
              )}
              <p className="text-sm text-secondary">
                {t("devices.defaultConfigNotice")}
              </p>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  required
                />
                {t("devices.confirmDefaultConfig")}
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
            {renderMessage(t, error)}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="acs-btn-outline"
            disabled={busy || suggesting}
            onClick={close}
          >
            {t("devices.cancel")}
          </button>
          <button
            className="acs-btn-primary"
            disabled={
              !token ||
              busy ||
              suggesting ||
              !device.device_mac ||
              device.is_reachable !== true
            }
          >
            {busy ? t("devices.claiming") : t("devices.confirmClaim")}
          </button>
        </div>
      </form>
    </Overlay>
  );
}
function QRForm({
  token,
  // previewWrite = false,
  device,
  close,
  unauthorized,
}: {
  token?: string;
  // previewWrite?: boolean;
  device?: Device;
  close: () => void;
  unauthorized?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const maintenance = Boolean(device);
  const [scope, setScope] = useState<"MAINT" | "DEBUG" | "LOG">("MAINT");
  const [ttl, setTtl] = useState(30);
  const [quota, setQuota] = useState(50);
  const [zone, setZone] = useState("");
  const [credential, setCredential] = useState("");
  const [kind, setKind] = useState<"PASSWORD" | "TOTP">("PASSWORD");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<DeviceMessage>("");
  type QRResult = Partial<BatchQR> & { device_mac?: string; scope?: string };
  const [qr, setQr] = useState<QRResult | null>(null);
  const [now, setNow] = useState(Date.now);
  const lock = useRef(false);
  // const action = String(
  // import.meta.env.VITE_BATCH_CLAIM_STEP_UP_ACTION ?? "",
  // ).trim();
  // const isPreviewWrite =
  // !maintenance && !token && previewWrite && canPreviewClaim();
  // const canGenerate = maintenance
  // ? Boolean(token && device?.device_mac)
  // : isPreviewWrite || Boolean(token && action);
  const action = String(
    import.meta.env.VITE_BATCH_CLAIM_STEP_UP_ACTION ?? "",
  ).trim();
  const canGenerate = Boolean(
    token && (maintenance ? device?.device_mac : action && credential),
  );
  const expiry = qr?.expires_at ? Date.parse(qr.expires_at) : 0;
  const remaining = Math.max(0, Math.ceil((expiry - now) / 1000));
  useEffect(() => {
    if (!qr) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [qr]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    // if (
    // !canGenerate ||
    // lock.current ||
    // (!maintenance && !isPreviewWrite && !credential)
    // )
    // return;
    // 维修授权仍需正式登录；保留表单但不发起请求。
    // if (maintenance || lock.current) return;
    if (!token || !canGenerate || lock.current) return;
    if (
      !Number.isInteger(ttl) ||
      ttl < 1 ||
      ttl > (maintenance ? 60 : 120) ||
      (!maintenance && (!Number.isInteger(quota) || quota < 1 || quota > 500))
    ) {
      setError(maintenance ? "devices.error.ttl" : "devices.error.ttlQuota");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      // const body = {
      //   ttl_minutes: ttl,
      //   max_devices: quota,
      //   ...(zone.trim() ? { zone_label: zone.trim() } : {}),
      // };
      // // let result: QRResult | null;
      // // if (maintenance) {
      // // if (!token || !device?.device_mac)
      // // throw new Error("请正式登录并选择设备。");
      // // const response = await createMaintenanceQR(token, device.device_mac, {
      // // scope,
      // // ttl_minutes: ttl,
      // // });
      // // if (
      // // !response ||
      // // response.device_mac !== device.device_mac ||
      // // response.scope !== scope
      // // )
      // // throw new Error("维修授权响应与所选设备或授权类型不匹配。");
      // // result = { ...response };
      // // } else if (isPreviewWrite) {
      // // result = await createBatchQR(undefined, undefined, body, true);
      // // } else {
      // // if (!token || !action || !credential)
      // // throw new Error("请正式登录并完成二次认证。");
      // // const step = await stepUpAuth(token, {
      // // reauth_credential: { type: kind, value: credential },
      // // target_action: action,
      // // });
      // // if (!step?.step_up_token || step.authorized_action !== action)
      // // throw new Error("二次认证未返回匹配的授权令牌。");
      // // result = await createBatchQR(token, step.step_up_token, body);
      // // }
      // // 使用原 Demo 的真实批次认领接口，不构造认证令牌。
      // const result: QRResult | null = await createBatchQR(
      //   undefined,
      //   undefined,
      //   body,
      // );
      let result: QRResult | null;

      if (maintenance) {
        if (!device?.device_mac)
          throw new LocalizedError("devices.error.missingMac");

        const response = await createMaintenanceQR(token, device.device_mac, {
          scope,
          ttl_minutes: ttl,
        });

        if (
          !response ||
          response.device_mac !== device.device_mac ||
          response.scope !== scope
        )
          throw new LocalizedError("devices.error.maintenanceMismatch");

        result = { ...response };
      } else {
        // Step-up 的 401 可能表示二次验证失败，而不是登录失效。
        const step = await stepUpAuth(token, {
          reauth_credential: { type: kind, value: credential },
          target_action: action,
        }).catch((e: unknown) => {
          setError(e instanceof Error ? e : "devices.error.stepUpRequired");
          return null;
        });
        if (!step) return;
        if (!step.step_up_token || step.authorized_action !== action)
          throw new LocalizedError("devices.error.stepUpRequired");
        result = await createBatchQR(token, step.step_up_token, {
          ttl_minutes: ttl,
          max_devices: quota,
          ...(zone.trim() ? { zone_label: zone.trim() } : {}),
        });
      }
      if (
        !result?.qr_payload ||
        !result.expires_at ||
        !Number.isFinite(Date.parse(result.expires_at))
      )
        throw new LocalizedError("devices.error.incompleteQr");
      setNow(Date.now());
      setQr(result);
    } catch (e) {
      setError(e instanceof Error ? e : "devices.error.generateFailed");
      if (e instanceof ApiError && e.status === 401) unauthorized?.();
    } finally {
      setCredential("");
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Overlay
      title={maintenance ? t("devices.maintenanceQr") : t("devices.batchQr")}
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
                {t("devices.remaining", {
                  minutes: Math.floor(remaining / 60),
                  seconds: remaining % 60,
                })}
              </p>
            </>
          ) : (
            <p role="status" className="text-center text-warning">
              {t("devices.qrExpired")}
            </p>
          )}
          <Detail
            fields={[
              ...(maintenance
                ? ([
                    ["devices.deviceMac", qr.device_mac],
                    ["devices.scopeLabel", enumLabel(t, scopes, qr.scope)],
                  ] as [string, unknown][])
                : ([
                    ["devices.maxDevices", qr.max_devices],
                    ["devices.zoneLabel", qr.zone_label],
                  ] as [string, unknown][])),
              [
                "devices.expiresAt",
                time(qr.expires_at, i18n.resolvedLanguage || i18n.language),
              ],
            ]}
          />
          {/* <p className="text-sm text-secondary">{t("devices.qrStillValid")}</p> */}
          {/* <button className="acs-btn-outline" onClick={close}>
            X
          </button> */}
        </div>
      ) : (
        <form className="acs-form" onSubmit={submit}>
          <fieldset disabled={busy} className="space-y-3">
            {maintenance && (
              <>
                <Detail
                  fields={[
                    ["devices.deviceName", device?.device_name],
                    ["MAC", device?.device_mac],
                  ]}
                />
                <label className="acs-label">
                  {t("devices.scopeLabel")}
                  <select
                    className="acs-control"
                    value={scope}
                    onChange={(e) => setScope(e.target.value as typeof scope)}
                  >
                    <option value="MAINT">{t("devices.scope.MAINT")}</option>
                    <option value="DEBUG">{t("devices.scope.DEBUG")}</option>
                    <option value="LOG">{t("devices.scope.LOG")}</option>
                  </select>
                </label>
              </>
            )}
            <label className="acs-label">
              {t("devices.ttlMinutes")}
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
                  {t("devices.maxDevices")}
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
                  {t("devices.zoneOptional")}
                  <input
                    className="acs-control"
                    maxLength={32}
                    value={zone}
                    onChange={(e) => setZone(e.target.value)}
                  />
                </label>
                <>
                  <label className="acs-label">
                    {t("devices.stepUpMethod", {
                      defaultValue: "二次验证方式",
                    })}
                    <select
                      className="acs-control"
                      value={kind}
                      onChange={(e) => {
                        setKind(e.target.value as typeof kind);
                        setCredential("");
                      }}
                    >
                      <option value="PASSWORD">
                        {t("devices.stepUpPassword", {
                          defaultValue: "管理员密码",
                        })}
                      </option>
                      <option value="TOTP">
                        {t("devices.stepUpTotp", {
                          defaultValue: "动态验证码",
                        })}
                      </option>
                    </select>
                  </label>
                  <label className="acs-label">
                    {t("devices.stepUpCredential", {
                      defaultValue: "验证凭证",
                    })}{" "}
                    <span className="text-danger">*</span>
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
              </>
            )}
          </fieldset>
          {!maintenance && !action && (
            <p className="text-sm text-secondary">
              {t("devices.error.stepUpRequired")}
            </p>
          )}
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
          {/* {maintenance && (
            <p className="text-sm text-secondary">维修授权需正式登录后生成。</p>
          )} */}
          {error && (
            <p role="alert" className="acs-alert-danger">
              {renderMessage(t, error)}
            </p>
          )}
          <button
            className="acs-btn-primary w-full"
            // disabled={!canGenerate || busy}
            // disabled={maintenance || busy}
            disabled={!canGenerate || busy}
          >
            {/* {maintenance || isPreviewWrite
              ? busy
                ? "正在生成…"
                : "生成二维码"
              : busy
                ? "正在验证并生成…"
                : "验证并生成二维码"} */}
            {busy ? t("devices.generating") : t("devices.generateQr")}
          </button>
        </form>
      )}
    </Overlay>
  );
}
// export default function DevicesPage({
// token,
// preview = false,
// permissions = [],
// onUnauthorized,
// }: Props) {
// const writeToken =
// token && permissions.includes("ALL_PERMISSIONS") ? token : undefined;
// const previewWrite = !token && preview && canPreviewClaim();
// const canRead = Boolean(token) || (import.meta.env.DEV && preview);
// 【Demo】直接初始化页面，不使用虚拟管理员。
const pageTabs = [
  ["doors", "devices.tabs.doors"],
  ["registered", "devices.tabs.registered"],
  ["pending", "devices.tabs.pending"],
] as const;

export default function DevicesPage(props: Props = {}) {
  const scope = JSON.stringify([
    props.token,
    [...(props.permissions ?? [])].sort(),
  ]);
  return <DevicesPageContent key={scope} {...props} />;
}

function DevicesPageContent({
  token,
  permissions = [],
  onUnauthorized,
  onBreadcrumbChange,
}: Props) {
  const writeToken =
    token && permissions.includes("ALL_PERMISSIONS") ? token : undefined;
  const canRead = Boolean(
    token &&
    (permissions.includes("ALL_PERMISSIONS") ||
      permissions.includes("DOOR_READ")),
  );
  const canOpenDoorForm = Boolean(writeToken);
  // 设备读写权限码待 Go 确认，暂仅向超级管理员开放设备页签。
  const { t, i18n } = useTranslation();
  const [tab, setTab] = useState<Tab>("doors");
  const canReadTab = canRead && (tab === "doors" || Boolean(writeToken));
  // 复用当前页签名称，同步到公共面包屑。
  useLayoutEffect(() => {
    onBreadcrumbChange?.(t(pageTabs.find(([id]) => id === tab)![1]));
  }, [tab, t, onBreadcrumbChange]);
  const [doors, setDoors] = useState<Door[]>([]);
  const [doorLoading, setDoorLoading] = useState(false);
  const [doorMessage, setDoorMessage] = useState<DeviceMessage>("");
  const [doorDetail, setDoorDetail] = useState<Door | null>(null);
  const [doorForm, setDoorForm] = useState<Door | null | undefined>(undefined);
  // const canOpenDoorForm =
  // Boolean(writeToken) || (!token && import.meta.env.DEV && preview);
  const doorRequest = useRef<AbortController | null>(null);
  const [doorRequestState, setDoorRequestState] = useState<{
    edit: boolean;
    error?: DeviceMessage;
  } | null>(null);
  // useEffect(() => () => doorRequest.current?.abort(), [token]);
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
  const [unclaim, setUnclaim] = useState<Device | null>(null);
  const [claim, setClaim] = useState<Candidate | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [maintenanceOpen, setMaintenanceOpen] = useState(false);
  const [notice, setNotice] = useState<Notice>("");
  // 操作成功提示在 3 秒后自动清除。
  useEffect(() => {
    if (!notice) return;

    const timer = window.setTimeout(() => {
      setNotice("");
    }, 3000);

    return () => window.clearTimeout(timer);
  }, [notice]);
  const [result, setResult] = useState<{
    // token?: string;
    tab: Tab;
    revision: number;
    page: number;
    pageSize: number;
    devices: Device[];
    candidates: Candidate[];
    total: number;
    subnet?: string;
    message: DeviceMessage;
  } | null>(null);
  // 只有已纳管设备使用 Go 分页；其余页签在本地分页。
  const requestPage = tab === "registered" ? page : 1;
  const requestSize = tab === "registered" ? pageSize : 10;
  const current =
    result &&
    // result.token === token &&
    result.tab === tab &&
    result.revision === revision &&
    result.page === requestPage &&
    result.pageSize === requestSize
      ? result
      : null;
  // const loading = canRead && !current;
  const loading = canReadTab && !current;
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
    if (!canReadTab || !token) return;
    const controller = new AbortController();
    let timer: number | undefined;
    const request = {
      // token,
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
          // const rows = await listDoors(token, controller.signal);
          const rows = await listDoors(token, controller.signal);
          if (controller.signal.aborted) return;
          if (!Array.isArray(rows))
            throw new LocalizedError("devices.error.invalidDoorList");
          setDoors(rows);
          return;
        }
        if (tab === "pending") {
          // const r = await listCandidates(token, controller.signal);
          const r = await listCandidates(token, controller.signal);
          if (controller.signal.aborted) return;
          if (!Array.isArray(r?.candidates))
            throw new LocalizedError("devices.error.invalidCandidates");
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
            throw new LocalizedError("devices.error.invalidDeviceList");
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
          setDoorMessage(e instanceof Error ? e : "devices.error.loadDoors");
        } else {
          setResult({
            ...request,
            devices: [],
            candidates: [],
            total: 0,
            message: e instanceof Error ? e : "devices.error.loadDevices",
          });
        }
        if (e instanceof ApiError && e.status === 401) {
          controller.abort();
          onUnauthorized?.();
        }
      } finally {
        if (tab === "doors" && !controller.signal.aborted)
          setDoorLoading(false);
        // 待认领设备每 5 秒自动刷新。
        if (tab === "pending" && !controller.signal.aborted)
          timer = window.setTimeout(load, 5000);
      }
    }
    void load();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [
    canReadTab,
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
    if (
      !canRead ||
      !token ||
      door.door_id == null ||
      (edit && !canOpenDoorForm)
    )
      return;
    doorRequest.current?.abort();
    const controller = new AbortController();
    doorRequest.current = controller;
    setDoorRequestState({ edit });
    try {
      // const latest = await getDoor(token, door.door_id, controller.signal);
      const latest = await getDoor(token, door.door_id, controller.signal);
      if (controller.signal.aborted) return;
      if (!latest) throw new LocalizedError("devices.error.emptyDoor");
      if (
        edit &&
        (!latest.door_code ||
          !latest.door_name ||
          !latest.exit_device_type ||
          !Number.isInteger(latest.version))
      )
        throw new LocalizedError("devices.error.invalidDoorDetail");
      setDoorRequestState(null);
      if (edit) setDoorForm(latest);
      else setDoorDetail(latest);
    } catch (e) {
      if (controller.signal.aborted) return;
      setDoorRequestState({
        edit,
        error: e instanceof Error ? e : "devices.error.loadDoorDetail",
      });
      if (e instanceof ApiError && e.status === 401) onUnauthorized?.();
    }
  }

  function switchTab(next: Tab) {
    if (next === tab || !canRead || (next !== "doors" && !writeToken)) return;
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
    <section aria-label={t("devices.pageLabel")} className="acs-panel acs-page">
      <div className="acs-panel-header acs-panel-header-tabs">
        {pageTabs
          .filter(([id]) => id === "doors" || Boolean(writeToken))
          .map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              className={`acs-tab ${tab === id ? "acs-tab-active" : ""}`}
              onClick={() => switchTab(id)}
            >
              {t(label)}
            </button>
          ))}

        {/* <button
          type="button"
          className="acs-refresh-btn ml-auto self-center"
          title={t("devices.refresh")}
          aria-label={t("devices.refresh")}
          aria-busy={tab === "doors" ? doorLoading : loading}
          // disabled={!canRead || (tab === "doors" ? doorLoading : loading)}
          disabled={!canReadTab || (tab === "doors" ? doorLoading : loading)}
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
        </button> */}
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
            aria-label={t("devices.searchDoor")}
            className="acs-control"
            placeholder={t("devices.searchDoorPlaceholder")}
            defaultValue={doorFilters.keyword}
          />
          <select
            name="status"
            aria-label={t("devices.doorStatus")}
            className="acs-control"
            defaultValue={doorFilters.status}
          >
            <option value="">{t("devices.allStatuses")}</option>
            {Object.entries(statuses).map(([k, v]) => (
              <option key={k} value={k}>
                {v.startsWith("devices.") ? t(v) : v}
              </option>
            ))}
          </select>
          <select
            name="exit"
            aria-label={t("devices.exitTypeLabel")}
            className="acs-control"
            defaultValue={doorFilters.exit}
          >
            <option value="">{t("devices.allExitTypes")}</option>
            {Object.entries(exitTypes).map(([k, v]) => (
              <option key={k} value={k}>
                {v.startsWith("devices.") ? t(v) : v}
              </option>
            ))}
          </select>
          <div className="acs-filter-actions xl:col-span-2">
            {/* <button className="acs-btn-primary" disabled={!canRead}> */}
            <button className="acs-btn-primary">{t("devices.query")}</button>
            <button type="reset" className="acs-btn-outline">
              {t("devices.reset")}
            </button>
            {/* {canOpenDoorForm && ( */}
            <button
              type="button"
              className="acs-btn-primary "
              disabled={!canOpenDoorForm}
              onClick={() => setDoorForm(null)}
            >
              {t("devices.addDoor")}
            </button>
            {/* )} */}
          </div>
        </form>
      ) : tab === "registered" ? (
        <form className="acs-filter-bar" onSubmit={query}>
          <input
            aria-label={t("devices.searchDevice")}
            className="acs-control"
            placeholder={t("devices.searchDevicePlaceholder")}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
          <select
            aria-label={t("devices.deviceType")}
            className="acs-control"
            value={role}
            onChange={(e) => setRole(e.target.value as typeof role)}
          >
            <option value="">{t("devices.allDeviceTypes")}</option>
            {Object.entries(roles).map(([k, v]) => (
              <option key={k} value={k}>
                {v.startsWith("devices.") ? t(v) : v}
              </option>
            ))}
          </select>
          <select
            aria-label={t("devices.deviceStatus")}
            className="acs-control"
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
          >
            <option value="">{t("devices.allStatuses")}</option>
            {Object.entries(statuses).map(([k, v]) => (
              <option key={k} value={k}>
                {v.startsWith("devices.") ? t(v) : v}
              </option>
            ))}
          </select>
          <input
            aria-label={t("devices.siteId")}
            className="acs-control"
            placeholder={t("devices.siteId")}
            value={site}
            onChange={(e) => setSite(e.target.value)}
          />
          <div className="acs-filter-actions">
            {/* <button className="acs-btn-primary" disabled={!canRead}> */}
            <button className="acs-btn-primary">{t("devices.query")}</button>
            <button type="button" className="acs-btn-outline" onClick={reset}>
              {t("devices.reset")}
            </button>
          </div>
        </form>
      ) : (
        <div className="acs-filter-bar">
          <input
            aria-label={t("devices.searchCandidate")}
            className="acs-control"
            placeholder="MAC / UID / IP"
            value={pendingKeyword}
            onChange={(e) => {
              setPendingKeyword(e.target.value);
              setPage(1);
            }}
          />
          <select
            aria-label={t("devices.reachStatus")}
            className="acs-control"
            value={reach}
            onChange={(e) => {
              setReach(e.target.value);
              setPage(1);
            }}
          >
            <option value="">{t("devices.allStatuses")}</option>
            <option value="yes">{t("devices.reach.reachable")}</option>
            <option value="no">{t("devices.reach.unreachable")}</option>
          </select>
          <div className="acs-filter-actions xl:col-span-3">
            <button
              type="button"
              className="acs-btn-primary"
              disabled={!writeToken}
              onClick={() => setQrOpen(true)}
            >
              {t("devices.batchQr")}
            </button>
          </div>
        </div>
      )}
      {notice && (
        <p role="status" className="py-2 text-sm text-success">
          {typeof notice === "string"
            ? t(notice)
            : t("devices.claimSuccess", {
                status: enumLabel(t, provisionStates, notice.provisionStatus),
              })}
        </p>
      )}
      {/* {!canRead ? (
        <p className="py-5 text-secondary">请登录后读取设备列表。</p>
      ) : tab === "doors" && doorLoading ? ( */}
      {!canReadTab ? (
        <p className="py-5 text-secondary">{t("api.forbidden")}</p>
      ) : tab === "doors" && doorLoading ? (
        <p role="status" className="py-5 text-secondary">
          {t("devices.loadingDoors")}
        </p>
      ) : tab === "doors" && doorMessage ? (
        <p role="alert" className="acs-alert-danger">
          {renderMessage(t, doorMessage)}
        </p>
      ) : tab !== "doors" && loading ? (
        <p role="status" className="py-5 text-secondary">
          {t("devices.loadingDevices")}
        </p>
      ) : tab !== "doors" && current?.message ? (
        <p role="alert" className="acs-alert-danger">
          {renderMessage(t, current.message)}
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
                      "devices.doorCode",
                      "devices.doorName",
                      "devices.entryMac",
                      "devices.exitTypeLabel",
                      "devices.commMode",
                      "devices.statusLabel",
                      "devices.lockModeLabel",
                      "devices.actions",
                    ].map((h) => (
                      <th key={h} scope="col">
                        {h.startsWith("devices.") ? t(h) : h}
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
                        {enumLabel(t, exitTypes, door.exit_device_type) ?? "—"}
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
                          ? enumLabel(t, doorModes, door.lock_mode)
                          : "—"}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="acs-btn-outline !bg-transparent"
                          onClick={() => void openDoorDetail(door)}
                        >
                          {t("devices.detail")}
                        </button>
                        {/* {canOpenDoorForm && ( */}
                        <button
                          type="button"
                          className="acs-btn-outline !bg-transparent ml-2"
                          disabled={!canOpenDoorForm}
                          onClick={() => void openDoorDetail(door, true)}
                        >
                          {t("devices.edit")}
                        </button>
                        {/* )} */}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredDoors.length === 0 && (
                <p className="py-5 text-center text-sm text-secondary">
                  {t("devices.noDoors")}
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
                          "devices.deviceName",
                          "devices.macAddress",
                          "devices.ipAddress",
                          "devices.deviceType",
                          "devices.commMode",
                          "devices.firmware",
                          "devices.statusLabel",
                          "devices.lastHeartbeatAt",
                          "devices.actions",
                        ]
                      : [
                          "devices.macAddress",
                          "UID",
                          "devices.ipAddress",
                          "devices.firmware",
                          "devices.reachStatus",
                          "devices.source",
                          "devices.lastSeen",
                          "devices.pinReportedAt",
                          "devices.actions",
                        ]
                    ).map((h) => (
                      <th key={h} scope="col">
                        {h.startsWith("devices.") ? t(h) : h}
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
                              ? enumLabel(t, roles, d.device_role)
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
                            {time(
                              d.last_heartbeat,
                              i18n.resolvedLanguage || i18n.language,
                            )}
                          </td>
                          <td className="whitespace-nowrap">
                            <button
                              className="acs-btn-outline !bg-transparent"
                              onClick={() => setDetail(d)}
                            >
                              {t("devices.detail")}
                            </button>
                            <button
                              type="button"
                              className="acs-btn-outline !bg-transparent ml-2"
                              disabled={!writeToken || !d.device_mac}
                              onClick={() => setUnclaim(d)}
                            >
                              {t("devices.unclaim")}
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
                                  ? "devices.reach.reachable"
                                  : d.is_reachable === false
                                    ? "devices.reach.unreachable"
                                    : "devices.reach.unknown"
                              }
                            />
                          </td>
                          <td>
                            {enumLabel(t, discoverySources, d.source) ?? "—"}
                          </td>
                          <td className="whitespace-nowrap">
                            {time(
                              d.last_seen_at,
                              i18n.resolvedLanguage || i18n.language,
                            )}
                          </td>
                          <td className="whitespace-nowrap">
                            {time(
                              d.pin_reported_at,
                              i18n.resolvedLanguage || i18n.language,
                            )}
                          </td>
                          <td>
                            <button
                              className="acs-btn-outline"
                              disabled={
                                !writeToken ||
                                !d.device_mac ||
                                d.is_reachable !== true
                              }
                              onClick={() => setClaim(d)}
                            >
                              {t("devices.claim")}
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
                {tab === "pending"
                  ? t("devices.noPending")
                  : t("devices.noRegistered")}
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
          title={
            doorRequestState.edit
              ? t("devices.editDoor")
              : t("devices.doorDetail")
          }
          close={closeDoorRequest}
        >
          {doorRequestState.error ? (
            <p role="alert" className="acs-alert-danger">
              {renderMessage(t, doorRequestState.error)}
            </p>
          ) : (
            <p role="status" className="text-secondary">
              {t("devices.loadingDoors")}
            </p>
          )}
        </Overlay>
      )}
      {/* {doorForm !== undefined && canOpenDoorForm && ( */}
      {doorForm !== undefined && canOpenDoorForm && (
        <DoorForm
          token={writeToken}
          door={doorForm}
          close={() => setDoorForm(undefined)}
          unauthorized={onUnauthorized}
          completed={() => {
            setDoorForm(undefined);
            setDoorDetail(null);
            setNotice(doorForm ? "devices.doorUpdated" : "devices.doorCreated");
            setRevision((v) => v + 1);
          }}
        />
      )}
      {doorDetail && canRead && (
        <Overlay
          title={t("devices.doorDetail")}
          close={() => setDoorDetail(null)}
        >
          <Detail
            fields={[
              ["devices.doorId", doorDetail.door_id],
              ["devices.doorCode", doorDetail.door_code],
              ["devices.doorName", doorDetail.door_name],
              ["devices.entryMac", doorDetail.device_mac],
              [
                "devices.exitTypeLabel",
                doorDetail.exit_device_type
                  ? enumLabel(t, exitTypes, doorDetail.exit_device_type)
                  : null,
              ],
              [
                "devices.doorStatus",
                doorDetail.status
                  ? enumLabel(t, statuses, doorDetail.status)
                  : null,
              ],
              [
                "devices.lockModeLabel",
                doorDetail.lock_mode
                  ? enumLabel(t, doorModes, doorDetail.lock_mode)
                  : null,
              ],
              [
                "devices.modeChangedAt",
                time(
                  doorDetail.lock_mode_changed_at,
                  i18n.resolvedLanguage || i18n.language,
                ),
              ],
              ["devices.modeChangedBy", doorDetail.lock_mode_changed_by],
              ["devices.exitMac", doorDetail.exit_device_mac],
              [
                "devices.relayOwnerLabel",
                enumLabel(
                  t,
                  configOptions.lock_relay_owner,
                  doorDetail.lock_relay_owner,
                ),
              ],
              [
                "devices.commMode",
                enumLabel(t, configOptions.comm_mode, doorDetail.comm_mode),
              ],
              [
                "devices.mfaMode",
                enumLabel(t, configOptions.mfa_mode, doorDetail.mfa_mode),
              ],
              [
                "devices.apbMode",
                enumLabel(t, configOptions.apb_mode, doorDetail.apb_mode),
              ],
              ["devices.cooldown", doorDetail.in_cooldown_sec],
              ["devices.exceeded", doorDetail.in_exceeded_sec],
              ["devices.relayDelay", doorDetail.relay_delay_ms],
              [
                "devices.inverted",
                doorDetail.is_direction_inverted == null
                  ? null
                  : doorDetail.is_direction_inverted
                    ? t("devices.yes")
                    : t("devices.no"),
              ],
              [
                "devices.occupancy",
                doorDetail.counts_occupancy == null
                  ? null
                  : doorDetail.counts_occupancy
                    ? t("devices.yes")
                    : t("devices.no"),
              ],
              ["devices.inZone", doorDetail.in_zone_id],
              ["devices.outZone", doorDetail.out_zone_id],
              ["devices.version", doorDetail.version],
            ]}
          />
        </Overlay>
      )}
      {/* {detail && (!maintenanceOpen || !writeToken) && ( */}
      {detail && writeToken && !maintenanceOpen && (
        <Overlay
          title={t("devices.deviceDetail")}
          close={() => {
            setMaintenanceOpen(false);
            setDetail(null);
          }}
        >
          <Detail
            fields={[
              ["devices.deviceName", detail.device_name],
              ["MAC", detail.device_mac],
              ["UID", detail.device_uid],
              ["IP", detail.ip_address],
              ["devices.deviceType", enumLabel(t, roles, detail.device_role)],
              ["devices.commMode", enumLabel(t, modes, detail.comm_mode)],
              ["devices.firmware", detail.firmware_ver],
              ["devices.statusLabel", enumLabel(t, statuses, detail.status)],
              [
                "devices.lastHeartbeat",
                time(
                  detail.last_heartbeat,
                  i18n.resolvedLanguage || i18n.language,
                ),
              ],
              ["devices.siteId", detail.site_id],
              ["devices.zoneId", detail.zone_id],
              ["devices.doorId", detail.door_id],
              ["devices.gatewayAddress", detail.gateway_endpoint],
              ["devices.gatewayMac", detail.gw_device_mac],
              ["devices.osdpAddress", detail.osdp_addr],
              [
                "devices.tamperAction",
                enumLabel(t, tamperActions, detail.tamper_action),
              ],
              [
                "devices.resetLocked",
                detail.reset_lock_enabled == null
                  ? null
                  : detail.reset_lock_enabled
                    ? t("devices.yes")
                    : t("devices.no"),
              ],
              [
                "devices.certRevoked",
                detail.cert_revoked == null
                  ? null
                  : detail.cert_revoked
                    ? t("devices.yes")
                    : t("devices.no"),
              ],
            ]}
          />
          {/* {writeToken && detail.device_mac && ( */}
          {writeToken && detail.device_mac && (
            <button
              type="button"
              className="acs-btn-outline mt-4 w-full"
              onClick={() => setMaintenanceOpen(true)}
            >
              {t("devices.maintenanceQr")}
            </button>
          )}
        </Overlay>
      )}
      {/* {detail && maintenanceOpen && writeToken && ( */}
      {detail && maintenanceOpen && writeToken && (
        <QRForm
          token={writeToken}
          device={detail}
          close={() => setMaintenanceOpen(false)}
          unauthorized={onUnauthorized}
        />
      )}
      {unclaim && writeToken && (
        <UnclaimForm
          token={writeToken}
          unauthorized={onUnauthorized}
          device={unclaim}
          close={() => setUnclaim(null)}
          completed={() => {
            setUnclaim(null);
            setNotice("devices.unclaimSuccess");
            setRevision((v) => v + 1);
          }}
        />
      )}
      {claim && writeToken && (
        <ClaimForm
          device={claim}
          token={writeToken}
          // previewWrite={previewWrite}
          close={() => setClaim(null)}
          unauthorized={onUnauthorized}
          completed={(message) => {
            setClaim(null);
            setNotice(message);
            setRevision((v) => v + 1);
          }}
        />
      )}
      {qrOpen && writeToken && (
        <QRForm
          token={writeToken}
          // previewWrite={previewWrite}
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
