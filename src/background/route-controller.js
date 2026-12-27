import { MESSAGE_TARGET, MESSAGE_TYPE, ROUTE_STATUS } from "../shared/constants.js";
import { availableOutputs, isRoutableUrl, mergeDeviceRegistry, normalizeSinkId } from "../shared/device-utils.js";
import { RouteError } from "../shared/errors.js";
import { createErrorResponse, createSuccessResponse, validateRequest } from "../shared/messages.js";
import { clearRouteBadge, setRouteBadge, setRouteErrorBadge } from "./badge-controller.js";
import { createOffscreenDocument, isOffscreenDocumentOpen, sendOffscreenRequest } from "./offscreen-manager.js";

// The document belongs to all tabs. A last-stop must not close it in the
// middle of a new capture, even when the two commands came from different UIs.
let pending = Promise.resolve();

export function runCommand(type, payload = {}) {
  const result = pending.then(() => dispatch(type, payload));
  pending = result.catch(() => {});
  return result;
}

export async function handleBackgroundMessage(message) {
  try {
    const { type, payload } = validateRequest(message, MESSAGE_TARGET.BACKGROUND);
    return createSuccessResponse(message.requestId, await runCommand(type, payload));
  } catch (error) {
    return createErrorResponse(message?.requestId || "", error);
  }
}

async function dispatch(type, payload) {
  switch (type) {
    case MESSAGE_TYPE.ROUTE_LIST: {
      const { deviceRegistry = [], lastSelectedSinkId } = await chrome.storage.local.get([
        "deviceRegistry", "lastSelectedSinkId"
      ]);
      const routes = await listRoutes();
      return {
        routes: await Promise.all(routes.map(withTabTitle)),
        devices: availableOutputs(deviceRegistry),
        lastSelectedSinkId: normalizeSinkId(lastSelectedSinkId)
      };
    }
    case MESSAGE_TYPE.ROUTE_START:
    case MESSAGE_TYPE.ROUTE_SET_SINK:
      return routeToDevice(payload, type === MESSAGE_TYPE.ROUTE_START);
    case MESSAGE_TYPE.ROUTE_SET_VOLUME:
    case MESSAGE_TYPE.ROUTE_SET_MUTED:
      if (!(await isOffscreenDocumentOpen())) throw missingRoute();
      return sendOffscreenRequest(type, payload);
    case MESSAGE_TYPE.ROUTE_STOP:
    case MESSAGE_TYPE.ROUTE_ENDED:
      return stopRoute(payload, type === MESSAGE_TYPE.ROUTE_ENDED);
    case MESSAGE_TYPE.DEVICE_REFRESH:
      return refreshOutputs(payload.devices);
    default:
      throw new RouteError("INVALID_MESSAGE", "Unsupported background command.");
  }
}

async function listRoutes() {
  if (!(await isOffscreenDocumentOpen())) return [];
  return (await sendOffscreenRequest(MESSAGE_TYPE.ROUTE_LIST)).routes;
}

async function routeToDevice({ tabId, sinkId }, allowCapture) {
  const { deviceRegistry = [] } = await chrome.storage.local.get("deviceRegistry");
  const device = availableOutputs(deviceRegistry).find(item => item.deviceId === normalizeSinkId(sinkId));
  if (!device) throw new RouteError("SINK_NOT_FOUND", "Output device is no longer available.");

  const payload = { tabId, sinkId: device.deviceId, deviceLabel: device.label };
  const open = await isOffscreenDocumentOpen();
  const existing = open && (await sendOffscreenRequest(MESSAGE_TYPE.ROUTE_LIST)).routes
    .find(route => route.tabId === tabId);
  let route;
  if (existing) {
    // Chrome rejects a second capture for an already captured tab.
    route = await sendOffscreenRequest(MESSAGE_TYPE.ROUTE_SET_SINK, payload);
  } else {
    if (!allowCapture) throw missingRoute();
    try {
      const tab = await chrome.tabs.get(tabId);
      if (!tab.active || !isRoutableUrl(tab.url)) {
        throw new RouteError("UNSUPPORTED_URL", "Open a regular HTTP or HTTPS page to route its audio.");
      }
      try {
        payload.streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
      } catch (error) {
        throw new RouteError("CAPTURE_FAILED", error.message);
      }
      if (!open) await createOffscreenDocument();
      route = await sendOffscreenRequest(MESSAGE_TYPE.ROUTE_START, payload);
    } catch (error) {
      await setRouteErrorBadge(tabId, error).catch(console.warn);
      if (!open && await isOffscreenDocumentOpen()) {
        await closeIfIdle().catch(console.warn);
      }
      throw error;
    }
  }
  await setRouteBadge(tabId, route).catch(console.warn);
  await chrome.storage.local.set({ lastSelectedSinkId: device.deviceId }).catch(console.warn);
  return route;
}

async function stopRoute({ tabId, reason }, ended) {
  let result = { tabId, status: ROUTE_STATUS.STOPPED, reason, alreadyStopped: true };
  if (await isOffscreenDocumentOpen()) {
    if (!ended) {
      result = await sendOffscreenRequest(MESSAGE_TYPE.ROUTE_STOP, { tabId, reason });
    }
    const routes = await closeIfIdle();
    // An old track can end after a replacement capture has started.
    if (routes.some(route => route.tabId === tabId)) return result;
  }
  if (reason !== "tab-closed") await clearRouteBadge(tabId).catch(console.warn);
  if (ended || (!result.alreadyStopped && reason === "tab-closed")) notifyPopup();
  return result;
}

async function closeIfIdle() {
  const { routes } = await sendOffscreenRequest(MESSAGE_TYPE.ROUTE_LIST);
  if (!routes.length) await chrome.offscreen.closeDocument();
  return routes;
}

async function refreshOutputs(devices) {
  const { deviceRegistry = [] } = await chrome.storage.local.get("deviceRegistry");
  const merged = mergeDeviceRegistry(deviceRegistry, devices);
  // Reopening a popup should not rewrite timestamps or rebuild Chrome menus.
  const changed = merged.length !== deviceRegistry.length || merged.some((device, index) => {
    const old = deviceRegistry[index];
    return old?.deviceId !== device.deviceId || old.label !== device.label ||
      old.kind !== device.kind || old.permitted !== device.permitted;
  });
  if (changed) await chrome.storage.local.set({ deviceRegistry: merged });
  if (await isOffscreenDocumentOpen()) {
    const visibleSinkIds = availableOutputs(devices).map(device => device.deviceId);
    const { routes } = await sendOffscreenRequest(MESSAGE_TYPE.DEVICE_REFRESH, { visibleSinkIds });
    await Promise.all(routes.map(route => setRouteBadge(route.tabId, route).catch(console.warn)));
  }
  if (changed) notifyPopup();
  return { devices: merged };
}

function notifyPopup() {
  // Most of the time there is no popup listening.
  void chrome.runtime.sendMessage({
    target: MESSAGE_TARGET.POPUP, type: MESSAGE_TYPE.ROUTES_CHANGED
  }).catch(() => {});
}

function missingRoute() {
  return new RouteError("ROUTE_NOT_FOUND", "The route has ended.");
}

async function withTabTitle(route) {
  const tab = await chrome.tabs.get(route.tabId).catch(() => null);
  return { ...route, tabTitle: tab?.title || `Tab ${route.tabId}` };
}
