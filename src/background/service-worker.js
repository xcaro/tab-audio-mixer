import { rebuildContextMenus, registerContextMenuHandlers, restoreBadgesFromOffscreen, stopRouteForClosedTab } from "./context-menu.js";
import { handleBackgroundMessage } from "./offscreen-manager.js";

chrome.runtime.onInstalled.addListener(() => {
  void rebuildContextMenus();
});

chrome.runtime.onStartup.addListener(() => {
  void rebuildContextMenus().then(() => restoreBadgesFromOffscreen());
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes.deviceRegistry) {
    void rebuildContextMenus();
  }
});

chrome.tabs.onRemoved.addListener(tabId => {
  void stopRouteForClosedTab(tabId);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.target !== "background") {
    return false;
  }
  Promise.resolve(handleBackgroundMessage(message)).then(sendResponse);
  return true;
});

registerContextMenuHandlers();
void rebuildContextMenus().then(() => restoreBadgesFromOffscreen());
