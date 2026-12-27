export class RouteError extends Error {
  constructor(code, message, details = undefined) {
    super(message);
    this.name = "RouteError";
    this.code = code;
    this.details = details;
  }
}

export function normalizeRouteError(error, fallbackCode = "UNKNOWN") {
  if (error instanceof RouteError) {
    return error;
  }

  const code = mapErrorCode(error?.name, fallbackCode);
  return new RouteError(code, error?.message || "Unknown routing error.", {
    causeName: error?.name,
    causeMessage: error?.message
  });
}

export function serializeError(error) {
  const normalized = normalizeRouteError(error);
  return {
    code: normalized.code,
    message: normalized.message,
    details: normalized.details ?? null
  };
}

function mapErrorCode(name, fallbackCode) {
  switch (name) {
    case "NotAllowedError":
      return "SINK_NOT_ALLOWED";
    case "NotFoundError":
      return "SINK_NOT_FOUND";
    case "InvalidStateError":
      return "AUDIO_CONTEXT_FAILED";
    case "NotSupportedError":
      return "SET_SINK_ID_UNSUPPORTED";
    default:
      return fallbackCode;
  }
}

export function describeError(error) {
  switch (error.code || error.name) {
    case "ROUTE_NOT_FOUND": return "This tab is no longer being routed.";
    case "SINK_NOT_FOUND":
    case "NotFoundError": return "Device unavailable. Check the connection and refresh Devices.";
    case "SINK_NOT_ALLOWED":
    case "NotAllowedError": return "Access denied. Check Chrome permissions and try again.";
    case "CAPTURE_FAILED": return "Chrome could not capture this tab. Check for another capture or a protected page.";
    case "SET_SINK_ID_UNSUPPORTED": return "This version of Chrome cannot switch audio outputs.";
    default: return error.message || "Could not complete the request. Try again.";
  }
}
