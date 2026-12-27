import { MESSAGE_TARGET, MESSAGE_TYPE } from "./constants.js";
import { RouteError, serializeError } from "./errors.js";

const VALID_TYPES = new Set(Object.values(MESSAGE_TYPE));
const VALID_TARGETS = new Set(Object.values(MESSAGE_TARGET));

export function createRequest(target, type, payload = {}) {
  return {
    target,
    type,
    requestId: crypto.randomUUID(),
    payload
  };
}

export function createSuccessResponse(requestId, data = {}) {
  return { ok: true, requestId, data };
}

export function createErrorResponse(requestId, error) {
  return { ok: false, requestId, error: serializeError(error) };
}

export function validateRequest(message, expectedTarget) {
  if (!message || typeof message !== "object") {
    throw new RouteError("INVALID_MESSAGE", "Message must be an object.");
  }

  if (!VALID_TARGETS.has(message.target) || message.target !== expectedTarget) {
    throw new RouteError("INVALID_MESSAGE", "Message target is invalid.");
  }

  if (!VALID_TYPES.has(message.type)) {
    throw new RouteError("INVALID_MESSAGE", "Message type is invalid.");
  }

  if (typeof message.requestId !== "string" || !message.requestId) {
    throw new RouteError("INVALID_MESSAGE", "Message requestId is required.");
  }

  if (!message.payload || typeof message.payload !== "object" || Array.isArray(message.payload)) {
    throw new RouteError("INVALID_MESSAGE", "Message payload must be an object.");
  }

  validatePayload(message.type, message.payload, message.target);
  return message;
}

function validatePayload(type, payload, target) {
  if (type === MESSAGE_TYPE.ROUTE_LIST || type === MESSAGE_TYPE.ROUTES_CHANGED) {
    return;
  }

  if (type === MESSAGE_TYPE.DEVICE_REFRESH) {
    const valid = target === MESSAGE_TARGET.OFFSCREEN
      ? Array.isArray(payload.visibleSinkIds) && payload.visibleSinkIds.every(id => typeof id === "string")
      : Array.isArray(payload.devices) && payload.devices.every(device =>
        device?.kind === "audiooutput" && typeof device.deviceId === "string" &&
        typeof device.label === "string" && typeof device.permitted === "boolean"
      );
    if (!valid) {
      throw new RouteError("INVALID_MESSAGE", "Invalid output device list.");
    }
    return;
  }

  assertTabId(payload.tabId);
  if (type === MESSAGE_TYPE.ROUTE_STOP) {
    if (payload.reason != null && typeof payload.reason !== "string") {
      throw new RouteError("INVALID_MESSAGE", "ROUTE_STOP reason must be a string.");
    }
    return;
  }

  if (type === MESSAGE_TYPE.ROUTE_START || type === MESSAGE_TYPE.ROUTE_SET_SINK) {
    if (type === MESSAGE_TYPE.ROUTE_START && target === MESSAGE_TARGET.OFFSCREEN &&
        (typeof payload.streamId !== "string" || !payload.streamId)) {
      throw new RouteError("INVALID_MESSAGE", "ROUTE_START streamId is required.");
    }
    assertSink(payload);
    return;
  }

  if (type === MESSAGE_TYPE.ROUTE_SET_MUTED && typeof payload.muted !== "boolean") {
    throw new RouteError("INVALID_MESSAGE", "muted must be a boolean.");
  }

  if (type === MESSAGE_TYPE.ROUTE_SET_VOLUME) {
    if (!Number.isFinite(payload.volume) || payload.volume < 0 || payload.volume > 2) {
      throw new RouteError("INVALID_MESSAGE", "volume must be a number between 0 and 2.");
    }
  }
}

function assertTabId(tabId) {
  if (!Number.isInteger(tabId) || tabId <= 0) {
    throw new RouteError("INVALID_TAB", "A positive numeric tabId is required.");
  }
}

function assertSink(payload) {
  if (typeof payload.sinkId !== "string") {
    throw new RouteError("INVALID_MESSAGE", "sinkId must be a string.");
  }
  if (payload.deviceLabel != null && typeof payload.deviceLabel !== "string") {
    throw new RouteError("INVALID_MESSAGE", "deviceLabel must be a string.");
  }
}

export async function sendBackgroundRequest(type, payload = {}) {
  const response = await chrome.runtime.sendMessage(createRequest(MESSAGE_TARGET.BACKGROUND, type, payload));
  if (!response?.ok) {
    const error = response?.error;
    throw new RouteError(error?.code || "UNAVAILABLE", error?.message || "Background request failed.");
  }
  return response.data;
}
