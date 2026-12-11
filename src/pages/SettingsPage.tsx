import { useLayoutEffect } from "react";
import { useTranslation } from "react-i18next";
import type { SystemStatus } from "../api/shellApi";

type Props = {
  onBreadcrumbChange?: (label: string) => void;
  systemStatus?: SystemStatus | null;
  connected?: boolean | null;
};

const serviceStates = {
  RUNNING: "settings.serviceState.RUNNING",
  STOPPED: "settings.serviceState.STOPPED",
  RESTARTING: "settings.serviceState.RESTARTING",
} as const;

const integrityStates = {
  OK: "settings.integrityState.OK",
  FAILED: "settings.integrityState.FAILED",
  NOT_RUN: "settings.integrityState.NOT_RUN",
} as const;

const show = (value: unknown) =>
  value == null || value === "" ? "—" : String(value);

const size = (bytes?: number) =>
  bytes == null || !Number.isFinite(bytes)
    ? "—"
    : `${(bytes / 1024 / 1024).toFixed(2)} MiB`;

const memory = (value?: number) =>
  value == null || !Number.isFinite(value) ? "—" : `${value} MB`;

const ratio = (value?: number) =>
  value == null || !Number.isFinite(value)
    ? "—"
    : `${(value * 100).toFixed(2)}%`;

export default function SettingsPage({
  onBreadcrumbChange,
  systemStatus = null,
  connected = null,
}: Props = {}) {
  const { t } = useTranslation();

  // 同步公共面包屑。
  useLayoutEffect(() => {
    onBreadcrumbChange?.(t("settings.systemStatus"));
  }, [t, onBreadcrumbChange]);

  function uptime(value?: number) {
    if (value == null || !Number.isFinite(value) || value < 0) return "—";

    const seconds = Math.floor(value);
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remaining = seconds % 60;

    return [
      days ? t("settings.days", { count: days }) : "",
      hours ? t("settings.hours", { count: hours }) : "",
      minutes ? t("settings.minutes", { count: minutes }) : "",
      t("settings.seconds", { count: remaining }),
    ]
      .filter(Boolean)
      .join(" ");
  }

  const serviceState = systemStatus?.service_state;
  const integrity = systemStatus?.integrity_check;

  return (
    <section
      aria-label={t("navigation.settings")}
      className="acs-panel acs-page"
    >
      <div className="acs-panel-header acs-panel-header-tabs">
        <button
          type="button"
          aria-pressed={true}
          className="acs-tab acs-tab-active"
        >
          {t("settings.systemStatus")}
        </button>
      </div>

      {!systemStatus ? (
        connected === null ? (
          <p role="status" className="py-5 text-secondary">
            {t("settings.loading")}
          </p>
        ) : (
          <p role="alert" className="acs-alert-danger mt-3">
            {t("settings.loadFailed")}
          </p>
        )
      ) : (
        <div className="space-y-4 py-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* 服务运行状态 */}
            <div className="flex min-w-0 flex-col gap-4 border border-border p-4">
              <h2 className="flex items-center gap-2 text-sm font-medium">
                <svg
                  viewBox="0 0 24 24"
                  className="h-5 w-5 shrink-0 text-secondary"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3" y="3" width="18" height="7" rx="1" />
                  <rect x="3" y="14" width="18" height="7" rx="1" />
                  <path d="M7 6.5h.01M7 17.5h.01" />
                </svg>

                {t("settings.serviceStatus")}
              </h2>

              <div className="space-y-2 py-2">
                <div
                  className={`flex items-center gap-2 text-2xl font-medium ${
                    serviceState === "RUNNING"
                      ? "text-success"
                      : serviceState === "STOPPED"
                        ? "text-danger"
                        : "text-secondary"
                  }`}
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full bg-current"
                    aria-hidden="true"
                  />

                  {serviceState && serviceStates[serviceState]
                    ? t(serviceStates[serviceState])
                    : "—"}
                </div>

                <p className="break-all text-sm text-secondary">
                  {show(systemStatus.service_name)}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4 border-y border-border py-4">
                {[
                  ["settings.uptime", uptime(systemStatus.uptime_sec)],
                  ["settings.memory", memory(systemStatus.resident_memory_mb)],
                ].map(([label, value]) => (
                  <div key={label} className="min-w-0 space-y-2">
                    <p className="text-sm text-secondary">{t(label)}</p>

                    <p className="break-words text-xl font-medium tabular-nums">
                      {value}
                    </p>
                  </div>
                ))}
              </div>

              <dl className="mt-auto space-y-3 text-sm">
                {[
                  ["settings.httpPort", show(systemStatus.listen_http_port)],
                  ["settings.mqttPort", show(systemStatus.listen_mqtt_port)],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="flex items-center justify-between gap-3"
                  >
                    <dt className="text-secondary">{t(label)}</dt>
                    <dd className="tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* SQLite 数据库状态 */}
            <div className="flex min-w-0 flex-col gap-4 border border-border p-4">
              <h2 className="flex items-center gap-2 text-sm font-medium">
                <svg
                  viewBox="0 0 24 24"
                  className="h-5 w-5 shrink-0 text-secondary"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <ellipse cx="12" cy="5" rx="9" ry="3" />
                  <path d="M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5" />
                  <path d="M3 12c0 1.7 4 3 9 3s9-1.3 9-3" />
                </svg>

                {t("settings.databaseStatus")}
              </h2>

              <div className="space-y-2 py-2">
                <div
                  className={`flex items-center gap-2 text-2xl font-medium ${
                    integrity === "OK"
                      ? "text-success"
                      : integrity === "FAILED"
                        ? "text-danger"
                        : "text-secondary"
                  }`}
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="h-6 w-6 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="9" />

                    {integrity === "OK" ? (
                      <path d="m8 12 3 3 5-6" />
                    ) : integrity === "FAILED" ? (
                      <path d="m9 9 6 6m0-6-6 6" />
                    ) : (
                      <path d="M12 8v4m0 4h.01" />
                    )}
                  </svg>

                  {integrity && integrityStates[integrity]
                    ? t(integrityStates[integrity])
                    : "—"}
                </div>

                <p className="text-sm text-secondary">
                  {t("settings.integrityCheck")}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4 border-y border-border py-4">
                {[
                  ["settings.databaseSize", size(systemStatus.db_size_bytes)],
                  ["settings.walSize", size(systemStatus.wal_size_bytes)],
                ].map(([label, value]) => (
                  <div key={label} className="min-w-0 space-y-2">
                    <p className="text-sm text-secondary">{t(label)}</p>

                    <p className="break-words text-xl font-medium tabular-nums">
                      {value}
                    </p>
                  </div>
                ))}
              </div>

              <dl className="mt-auto space-y-3 text-sm">
                {[
                  ["settings.cacheSize", memory(systemStatus.cache_size_mb)],
                  [
                    "settings.cacheHitRatio",
                    ratio(systemStatus.cache_hit_ratio),
                  ],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="flex items-center justify-between gap-3"
                  >
                    <dt className="text-secondary">{t(label)}</dt>
                    <dd className="tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>

          {/* 数据库路径 */}
          <dl className="space-y-1 px-1 text-sm">
            <dt className="text-secondary">{t("settings.databasePath")}</dt>
            <dd className="break-all">{show(systemStatus.db_path)}</dd>
          </dl>
        </div>
      )}
    </section>
  );
}
