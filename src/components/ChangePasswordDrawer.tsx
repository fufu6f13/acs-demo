import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";

import {
  changeAdminPassword,
  getSecurityPolicy,
  type SecurityPolicy,
} from "../api/authApi";
import { getErrorText, LocalizedError } from "../api/client";

type Props = {
  token: string;
  username: string;
  close: () => void;
  onSuccess: () => void;
};

export default function ChangePasswordDrawer({
  token,
  username,
  close,
  onSuccess,
}: Props) {
  const { t } = useTranslation();

  const ref = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);

  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [policy, setPolicy] = useState<SecurityPolicy | null>(null);
  const [showOldPassword, setShowOldPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    const el = ref.current;
    el?.showModal();

    return () => el?.close();
  }, []);
  useEffect(() => {
    if (!token) return;

    let active = true;

    getSecurityPolicy(token)
      .then((data) => {
        if (active) setPolicy(data ?? null);
      })
      .catch(() => {
        if (active) setPolicy(null);
      });

    return () => {
      active = false;
    };
  }, [token]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (lock.current || !token) return;

    setError(null);

    if (!oldPassword || !newPassword || !confirmPassword) {
      setError(new LocalizedError("changePassword.error.required"));
      return;
    }

    if (
      policy?.password_min_length != null &&
      newPassword.length < policy.password_min_length
    ) {
      setError(new LocalizedError("changePassword.error.policy"));
      return;
    }

    if (
      (policy?.require_uppercase && !/[A-Z]/.test(newPassword)) ||
      (policy?.require_lowercase && !/[a-z]/.test(newPassword)) ||
      (policy?.require_digit && !/[0-9]/.test(newPassword))
    ) {
      setError(new LocalizedError("changePassword.error.policy"));
      return;
    }

    if (newPassword !== confirmPassword) {
      setError(new LocalizedError("changePassword.error.mismatch"));
      return;
    }

    if (oldPassword === newPassword) {
      setError(new LocalizedError("changePassword.error.samePassword"));
      return;
    }

    lock.current = true;
    setBusy(true);

    try {
      await changeAdminPassword(token, {
        old_password: oldPassword,
        new_password: newPassword,
      });
    } catch (e) {
      setError(
        e instanceof Error
          ? e
          : new LocalizedError("changePassword.error.failed"),
      );
      return;
    } finally {
      lock.current = false;
      setBusy(false);
    }

    onSuccess();
  }
//   const passwordRules = [
//     policy?.password_min_length != null
//       ? t("changePassword.passwordMinLength", {
//           count: policy.password_min_length,
//         })
//       : "",

//     policy?.require_uppercase
//       ? t("changePassword.passwordRequireUppercase")
//       : "",

//     policy?.require_lowercase
//       ? t("changePassword.passwordRequireLowercase")
//       : "",

//     policy?.require_digit ? t("changePassword.passwordRequireDigit") : "",

//     policy?.require_special_char
//       ? t("changePassword.passwordRequireSpecial")
//       : "",

//     policy?.history_check_count != null && policy.history_check_count > 0
//       ? t("changePassword.passwordHistory", {
//           count: policy.history_check_count,
//         })
//       : "",
//   ].filter(Boolean);
  return (
    <dialog
      ref={ref}
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none bg-transparent p-0 text-primary backdrop:bg-overlay"
      aria-label={t("changePassword.title")}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="flex h-full justify-end">
        <section className="acs-drawer">
          <header className="acs-drawer-header">
            <h2 className="acs-title">{t("changePassword.title")}</h2>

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

          <form className="acs-form" onSubmit={submit}>
            <fieldset disabled={busy} className="space-y-4">
              <div className="flex items-center justify-between text-sm">
                <span>{t("changePassword.username")}</span>
                <span>{username}</span>
              </div>

              <label className="acs-label">
                {t("changePassword.oldPassword")}{" "}
                <span className="text-danger">*</span>
                <div className="acs-password-field">
                  <input
                    type={showOldPassword ? "text" : "password"}
                    className="acs-control"
                    required
                    autoComplete="current-password"
                    placeholder={t("changePassword.oldPasswordPlaceholder")}
                    value={oldPassword}
                    onChange={(e) => setOldPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    aria-label={
                      showOldPassword
                        ? t("login.hidePassword")
                        : t("login.showPassword")
                    }
                    aria-pressed={showOldPassword}
                    className="acs-password-toggle"
                    disabled={busy}
                    onClick={() => setShowOldPassword(!showOldPassword)}
                  >
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      width="20"
                      height="20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
                      <circle cx="12" cy="12" r="3" />
                      {showOldPassword && <path d="m3 3 18 18" />}
                    </svg>
                  </button>
                </div>
              </label>

              <label className="acs-label">
                {t("changePassword.newPassword")}{" "}
                <span className="text-danger">*</span>
                <div className="acs-password-field">
                  <input
                    type={showNewPassword ? "text" : "password"}
                    className="acs-control"
                    required
                    autoComplete="new-password"
                    placeholder={t("changePassword.newPasswordPlaceholder")}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    aria-label={
                      showNewPassword
                        ? t("login.hidePassword")
                        : t("login.showPassword")
                    }
                    aria-pressed={showNewPassword}
                    className="acs-password-toggle"
                    disabled={busy}
                    onClick={() => setShowNewPassword(!showNewPassword)}
                  >
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      width="20"
                      height="20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
                      <circle cx="12" cy="12" r="3" />
                      {showNewPassword && <path d="m3 3 18 18" />}
                    </svg>
                  </button>
                </div>
                {/* <span className="text-xs text-secondary">
                  {passwordRules.length > 0
                    ? passwordRules.join(t("changePassword.ruleSeparator"))
                    : t("changePassword.passwordPolicyUnavailable")}
                </span> */}
              </label>

              <label className="acs-label">
                {t("changePassword.confirmPassword")}{" "}
                <span className="text-danger">*</span>
                <div className="acs-password-field">
                  <input
                    type={showConfirmPassword ? "text" : "password"}
                    className="acs-control"
                    required
                    autoComplete="new-password"
                    placeholder={t("changePassword.confirmPasswordPlaceholder")}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    aria-label={
                      showConfirmPassword
                        ? t("login.hidePassword")
                        : t("login.showPassword")
                    }
                    aria-pressed={showConfirmPassword}
                    className="acs-password-toggle"
                    disabled={busy}
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  >
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      width="20"
                      height="20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
                      <circle cx="12" cy="12" r="3" />
                      {showConfirmPassword && <path d="m3 3 18 18" />}
                    </svg>
                  </button>
                </div>
              </label>
            </fieldset>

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
                {t("devices.cancel")}
              </button>

              <button
                type="submit"
                className="acs-btn-primary"
                disabled={!token || busy}
              >
                {busy ? t("devices.saving") : t("changePassword.save")}
              </button>
            </div>
          </form>
        </section>
      </div>
    </dialog>
  );
}
