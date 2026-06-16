export async function setRouteBadge(tabId, route) {
  const text = route.status === "fallback" ? "DEF" : "OUT";
  await chrome.action.setBadgeText({ tabId, text });
  await chrome.action.setBadgeBackgroundColor({
    tabId,
    color: route.status === "fallback" ? "#a16207" : "#166534"
  });
  await chrome.action.setTitle({
    tabId,
    title: `Tab Audio Router - ${route.deviceLabel || route.activeSinkId || "System default"}`
  });
}

export async function setRouteErrorBadge(tabId, error) {
  await chrome.action.setBadgeText({ tabId, text: "ERR" });
  await chrome.action.setBadgeBackgroundColor({ tabId, color: "#991b1b" });
  await chrome.action.setTitle({
    tabId,
    title: `Tab Audio Router - Route failed: ${error?.message || "Unknown error"}`
  });
}

export async function clearRouteBadge(tabId) {
  await chrome.action.setBadgeText({ tabId, text: "" });
  await chrome.action.setTitle({ tabId, title: "Tab Audio Router - No route" });
}
