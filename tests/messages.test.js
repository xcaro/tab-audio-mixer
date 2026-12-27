import test from "node:test";
import assert from "node:assert/strict";

import { MESSAGE_TARGET, MESSAGE_TYPE } from "../src/shared/constants.js";
import { createErrorResponse, createSuccessResponse, validateRequest } from "../src/shared/messages.js";
import { RouteError } from "../src/shared/errors.js";

test("validates route start message", () => {
  const message = validateRequest({
    target: MESSAGE_TARGET.OFFSCREEN,
    type: MESSAGE_TYPE.ROUTE_START,
    requestId: "request-1",
    payload: { tabId: 1, streamId: "stream", sinkId: "", deviceLabel: "Default" }
  }, MESSAGE_TARGET.OFFSCREEN);

  assert.equal(message.payload.tabId, 1);
});

test("rejects unknown message type", () => {
  assert.throws(() => validateRequest({
    target: MESSAGE_TARGET.OFFSCREEN,
    type: "UNKNOWN",
    requestId: "request-1",
    payload: {}
  }, MESSAGE_TARGET.OFFSCREEN), /Message type is invalid/);
});

test("responses preserve request id and serialize errors", () => {
  assert.deepEqual(createSuccessResponse("abc", { ok: true }), {
    ok: true,
    requestId: "abc",
    data: { ok: true }
  });

  assert.deepEqual(createErrorResponse("abc", new RouteError("NO_AUDIO_TRACK", "No track")), {
    ok: false,
    requestId: "abc",
    error: { code: "NO_AUDIO_TRACK", message: "No track", details: null }
  });
});

test("accepts boosted route volume up to 200 percent", () => {
  const message = validateRequest({
    target: MESSAGE_TARGET.OFFSCREEN,
    type: MESSAGE_TYPE.ROUTE_SET_VOLUME,
    requestId: "request-1",
    payload: { tabId: 1, volume: 2 }
  }, MESSAGE_TARGET.OFFSCREEN);

  assert.equal(message.payload.volume, 2);
});

test("rejects route volume above 200 percent", () => {
  assert.throws(() => validateRequest({
    target: MESSAGE_TARGET.OFFSCREEN,
    type: MESSAGE_TYPE.ROUTE_SET_VOLUME,
    requestId: "request-1",
    payload: { tabId: 1, volume: 2.1 }
  }, MESSAGE_TARGET.OFFSCREEN), /between 0 and 2/);
});

test("only offscreen capture requires a stream ID", () => {
  const message = {
    target: "background", type: "ROUTE_START", requestId: "start",
    payload: { tabId: 1, sinkId: "" }
  };
  assert.equal(validateRequest(message, "background"), message);
  assert.throws(() => validateRequest({ ...message, target: "offscreen" }, "offscreen"), /streamId/);
});

test("rejects malformed mixer controls and refreshes", () => {
  for (const [type, payload] of [
    ["ROUTE_SET_VOLUME", { tabId: 1, volume: NaN }],
    ["ROUTE_SET_MUTED", { tabId: 1, muted: "no" }],
    ["ROUTE_SET_SINK", { tabId: 1 }],
    ["DEVICE_REFRESH", { devices: [{ kind: "audioinput", deviceId: "mic", label: "Mic", permitted: true }] }]
  ]) {
    assert.throws(() => validateRequest({ type, target: "background", requestId: "x", payload }, "background"),
      { code: "INVALID_MESSAGE" });
  }
  assert.throws(() => validateRequest({
    type: "DEVICE_REFRESH", target: "offscreen", requestId: "x", payload: {}
  }, "offscreen"), { code: "INVALID_MESSAGE" });
});
