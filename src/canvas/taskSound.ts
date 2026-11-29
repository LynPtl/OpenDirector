import type { TaskOutcome } from "./taskNotifications.ts";

let context: AudioContext | null = null;

function audioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    return (context ??= new AudioContext());
  } catch {
    return null;
  }
}

function resume(context: AudioContext) {
  if (context.state === "suspended") void context.resume().catch(() => {});
}

/** Browsers only start audio after a user gesture; arm it on the first one. */
export function installTaskSoundUnlock() {
  if (typeof window === "undefined") return () => {};
  const unlock = () => {
    const current = audioContext();
    if (current) resume(current);
  };
  window.addEventListener("pointerdown", unlock, { capture: true });
  window.addEventListener("keydown", unlock, { capture: true });
  return () => {
    window.removeEventListener("pointerdown", unlock, { capture: true });
    window.removeEventListener("keydown", unlock, { capture: true });
  };
}

const TONES: Record<TaskOutcome, readonly [number, number, number][]> = {
  // Two short notes stay recognisable without competing with media playback.
  completed: [
    [660, 0, 0.12],
    [880, 0.14, 0.18],
  ],
  failed: [
    [523.25, 0, 0.16],
    [392, 0.18, 0.24],
  ],
  decision: [
    [784, 0, 0.1],
    [784, 0.13, 0.1],
    [1046.5, 0.26, 0.16],
  ],
};

const MAX_GAIN = 0.4;

/** Play one task chime at a 0–100 volume. Silent until audio is unlocked. */
export function playTaskSound(outcome: TaskOutcome, volume = 30) {
  const current = audioContext();
  if (!current) return;
  resume(current);
  if (current.state !== "running") return;
  const peak = MAX_GAIN * (Math.max(0, Math.min(100, volume)) / 100);
  if (peak <= 0) return;
  const start = current.currentTime + 0.01;
  for (const [frequency, offset, duration] of TONES[outcome]) {
    const oscillator = current.createOscillator();
    const gain = current.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency, start + offset);
    gain.gain.setValueAtTime(0.0001, start + offset);
    gain.gain.exponentialRampToValueAtTime(peak, start + offset + 0.02);
    gain.gain.exponentialRampToValueAtTime(
      0.0001,
      start + offset + duration,
    );
    oscillator.connect(gain).connect(current.destination);
    oscillator.start(start + offset);
    oscillator.stop(start + offset + duration + 0.02);
  }
}
