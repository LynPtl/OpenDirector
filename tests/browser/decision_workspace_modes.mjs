/** Pending authoritative decisions survive Agent/Canvas mode changes (#535/#380).
 * Requires creation_server.py --assistant-fixture; no real models are used.
 */
import assert from "node:assert/strict";
import { launchBrowser } from "./engine.mjs";

const base = process.env.CREATION_WEB_URL ?? "http://127.0.0.1:5180";
const headers = {
  "X-OpenDirector-Request": "1",
  "X-OpenDirector-Session": crypto.randomUUID(),
  "Content-Type": "application/json",
};
async function api(path, body) {
  const response = await fetch(base + "/api" + path, {
    headers,
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
  });
  assert.ok(response.ok, await response.clone().text());
  return response.json();
}
const health = await api("/creation-test-health");
assert.equal(health.isolated, true);
assert.equal(health.assistantFixture, true);
const projectId = crypto.randomUUID();
await api(`/creation/projects/${projectId}/commands`, {
  type: "project.create",
  projectId,
  commandId: crypto.randomUUID(),
  payload: { name: `Decision modes ${projectId.slice(0, 8)}` },
});
const browser = await launchBrowser();
try {
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1440, height: 1000 },
  });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("opendirector.modelSetup.v1", "dismissed");
    localStorage.setItem("opendirector.taskNotificationPreferences.v1",
      JSON.stringify({ sound: true, popup: true, volume: 30 }));
  });
  await page.goto(`${base}/ai-tool/ai-canvas/${projectId}`);
  await page.getByText("已保存到本机", { exact: true }).waitFor();
  const panel = page.locator("#canvas-assistant");
  await panel.waitFor({ state: "visible" });
  const workspace = page.locator("[data-workspace-mode]");
  const waitMode = async (value) => {
    await page.getByTestId(`workspace-mode-${value}`).click();
    await page.waitForFunction((expected) =>
      document.querySelector("[data-workspace-mode]")?.getAttribute("data-workspace-mode") === expected,
    value);
    await page.evaluate(() => new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  await page.evaluate(() => {
    window.__decisionNotifications = 0;
    const seen = new WeakSet();
    const scan = () => {
      for (const toast of document.querySelectorAll(".cw-toast")) {
        if (seen.has(toast) || !toast.textContent.includes("决定")) continue;
        seen.add(toast);
        window.__decisionNotifications += 1;
      }
    };
    new MutationObserver(scan).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    scan();
  });
  const editor = panel.getByRole("textbox", { name: "消息内容", exact: true });
  await editor.fill("权威决策验收");
  await panel.getByRole("button", { name: "发送消息", exact: true }).click();
  const decisionToasts = page.locator(".cw-toast").filter({ hasText: "决定" });
  await decisionToasts.last().waitFor();
  const card = panel.locator(".cw-assistant-decision");
  await card.waitFor();
  assert.equal(await page.evaluate(() => window.__decisionNotifications), 1,
    "the pending decision must emit exactly one notification");

  await waitMode("canvas");
  assert.equal(await workspace.getAttribute("data-workspace-mode"), "canvas");
  assert.equal(await card.isVisible(), true, "decision card must survive Canvas mode");

  await waitMode("agent");
  assert.equal(await workspace.getAttribute("data-workspace-mode"), "agent");
  assert.equal(await card.isVisible(), true, "decision card must survive returning to Agent mode");
  assert.equal(await page.evaluate(() => window.__decisionNotifications), 1,
    "mode changes must not emit another decision notification");

  await card.getByRole("button", { name: "暖色", exact: true }).click();
  await card.waitFor({ state: "detached" });
  await panel.getByText(/已选择 warm/).waitFor();
  const messages = (await api(`/creation/projects/${projectId}/assistant`)).messages;
  assert.equal(messages.at(-1).status, "complete");
  assert.match(messages.at(-1).text, /已选择 warm/);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({
    passed: true, projectId,
    checks: ["pending card survives Agent -> Canvas -> Agent", "notification emitted exactly once",
      "answer resumes and completes"],
  }));
} finally {
  await browser.close();
}
