import assert from "node:assert/strict";
import test from "node:test";
import {
  agentTaskNotificationKey,
  agentTaskOutcome,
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

test("a decision notification requires an authoritative pending interaction", () => {
  const interaction = {
    id: "interaction",
    turnId: "turn",
    messageId: "reply",
    conversationId: "conversation",
    kind: "decision" as const,
    question: "Which direction should I take?",
    options: [],
    allowFreeText: true,
    status: "pending" as const,
    createdAt: "2026-11-30T00:00:00Z",
  };
  assert.equal(
    agentTaskOutcome({
      role: "assistant",
      status: "awaiting_decision",
      text: "",
      interaction,
    }),
    "decision",
  );
  assert.equal(
    agentTaskOutcome({
      role: "assistant",
      status: "awaiting_decision",
      text: "",
      interaction: { ...interaction, status: "answered" },
    }),
    null,
  );
  assert.equal(
    agentTaskOutcome({
      role: "assistant",
      status: "awaiting_decision",
      text: "",
      interaction: null,
    }),
    null,
  );
  // A question mark alone is no longer authoritative.
  assert.equal(
    agentTaskOutcome({
      role: "assistant",
      status: "complete",
      text: "需要我继续吗？",
      interaction: null,
    }),
    "completed",
  );
  assert.equal(
    agentTaskOutcome({ role: "assistant", status: "complete", text: "已完成" }),
    "completed",
  );
  // Approval-like wording without a question mark is also not a decision.
  assert.equal(
    agentTaskOutcome({
      role: "assistant",
      status: "complete",
      text: "Please approve this plan.",
    }),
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
