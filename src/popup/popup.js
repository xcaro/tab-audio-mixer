import { MESSAGE_TARGET, MESSAGE_TYPE } from "../shared/constants.js";
import { createRequest } from "../shared/messages.js";

const routesElement = document.querySelector("#routes");
const emptyRoutesElement = document.querySelector("#empty-routes");
const optionsButton = document.querySelector("#open-options");
const statusElement = document.querySelector("#status");

optionsButton.addEventListener("click", () => {
  void chrome.runtime.openOptionsPage();
});

void refreshPopup();

async function refreshPopup() {
  await refreshRoutes();
}

async function refreshRoutes() {
  try {
    const { routes } = await sendBackgroundRequest(MESSAGE_TYPE.ROUTE_LIST);
    renderRoutes(routes);
  } catch (error) {
    emptyRoutesElement.textContent = `Cannot load routes: ${error.message}`;
  }
}

function renderRoutes(routes) {
  emptyRoutesElement.hidden = routes.length > 0;
  routesElement.replaceChildren(...routes.map(renderRoute));
}

function renderRoute(route) {
  const item = document.createElement("li");
  const header = document.createElement("div");
  const title = document.createElement("strong");
  const stopButton = document.createElement("button");
  const meta = document.createElement("div");
  const volumeRow = document.createElement("div");
  const slider = document.createElement("input");
  const value = document.createElement("span");

  item.className = "route";
  header.className = "route-title";
  title.textContent = route.tabTitle || `Tab ${route.tabId}`;
  title.title = title.textContent;
  stopButton.type = "button";
  stopButton.textContent = "Stop";
  stopButton.addEventListener("click", async () => {
    try {
      await sendBackgroundRequest(MESSAGE_TYPE.ROUTE_STOP, {
        tabId: route.tabId,
        reason: "popup"
      });
      setStatus("");
      await refreshPopup();
    } catch (error) {
      setStatus(`Stop failed: ${error.message}`);
    }
  });

  meta.className = "meta";
  meta.textContent = `${route.deviceLabel || "System default"} | ${route.status}`;

  volumeRow.className = "volume-row";
  slider.type = "range";
  slider.min = "0";
  slider.max = "200";
  slider.step = "1";
  slider.value = String(Math.round((route.volume ?? 1) * 100));
  value.textContent = formatVolumeLabel(slider.value);

  slider.addEventListener("input", () => {
    value.textContent = formatVolumeLabel(slider.value);
  });
  slider.addEventListener("change", async () => {
    try {
      await sendBackgroundRequest(MESSAGE_TYPE.ROUTE_SET_VOLUME, {
        tabId: route.tabId,
        volume: Number(slider.value) / 100
      });
      setStatus("");
    } catch (error) {
      setStatus(`Volume failed: ${error.message}`);
      await refreshPopup();
    }
  });

  header.append(title, stopButton);
  volumeRow.append(slider, value);
  item.append(header, meta, volumeRow);
  return item;
}

function formatVolumeLabel(value) {
  const percent = Number(value);
  return percent === 100 ? "100% normal" : `${percent}%`;
}

function setStatus(message) {
  statusElement.textContent = message;
  statusElement.hidden = !message;
}

async function sendBackgroundRequest(type, payload = {}) {
  const response = await chrome.runtime.sendMessage(
    createRequest(MESSAGE_TARGET.BACKGROUND, type, payload)
  );

  if (!response?.ok) {
    throw new Error(response?.error?.message || "Background request failed.");
  }

  return response.data;
}
