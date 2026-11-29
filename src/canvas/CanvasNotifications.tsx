import { useCallback, useEffect, useRef, useState } from "react";
import { CanvasIcon } from "./CanvasIcon";
import { useT } from "../i18n/I18nProvider";
import { installTaskSoundUnlock, playTaskSound } from "./taskSound.ts";
import type { TaskOutcome } from "./taskNotifications.ts";
import { taskNotificationPreferences } from "./taskNotificationPreferences.ts";

export interface CanvasNotificationAction {
  label: string;
  run: () => void;
}

export interface CanvasNotifyOptions {
  /** A failure, drawn in the danger colour and announced as an alert. */
  error?: boolean;
  /** Project or task name shown above the message. */
  title?: string;
  /** A task outcome that also plays its short chime. */
  sound?: TaskOutcome;
  action?: CanvasNotificationAction;
}

interface CanvasNotification {
  id: number;
  message: string;
  error?: boolean;
  title?: string;
  action?: CanvasNotificationAction;
}

export function useCanvasNotifications() {
  const [notifications, setNotifications] = useState<CanvasNotification[]>([]);
  const sequence = useRef(0);
  useEffect(() => installTaskSoundUnlock(), []);
  const notify = useCallback(
    (message: string, options?: CanvasNotifyOptions) => {
      if (!message) return;
      const preferences = taskNotificationPreferences();
      const task = options?.sound !== undefined;
      if (task && options.sound && preferences.sound) playTaskSound(options.sound, preferences.volume);
      // A task can keep its chime while its popup is switched off.
      if (task && !preferences.popup) return;
      const notification = {
        id: ++sequence.current,
        message,
        ...(options?.error ? { error: true } : {}),
        ...(options?.title ? { title: options.title } : {}),
        ...(options?.action ? { action: options.action } : {}),
      };
      setNotifications((current) => [...current, notification]);
    },
    [],
  );
  const dismiss = useCallback((id: number) => {
    setNotifications((current) => current.filter((item) => item.id !== id));
  }, []);
  return { notifications, notify, dismiss };
}

function Notification({
  notification,
  onDismiss,
}: {
  notification: CanvasNotification;
  onDismiss: (id: number) => void;
}) {
  const t = useT();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [exiting, setExiting] = useState(false);
  const paused = hovered || focused;
  const remaining = useRef(
    Math.max(
      3800,
      Math.min(
        notification.action ? 12000 : 8000,
        (notification.title?.length ?? 0) +
          notification.message.length * 100,
      ),
    ),
  );

  useEffect(() => {
    if (paused || exiting) return;
    const started = Date.now();
    const timer = setTimeout(() => setExiting(true), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(
        0,
        remaining.current - (Date.now() - started),
      );
    };
  }, [paused, exiting]);

  useEffect(() => {
    if (!exiting) return;
    // Keep the item mounted until its 240 ms layout collapse has finished.
    const timer = setTimeout(() => onDismiss(notification.id), 260);
    return () => clearTimeout(timer);
  }, [exiting, notification.id, onDismiss]);

  return (
    <div className={`cw-toast-slot${exiting ? " cw-toast-slot-exiting" : ""}`}>
      <div className="cw-toast-clip">
        <div
          className={`cw-toast${notification.error ? " is-error" : ""}${exiting ? " cw-toast-exiting" : ""}`}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onFocus={() => setFocused(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget))
              setFocused(false);
          }}
        >
          <div className="cw-toast-content">
            {notification.title && (
              <strong className="cw-toast-title">{notification.title}</strong>
            )}
            <span
              role={notification.error ? "alert" : "status"}
              aria-atomic="true"
            >
              {notification.message}
            </span>
            {notification.action && (
              <button
                type="button"
                className="cw-toast-action"
                onClick={() => {
                  try {
                    notification.action?.run();
                  } finally {
                    setExiting(true);
                  }
                }}
              >
                {notification.action.label}
              </button>
            )}
          </div>
          <button
            type="button"
            className="cw-toast-close"
            aria-label={t("canvas.notify.dismiss")}
            onClick={() => setExiting(true)}
          >
            <CanvasIcon name="close" size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}

export function CanvasNotifications({
  notifications,
  onDismiss,
}: {
  notifications: CanvasNotification[];
  onDismiss: (id: number) => void;
}) {
  const t = useT();
  return (
    <div className="cw-toast-stack" aria-label={t("canvas.notify.stack")}>
      {notifications.map((notification) => (
        <Notification
          key={notification.id}
          notification={notification}
          onDismiss={onDismiss}
        />
      ))}
    </div>
  );
}
