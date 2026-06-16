import { MESSAGE_TARGET, MESSAGE_TYPE } from "../shared/constants.js";
import {
  createErrorResponse,
  createSuccessResponse,
  createRequest,
  validateRequest
} from "../shared/messages.js";
import { RouteError } from "../shared/errors.js";

let creatingOffscreenDocument = null;

export async function ensureOffscreenDocument() {
  const offscreenUrl = chrome.runtime.getURL("src/offscreen/offscreen.html");
  const contexts = await getOffscreenContexts(offscreenUrl);

  if (contexts.length > 0) {
    return;
  }

  if (!creatingOffscreenDocument) {
    creatingOffscreenDocument = chrome.offscreen.createDocument({
      url: "src/offscreen/offscreen.html",
      reasons: ["USER_MEDIA"],
      justification:
        "Consume captured tab audio streams and route them to selected output devices."
    }).finally(() => {
      creatingOffscreenDocument = null;
    });
  }

  await creatingOffscreenDocument;
}

export async function isOffscreenDocumentOpen() {
  const offscreenUrl = chrome.runtime.getURL("src/offscreen/offscreen.html");
  const contexts = await getOffscreenContexts(offscreenUrl);
  return contexts.length > 0;
}

export async function sendOffscreenRequest(type, payload = {}) {
  const request = createRequest(MESSAGE_TARGET.OFFSCREEN, type, payload);
  const response = await sendMessageWithRetry(request);

  if (!response?.ok) {
    const error = new Error(response?.error?.message || "Offscreen request failed.");
    error.code = response?.error?.code || "OFFSCREEN_UNAVAILABLE";
    error.details = response?.error?.details;
    throw error;
  }

  return response.data;
}

async function sendMessageWithRetry(request) {
  let lastError;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const response = await chrome.runtime.sendMessage(request);
      if (response) {
        return response;
      }
      lastError = new Error("Offscreen document did not respond.");
    } catch (error) {
      lastError = error;
    }

    if (!isTransientOffscreenMessageError(lastError)) {
      throw lastError;
    }

    await delay(50 * (attempt + 1));
  }

  throw lastError;
}

export async function handleBackgroundMessage(message) {
  try {
    const request = validateRequest(message, MESSAGE_TARGET.BACKGROUND);
    const data = await routeBackgroundRequest(request.type, request.payload);
    return createSuccessResponse(request.requestId, data);
  } catch (error) {
    return createErrorResponse(message?.requestId || "", error);
  }
}

function getOffscreenContexts(offscreenUrl) {
  return chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [offscreenUrl]
  });
}

async function routeBackgroundRequest(type, payload) {
  if (type === MESSAGE_TYPE.ROUTE_LIST) {
    if (!(await isOffscreenDocumentOpen())) {
      return { routes: [] };
    }
    const data = await sendOffscreenRequest(type, payload);
    return {
      routes: await Promise.all(data.routes.map(enrichRouteWithTabTitle))
    };
  }

  if (type === MESSAGE_TYPE.ROUTE_SET_VOLUME) {
    if (!(await isOffscreenDocumentOpen())) {
      throw new RouteError("ROUTE_NOT_FOUND", "No active audio routes are available.");
    }
    return sendOffscreenRequest(type, payload);
  }

  if (type === MESSAGE_TYPE.ROUTE_STOP) {
    if (!(await isOffscreenDocumentOpen())) {
      return {
        tabId: payload.tabId,
        status: "stopped",
        reason: payload.reason,
        alreadyStopped: true
      };
    }
    return sendOffscreenRequest(type, payload);
  }

  throw new Error(`Unsupported background message type: ${type}`);
}

function isTransientOffscreenMessageError(error) {
  const message = error?.message || "";
  return message.includes("Receiving end does not exist") ||
    message.includes("message port closed") ||
    message.includes("did not respond");
}

function delay(ms) {
  return new Promise(resolve => {
    setTimeout(resolve, ms);
  });
}

async function enrichRouteWithTabTitle(route) {
  try {
    const tab = await chrome.tabs.get(route.tabId);
    return {
      ...route,
      tabTitle: tab.title || `Tab ${route.tabId}`
    };
  } catch {
    return {
      ...route,
      tabTitle: `Tab ${route.tabId}`
    };
  }
}
