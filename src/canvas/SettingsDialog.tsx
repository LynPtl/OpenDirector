import { useLayoutEffect, useRef, useState } from "react";
import { CanvasIcon } from "./CanvasIcon";
import { ModelSettings } from "./ModelSettings";
import { errorMessage } from "../backend/api";
import type { BackendModels } from "../backend/models";
import type { SettingsModelKind } from "./ModelServiceForm";
import type { Theme, ThemeControls } from "./theme";
import { useI18n, useT } from "../i18n/I18nProvider";
import type { Locale } from "../i18n/types";
import {
  setTaskNotificationPreference,
  useTaskNotificationPreferences,
} from "./taskNotificationPreferences";
import { ControlSlider } from "./ControlSlider";
import { playTaskSound } from "./taskSound";

const categories = [
  { id: "models", labelKey: "settings.models", icon: "model" },
  { id: "general", labelKey: "settings.general", icon: "settings" },
] as const;

function GeneralSettings({
  catalog,
  theme,
}: {
  catalog: BackendModels;
  theme: ThemeControls;
}) {
  const { locale, setLocale, t } = useI18n();
  const notifications = useTaskNotificationPreferences();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);
  const toggleWatermark = async () => {
    if (saving.current || !catalog.settings) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await catalog.updateSettings({
        removeWatermark: !catalog.settings.removeWatermark,
      });
    } catch (reason) {
      setError(
        t("settings.watermarkSaveFailed", {
          reason: errorMessage(reason),
        }),
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  return (
    <div className="cw-settings-fields">
      <div className="cw-settings-field">
        <div>
          <label htmlFor="settings-language">{t("common.language")}</label>
          <p>{t("common.languageHint")}</p>
        </div>
        <select
          id="settings-language"
          value={locale}
          onChange={(event) => setLocale(event.target.value as Locale)}
        >
          <option value="zh-CN">{t("common.chinese")}</option>
          <option value="en-US">{t("common.english")}</option>
        </select>
      </div>
      <div className="cw-settings-field">
        <div>
          <label htmlFor="settings-theme">{t("common.theme")}</label>
          <p>{t("common.themeHint")}</p>
        </div>
        <select
          id="settings-theme"
          value={theme.theme}
          onChange={(event) => theme.setTheme(event.target.value as Theme)}
        >
          <option value="light">{t("common.light")}</option>
          <option value="dark">{t("common.dark")}</option>
        </select>
      </div>
      <div className="cw-settings-field">
        <div>
          <label id="settings-task-sound-label" htmlFor="settings-task-sound">
            {t("settings.taskSound")}
          </label>
          <p id="settings-task-sound-hint">{t("settings.taskSoundHint")}</p>
        </div>
        <div className="cw-settings-switch-control">
          <button
            id="settings-task-sound"
            className="cw-settings-switch"
            role="switch"
            aria-checked={notifications.sound}
            aria-labelledby="settings-task-sound-label"
            aria-describedby="settings-task-sound-hint settings-task-sound-status"
            onClick={() =>
              setTaskNotificationPreference("sound", !notifications.sound)
            }
          >
            <span />
          </button>
          <p id="settings-task-sound-status" role="status">
            {notifications.sound ? t("common.enabled") : t("common.disabled")}
          </p>
        </div>
      </div>
      <div className="cw-settings-field">
        <div>
          <label id="settings-task-popup-label" htmlFor="settings-task-popup">
            {t("settings.taskPopup")}
          </label>
          <p id="settings-task-popup-hint">{t("settings.taskPopupHint")}</p>
        </div>
        <div className="cw-settings-switch-control">
          <button
            id="settings-task-popup"
            className="cw-settings-switch"
            role="switch"
            aria-checked={notifications.popup}
            aria-labelledby="settings-task-popup-label"
            aria-describedby="settings-task-popup-hint settings-task-popup-status"
            onClick={() =>
              setTaskNotificationPreference("popup", !notifications.popup)
            }
          >
            <span />
          </button>
          <p id="settings-task-popup-status" role="status">
            {notifications.popup ? t("common.enabled") : t("common.disabled")}
          </p>
        </div>
      </div>
      <div className="cw-settings-field cw-settings-volume">
        <div>
          <label id="settings-task-volume-label" htmlFor="settings-task-volume">
            {t("settings.taskVolume")}
          </label>
          <p id="settings-task-volume-hint">{t("settings.taskVolumeHint")}</p>
        </div>
        <div className="cw-settings-volume-control">
          <ControlSlider
            id="settings-task-volume"
            min={0}
            max={100}
            step={5}
            value={notifications.volume}
            aria-labelledby="settings-task-volume-label"
            aria-describedby="settings-task-volume-hint"
            onChange={(event) =>
              setTaskNotificationPreference("volume", Number(event.target.value))
            }
          />
          <output htmlFor="settings-task-volume">{notifications.volume}%</output>
          <button
            type="button"
            className="cw-settings-preview"
            disabled={notifications.volume === 0}
            onClick={() => playTaskSound("completed", notifications.volume)}
          >
            {t("settings.taskVolumePreview")}
          </button>
        </div>
      </div>
      <div className="cw-settings-field cw-settings-watermark">
        <div>
          <label id="settings-watermark-label" htmlFor="settings-watermark">
            {t("settings.watermark")}
          </label>
          <p id="settings-watermark-hint">{t("settings.watermarkHint")}</p>
        </div>
        <div className="cw-settings-switch-control">
          <button
            id="settings-watermark"
            className="cw-settings-switch"
            role="switch"
            aria-checked={catalog.settings?.removeWatermark ?? false}
            aria-labelledby="settings-watermark-label"
            aria-describedby="settings-watermark-hint settings-watermark-status"
            disabled={busy || catalog.settings === null}
            onClick={() => void toggleWatermark()}
          >
            <span />
          </button>
          <p id="settings-watermark-status" role="status">
            {busy
              ? t("settings.watermarkSaving")
              : catalog.settings === null
                ? t("settings.watermarkUnknown")
                : catalog.settings.removeWatermark
                  ? t("settings.watermarkOn")
                  : t("settings.watermarkOff")}
          </p>
        </div>
      </div>
      {(error || catalog.settings === null) && (
        <div className="cw-settings-notice" role="alert">
          <span>{error || catalog.error || t("settings.readFailed")}</span>
          <button
            disabled={busy}
            onClick={() => {
              setError("");
              void catalog.refresh();
            }}
          >
            {t("settings.reload")}
          </button>
        </div>
      )}
    </div>
  );
}

export function SettingsDialog({
  catalog,
  theme,
  initialCategory,
  initialModelKind = null,
  canvasEntry,
  onClose,
}: {
  catalog: BackendModels;
  theme: ThemeControls;
  initialCategory: "general" | "models";
  initialModelKind?: SettingsModelKind | null;
  canvasEntry?: { ready: boolean; onContinue: () => void };
  onClose: () => void;
}) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const backdropPressed = useRef(false);
  const [category, setCategory] = useState<"general" | "models">(
    initialCategory,
  );
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  const isBackdrop = (event: {
    target: EventTarget;
    currentTarget: HTMLDialogElement;
    clientX: number;
    clientY: number;
  }) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return (
      event.target === event.currentTarget &&
      (event.clientX < bounds.left ||
        event.clientX > bounds.right ||
        event.clientY < bounds.top ||
        event.clientY > bounds.bottom)
    );
  };
  return (
    <dialog
      id="settings-dialog"
      ref={dialog}
      className="cw-settings-dialog"
      aria-labelledby="settings-title"
      aria-modal="true"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => {
        backdropPressed.current = isBackdrop(event);
      }}
      onPointerCancel={() => {
        backdropPressed.current = false;
      }}
      onClick={(event) => {
        if (backdropPressed.current && isBackdrop(event)) onClose();
        backdropPressed.current = false;
      }}
    >
      <div className="cw-settings-layout">
        <aside className="cw-settings-sidebar">
          <h1 id="settings-title">{t("settings.title")}</h1>
          <nav
            className="cw-settings-navigation"
            aria-label={t("settings.categories")}
          >
            {categories.map((item) => (
              <button
                key={item.id}
                type="button"
                autoFocus={item.id === initialCategory}
                aria-current={category === item.id ? "page" : undefined}
                aria-controls="settings-content"
                onClick={() => setCategory(item.id)}
              >
                <CanvasIcon name={item.icon} size={16} />
                <span>{t(item.labelKey)}</span>
              </button>
            ))}
          </nav>
        </aside>
        <section
          className="cw-settings-main"
          id="settings-content"
          aria-labelledby="settings-section-title"
        >
          <header className="cw-settings-header">
            <h2 id="settings-section-title">
              {category === "general"
                ? t("settings.general")
                : t("settings.models")}
            </h2>
          </header>
          <div className="cw-settings-body">
            {canvasEntry && (
              <div className="cw-settings-notice">
                <span role="status">{t(canvasEntry.ready ? "firstRun.canvasModelReady" : "firstRun.canvasModelRequired")}</span>
                <button type="button" disabled={!canvasEntry.ready} onClick={canvasEntry.onContinue}>{t("firstRun.enterCanvas")}</button>
              </div>
            )}
            {theme.error && (
              <div className="cw-settings-notice" role="alert">
                <span>{theme.error}</span>
                <button
                  aria-label={t("settings.closeThemeError")}
                  onClick={theme.clearError}
                >
                  <CanvasIcon name="close" />
                </button>
              </div>
            )}
            {category === "general" ? (
              <GeneralSettings catalog={catalog} theme={theme} />
            ) : (
              <ModelSettings
                catalog={catalog}
                initialKind={initialModelKind}
                onClose={onClose}
              />
            )}
          </div>
        </section>
        <button
          className="cw-settings-close"
          aria-label={t("settings.close")}
          onClick={onClose}
        >
          <CanvasIcon name="close" size={20} />
        </button>
      </div>
    </dialog>
  );
}
