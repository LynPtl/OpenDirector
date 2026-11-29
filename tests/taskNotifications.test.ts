import assert from "node:assert/strict";
import test from "node:test";
import {
  agentTaskNotificationKey,
  agentTaskOutcome,
  asksForDecision,
  canvasTaskNotificationKey,
  canvasTaskOutcome,
  isUserCanvasTask,
  TaskNotificationLedger,
} from "../src/canvas/taskNotifications.ts";

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

test("one task change is announced once even through a reload", () => {
  const shared = storage();
  const first = new TaskNotificationLedger(shared);
  assert.equal(first.claim("canvas:one:succeeded"), true);
  assert.equal(first.claim("canvas:one:succeeded"), false);
  const reloaded = new TaskNotificationLedger(shared);
  assert.equal(reloaded.claim("canvas:one:succeeded"), false);
  assert.equal(reloaded.claim("canvas:one:failed"), true);
});

test("a new execution revision is a new change", () => {
  const ledger = new TaskNotificationLedger(storage());
  const job = { id: "job", status: "failed" as const, revision: 4 };
  assert.equal(
    ledger.claim(canvasTaskNotificationKey("project", job)),
    true,
  );
  assert.equal(
    ledger.claim(canvasTaskNotificationKey("project", job)),
    false,
  );
  assert.equal(
    ledger.claim(canvasTaskNotificationKey("project", { ...job, revision: 6 })),
    true,
  );
});

test("a completed reply asks for a decision only when its final paragraph is a question", () => {
  assert.equal(asksForDecision("完成了。\n\n要保留这个版本吗？"), true);
  assert.equal(asksForDecision("Done.\n\nWhich style should I use?  "), true);
  assert.equal(asksForDecision("完成了。"), false);
  assert.equal(asksForDecision("```ts\nconst value = 1;\n```"), false);
  assert.equal(
    agentTaskOutcome({
      role: "assistant",
      status: "complete",
      text: "需要我继续吗？",
    }),
    "decision",
  );
  assert.equal(
    agentTaskOutcome({ role: "assistant", status: "complete", text: "已完成" }),
    "completed",
  );
  assert.equal(
    agentTaskOutcome({ role: "assistant", status: "interrupted", text: "" }),
    "failed",
  );
  assert.equal(
    agentTaskOutcome({ role: "assistant", status: "stopped", text: "" }),
    null,
  );
  assert.equal(
    agentTaskOutcome({ role: "user", status: "complete", text: "完成了吗？" }),
    null,
  );
});

test("agent-owned and tool jobs never notify on their own", () => {
  assert.equal(isUserCanvasTask({ tool: undefined, agentRunId: undefined }), true);
  assert.equal(isUserCanvasTask({ tool: undefined, agentRunId: "turn" }), false);
  assert.equal(
    isUserCanvasTask({ tool: { sourceNodeIds: [] } as never, agentRunId: undefined }),
    false,
  );
  assert.equal(canvasTaskOutcome("succeeded"), "completed");
  assert.equal(canvasTaskOutcome("failed"), "failed");
  assert.equal(canvasTaskOutcome("interrupted"), "failed");
  assert.equal(canvasTaskOutcome("cancelled"), null);
  assert.equal(canvasTaskOutcome("running"), null);
});

test("agent notification identity is stable across repeated projections", () => {
  const key = agentTaskNotificationKey(
    "project",
    "conversation",
    "message",
    "decision",
  );
  assert.equal(
    key,
    agentTaskNotificationKey("project", "conversation", "message", "decision"),
  );
  assert.notEqual(
    key,
    agentTaskNotificationKey("project", "conversation", "message", "completed"),
  );
});
