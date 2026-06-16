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

  if (!message.payload || typeof message.payload !== "object") {
    throw new RouteError("INVALID_MESSAGE", "Message payload must be an object.");
  }

  validatePayload(message.type, message.payload);
  return message;
}

function validatePayload(type, payload) {
  if (type === MESSAGE_TYPE.ROUTE_LIST || type === MESSAGE_TYPE.DEVICE_REFRESH) {
    return;
  }

  if (type === MESSAGE_TYPE.ROUTE_STOP) {
    assertTabId(payload.tabId);
    if (payload.reason != null && typeof payload.reason !== "string") {
      throw new RouteError("INVALID_MESSAGE", "ROUTE_STOP reason must be a string.");
    }
    return;
  }

  if (type === MESSAGE_TYPE.ROUTE_START) {
    assertTabId(payload.tabId);
    if (typeof payload.streamId !== "string" || !payload.streamId) {
      throw new RouteError("INVALID_MESSAGE", "ROUTE_START streamId is required.");
    }
    assertSink(payload);
    return;
  }

  if (type === MESSAGE_TYPE.ROUTE_SET_SINK) {
    assertTabId(payload.tabId);
    assertSink(payload);
    return;
  }

  if (type === MESSAGE_TYPE.ROUTE_SET_VOLUME) {
    assertTabId(payload.tabId);
    if (typeof payload.volume !== "number" || payload.volume < 0 || payload.volume > 2) {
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
  if (payload.sinkId != null && typeof payload.sinkId !== "string") {
    throw new RouteError("INVALID_MESSAGE", "sinkId must be a string.");
  }
  if (payload.deviceLabel != null && typeof payload.deviceLabel !== "string") {
    throw new RouteError("INVALID_MESSAGE", "deviceLabel must be a string.");
  }
}
