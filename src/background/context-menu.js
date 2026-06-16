import {
  DEFAULT_DEVICE,
  MENU_DEFAULT,
  MENU_MANAGE,
  MENU_ROOT,
  MENU_STOP,
  MESSAGE_TYPE,
  ROUTABLE_URL_PATTERNS
} from "../shared/constants.js";
import { buildDeviceMenuMap } from "../shared/menu-id.js";
import { filterOutputRegistry, normalizeSinkId } from "../shared/device-utils.js";
import { clearRouteBadge, setRouteBadge, setRouteErrorBadge } from "./badge-controller.js";
import { ensureOffscreenDocument, isOffscreenDocumentOpen, sendOffscreenRequest } from "./offscreen-manager.js";

let deviceMenuMap = new Map([[MENU_DEFAULT, DEFAULT_DEVICE]]);
let rebuildingContextMenus = Promise.resolve();

export async function rebuildContextMenus() {
  rebuildingContextMenus = rebuildingContextMenus
    .catch(() => {})
    .then(() => doRebuildContextMenus());
  return rebuildingContextMenus;
}

async function doRebuildContextMenus() {
  const devices = await getStoredDevices();
  deviceMenuMap = buildDeviceMenuMap(devices);

  await removeAllContextMenus();
  await createContextMenu({
    id: MENU_ROOT,
    title: "Tab audio output",
    contexts: ["page", "audio", "video"]
  });

  for (const [menuId, device] of deviceMenuMap.entries()) {
    await createContextMenu({
      id: menuId,
      parentId: MENU_ROOT,
      title: device.label,
      contexts: ["page", "audio", "video"]
    });
  }

  await createContextMenu({
    id: "route-separator",
    parentId: MENU_ROOT,
    type: "separator",
    contexts: ["page", "audio", "video"]
  });
  await createContextMenu({
    id: MENU_STOP,
    parentId: MENU_ROOT,
    title: "Stop routing this tab",
    contexts: ["page", "audio", "video"]
  });
  await createContextMenu({
    id: MENU_MANAGE,
    parentId: MENU_ROOT,
    title: "Manage output devices...",
    contexts: ["page", "audio", "video"]
  });
}

export function registerContextMenuHandlers() {
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    void handleContextMenuClick(info, tab);
  });
}

export async function handleContextMenuClick(info, tab) {
  if (!tab?.id) {
    return;
  }

  const tabId = tab.id;
  const menuId = String(info.menuItemId);

  if (menuId === MENU_MANAGE) {
    await chrome.runtime.openOptionsPage();
    return;
  }

  if (menuId === MENU_STOP) {
    await ensureOffscreenDocument();
    await sendOffscreenRequest(MESSAGE_TYPE.ROUTE_STOP, { tabId, reason: "user" });
    await clearRouteBadge(tabId);
    return;
  }

  if (!isDeviceMenuId(menuId)) {
    return;
  }

  try {
    assertRoutableTab(tab);
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
    const sink = await resolveSinkAfterCapture(menuId);

    await ensureOffscreenDocument();
    const route = await sendOffscreenRequest(MESSAGE_TYPE.ROUTE_START, {
      tabId,
      streamId,
      sinkId: sink.deviceId,
      deviceLabel: sink.label
    });

    await chrome.storage.local.set({ lastSelectedSinkId: normalizeSinkId(sink.deviceId) });
    await setRouteBadge(tabId, route);
  } catch (error) {
    await setRouteErrorBadge(tabId, error);
    logStructuredError("ROUTE_START_FAILED", error, { tabId, menuId });
  }
}

export async function stopRouteForClosedTab(tabId) {
  try {
    await ensureOffscreenDocument();
    await sendOffscreenRequest(MESSAGE_TYPE.ROUTE_STOP, { tabId, reason: "tab-closed" });
  } catch (error) {
    logStructuredError("ROUTE_STOP_CLOSED_TAB_FAILED", error, { tabId });
  } finally {
    await clearRouteBadge(tabId).catch(() => {});
  }
}

export async function restoreBadgesFromOffscreen() {
  try {
    if (!(await isOffscreenDocumentOpen())) {
      return;
    }
    const { routes } = await sendOffscreenRequest(MESSAGE_TYPE.ROUTE_LIST);
    await Promise.all(routes.map(route => setRouteBadge(route.tabId, route)));
  } catch (error) {
    logStructuredError("ROUTE_RECONCILE_FAILED", error, {});
  }
}

export async function getStoredDevices() {
  const { deviceRegistry = [] } = await chrome.storage.local.get("deviceRegistry");
  const devices = [
    DEFAULT_DEVICE,
    ...filterOutputRegistry(deviceRegistry).filter(device => device.deviceId !== "")
  ];
  return devices;
}

async function resolveSinkAfterCapture(menuId) {
  const devices = await getStoredDevices();
  deviceMenuMap = buildDeviceMenuMap(devices);
  const sink = deviceMenuMap.get(menuId);

  if (!sink) {
    const error = new Error("Selected output device is no longer available.");
    error.code = "SINK_NOT_FOUND";
    throw error;
  }

  return sink;
}

function isDeviceMenuId(menuId) {
  return menuId === MENU_DEFAULT || menuId.startsWith("route-device:");
}

function assertRoutableTab(tab) {
  const url = tab.url || "";
  const routable = ROUTABLE_URL_PATTERNS.some(pattern => {
    const scheme = pattern.startsWith("https") ? "https://" : "http://";
    return url.startsWith(scheme);
  });

  if (!routable) {
    const error = new Error("This page is not routable. Open a normal HTTP or HTTPS page.");
    error.code = "UNSUPPORTED_URL";
    throw error;
  }
}

function removeAllContextMenus() {
  return new Promise((resolve, reject) => {
    chrome.contextMenus.removeAll(() => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }
      resolve();
    });
  });
}

function createContextMenu(item) {
  return new Promise((resolve, reject) => {
    chrome.contextMenus.create(item, () => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }
      resolve();
    });
  });
}

function logStructuredError(operation, error, details) {
  const entry = {
    code: error?.code || "UNKNOWN",
    message: error?.message || "Unknown error",
    operation,
    causeName: error?.name,
    causeMessage: error?.message,
    timestamp: new Date().toISOString(),
    ...details
  };
  console.error(`[Tab Audio Router] ${operation}: ${entry.code} - ${entry.message}`, entry);
}
