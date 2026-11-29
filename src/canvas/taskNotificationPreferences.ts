import { useSyncExternalStore } from "react";

export interface TaskNotificationPreferences {
  sound: boolean;
  popup: boolean;
  /** Percent of the chime's safe maximum gain. */
  volume: number;
}

const STORAGE_KEY = "opendirector.taskNotificationPreferences.v1";
/** 30% reproduces the original 0.12 peak gain at a 0.4 maximum. */
const defaults: TaskNotificationPreferences = {
  sound: true,
  popup: true,
  volume: 30,
};

function parseVolume(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return defaults.volume;
  return Math.max(0, Math.min(100, Math.round(value)));
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function browserStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** Invalid or partial saved values keep the remaining default. */
export function parseTaskNotificationPreferences(
  raw: string | null,
): TaskNotificationPreferences {
  if (!raw) return { ...defaults };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      return { ...defaults };
    const value = parsed as Partial<
      Record<keyof TaskNotificationPreferences, unknown>
    >;
    return {
      sound: typeof value.sound === "boolean" ? value.sound : defaults.sound,
      popup: typeof value.popup === "boolean" ? value.popup : defaults.popup,
      volume: parseVolume(value.volume),
    };
  } catch {
    return { ...defaults };
  }
}

const listeners = new Set<() => void>();
let snapshot = parseTaskNotificationPreferences(
  browserStorage()?.getItem(STORAGE_KEY) ?? null,
);

export function taskNotificationPreferences(): TaskNotificationPreferences {
  return snapshot;
}

export function setTaskNotificationPreference(
  key: keyof TaskNotificationPreferences,
  value: boolean | number,
) {
  if (snapshot[key] === value) return;
  snapshot = { ...snapshot, [key]: value } as TaskNotificationPreferences;
  try {
    browserStorage()?.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // The switch still applies to this view when storage is unavailable.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTaskNotificationPreferences() {
  return useSyncExternalStore(
    subscribe,
    taskNotificationPreferences,
    taskNotificationPreferences,
  );
}
