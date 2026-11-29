import type { ChatMessage } from "../backend/chat.ts";
import type { GenerationJob } from "./generationHistory.ts";

export type TaskOutcome = "completed" | "failed" | "decision";

export interface AgentTaskNotice {
  key: string;
  outcome: TaskOutcome;
  project: string;
  task: string;
  /** Opens the conversation that produced this turn. */
  run: () => void;
}

const STORAGE_KEY = "opendirector.taskNotifications.v1";
const LIMIT = 500;

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function browserStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Process-local and persisted record of announced task changes.
 *
 * A reload receives the same job or reply again, so the status alone cannot
 * decide whether the user has already heard about it. The ledger keeps the
 * announced identity across views without making it business state.
 */
export class TaskNotificationLedger {
  private seen = new Set<string>();
  private storage: StorageLike | null;
  private now: () => number;

  constructor(
    storage: StorageLike | null = browserStorage(),
    now: () => number = Date.now,
  ) {
    this.storage = storage;
    this.now = now;
  }

  claim(key: string): boolean {
    if (!key || this.seen.has(key)) return false;
    const entries = this.read();
    if (entries[key] !== undefined) {
      this.seen.add(key);
      return false;
    }
    this.seen.add(key);
    entries[key] = this.now();
    this.write(entries);
    return true;
  }

  private read(): Record<string, number> {
    try {
      const parsed: unknown = JSON.parse(
        this.storage?.getItem(STORAGE_KEY) ?? "{}",
      );
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, number>)
        : {};
    } catch {
      return {};
    }
  }

  private write(entries: Record<string, number>) {
    try {
      const keys = Object.keys(entries);
      if (keys.length > LIMIT) {
        const expired = keys
          .sort((left, right) => entries[left]! - entries[right]!)
          .slice(0, keys.length - LIMIT);
        for (const key of expired) delete entries[key];
      }
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch {
      // A private or full storage session still announces within this view.
    }
  }
}

/** A final reply that ends with a question is the visible waiting decision. */
export function asksForDecision(text: string): boolean {
  const paragraph = text.trim().split(/\n\s*\n/).at(-1) ?? "";
  const tail = paragraph.replace(/[\s*_`~#>|)\\]+$/g, "");
  return /[?？]$/.test(tail);
}

export function agentTaskOutcome(
  message: Pick<ChatMessage, "role" | "status" | "text">,
): TaskOutcome | null {
  if (message.role !== "assistant") return null;
  if (message.status === "complete")
    return asksForDecision(message.text) ? "decision" : "completed";
  if (message.status === "interrupted") return "failed";
  return null;
}

export function canvasTaskOutcome(
  status: GenerationJob["status"],
): TaskOutcome | null {
  if (status === "succeeded") return "completed";
  if (status === "failed" || status === "interrupted") return "failed";
  return null;
}

/**
 * Agent-submitted jobs report through the turn that owns them. Only work the
 * user started directly from the canvas notifies on its own.
 */
export function isUserCanvasTask(
  job: Pick<GenerationJob, "tool" | "agentRunId">,
): boolean {
  return !job.tool && !job.agentRunId;
}

export function canvasTaskNotificationKey(
  projectId: string,
  job: Pick<GenerationJob, "id" | "status" | "revision">,
): string {
  return `canvas:${projectId}:${job.id}:${job.status}:${job.revision ?? 0}`;
}

export function agentTaskNotificationKey(
  projectId: string,
  conversationId: string | undefined,
  messageId: string,
  outcome: TaskOutcome,
): string {
  return `agent:${projectId}:${conversationId ?? ""}:${messageId}:${outcome}`;
}
