import { DEFAULT_DEVICE, ROUTE_STATUS } from "../shared/constants.js";
import { describeError } from "../shared/errors.js";

export async function setRouteBadge(tabId, route) {
  if (route.status === ROUTE_STATUS.ERROR) return setRouteErrorBadge(tabId, route.lastError);
  const fallback = route.status === ROUTE_STATUS.FALLBACK;
  const label = route.activeSinkId ? route.deviceLabel : DEFAULT_DEVICE.label;
  await chrome.action.setBadgeText({ tabId, text: fallback ? "DEF" : "OUT" });
  await chrome.action.setBadgeBackgroundColor({ tabId, color: fallback ? "#a16207" : "#6244c4" });
  await chrome.action.setTitle({ tabId, title: `Tab Audio Mixer · ${label}` });
}

export async function setRouteErrorBadge(tabId, error) {
  await chrome.action.setBadgeText({ tabId, text: "ERR" });
  await chrome.action.setBadgeBackgroundColor({ tabId, color: "#991b1b" });
  await chrome.action.setTitle({ tabId, title: `Tab Audio Mixer · ${describeError(error)}` });
}

export async function clearRouteBadge(tabId) {
  await chrome.action.setBadgeText({ tabId, text: "" });
  await chrome.action.setTitle({ tabId, title: "Tab Audio Mixer" });
}
