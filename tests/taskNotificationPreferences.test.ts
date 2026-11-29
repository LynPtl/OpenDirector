import assert from "node:assert/strict";
import test from "node:test";
import { parseTaskNotificationPreferences } from "../src/canvas/taskNotificationPreferences.ts";

test("missing, invalid or partial preferences keep usable defaults", () => {
  assert.deepEqual(parseTaskNotificationPreferences(null), {
    sound: true,
    popup: true,
    volume: 30,
  });
  assert.deepEqual(parseTaskNotificationPreferences("not json"), {
    sound: true,
    popup: true,
    volume: 30,
  });
  assert.deepEqual(parseTaskNotificationPreferences("[]"), {
    sound: true,
    popup: true,
    volume: 30,
  });
  assert.deepEqual(parseTaskNotificationPreferences('{"sound":false}'), {
    sound: false,
    popup: true,
    volume: 30,
  });
  assert.deepEqual(parseTaskNotificationPreferences('{"popup":false}'), {
    sound: true,
    popup: false,
    volume: 30,
  });
  assert.deepEqual(
    parseTaskNotificationPreferences('{"sound":1,"popup":"no"}'),
    { sound: true, popup: true, volume: 30 },
  );
  assert.deepEqual(
    parseTaskNotificationPreferences('{"volume":150}'),
    { sound: true, popup: true, volume: 100 },
  );
  assert.deepEqual(
    parseTaskNotificationPreferences('{"volume":-20}'),
    { sound: true, popup: true, volume: 0 },
  );
  assert.deepEqual(
    parseTaskNotificationPreferences('{"volume":42.6}'),
    { sound: true, popup: true, volume: 43 },
  );
});
