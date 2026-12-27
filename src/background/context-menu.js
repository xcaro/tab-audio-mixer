import {
  MENU_MANAGE,
  MENU_ROOT,
  MENU_STOP,
  MESSAGE_TYPE
} from "../shared/constants.js";
import { buildDeviceMenuMap } from "../shared/menu-id.js";
import { availableOutputs } from "../shared/device-utils.js";
import { runCommand } from "./route-controller.js";

let rebuildingContextMenus = Promise.resolve();

export async function rebuildContextMenus() {
  rebuildingContextMenus = rebuildingContextMenus
    .catch(() => {})
    .then(() => doRebuildContextMenus());
  return rebuildingContextMenus;
}

async function doRebuildContextMenus() {
  const deviceMenuMap = await getDeviceMenu();

  await removeAllContextMenus();
  await createContextMenu({
    id: MENU_ROOT,
    title: "Tab audio output",
    contexts: ["page", "audio", "video"],
    documentUrlPatterns: ["http://*/*", "https://*/*"]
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
    title: "Manage output devices…",
    contexts: ["page", "audio", "video"]
  });
}

export function registerContextMenuHandlers() {
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    void handleContextMenuClick(info, tab).catch(console.warn);
  });
}

export async function handleContextMenuClick(info, tab) {
  const menuId = String(info.menuItemId);
  if (menuId === MENU_MANAGE) return chrome.runtime.openOptionsPage();
  if (!tab?.id) return;
  if (menuId === MENU_STOP) {
    return runCommand(MESSAGE_TYPE.ROUTE_STOP, { tabId: tab.id, reason: "menu" });
  }
  if (!menuId.startsWith("route-device:")) return;
  const device = (await getDeviceMenu()).get(menuId);
  if (device) {
    return runCommand(MESSAGE_TYPE.ROUTE_START, { tabId: tab.id, sinkId: device.deviceId });
  }
}

async function getDeviceMenu() {
  const { deviceRegistry = [] } = await chrome.storage.local.get("deviceRegistry");
  return buildDeviceMenuMap(availableOutputs(deviceRegistry));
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
