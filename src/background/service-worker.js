import { MESSAGE_TARGET, MESSAGE_TYPE } from "../shared/constants.js";
import { setRouteBadge } from "./badge-controller.js";
import { rebuildContextMenus, registerContextMenuHandlers } from "./context-menu.js";
import { handleBackgroundMessage, runCommand } from "./route-controller.js";

function rebuildMenus() {
  void rebuildContextMenus().catch(console.warn);
}

chrome.runtime.onInstalled.addListener(rebuildMenus);
chrome.runtime.onStartup.addListener(rebuildMenus);
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes.deviceRegistry) rebuildMenus();
});

chrome.tabs.onRemoved.addListener(tabId => {
  void runCommand(MESSAGE_TYPE.ROUTE_STOP, { tabId, reason: "tab-closed" }).catch(console.warn);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.target !== MESSAGE_TARGET.BACKGROUND) return false;
  void handleBackgroundMessage(message).then(sendResponse);
  return true;
});

registerContextMenuHandlers();

// A worker can wake up while a capture is still running in the offscreen document.
void runCommand(MESSAGE_TYPE.ROUTE_LIST).then(({ routes }) =>
  Promise.all(routes.map(route => setRouteBadge(route.tabId, route)))
).catch(console.warn);
