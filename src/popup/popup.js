import { MESSAGE_TARGET, MESSAGE_TYPE, ROUTE_STATUS } from "../shared/constants.js";
import { isRoutableUrl } from "../shared/device-utils.js";
import { refreshDevices, watchDevices } from "../shared/discovery.js";
import { describeError } from "../shared/errors.js";
import { sendBackgroundRequest } from "../shared/messages.js";

const current = document.querySelector("#current");
const routes = document.querySelector("#routes");
const status = document.querySelector("#status");
const addDevice = document.querySelector("#add-device");
const template = document.querySelector("#route-template");
let activeTab;

for (const button of [addDevice, document.querySelector("#open-options")]) {
  button.addEventListener("click", () => chrome.runtime.openOptionsPage());
}

async function initialize() {
  [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  // The saved list remains usable if enumeration fails in this browser.
  await refreshDevices().catch(showError);
  await render();
  chrome.runtime.onMessage.addListener(message => {
    if (message.target === MESSAGE_TARGET.POPUP && message.type === MESSAGE_TYPE.ROUTES_CHANGED) {
      void render().catch(showError);
    }
  });
  watchDevices(() => void refreshDevices().catch(showError));
}

async function render() {
  const state = await sendBackgroundRequest(MESSAGE_TYPE.ROUTE_LIST);
  const active = state.routes.find(route => route.tabId === activeTab?.id);
  const others = state.routes.filter(route => route !== active);
  const supported = isRoutableUrl(activeTab?.url);
  if (active || supported) {
    current.replaceChildren(makeCard(state, active));
  } else {
    const message = document.createElement("p");
    message.className = "panel unsupported";
    message.textContent = "Open a regular HTTP or HTTPS page to route its audio.";
    current.replaceChildren(message);
  }
  addDevice.hidden = !(active || supported) || state.devices.length > 1;
  routes.replaceChildren(...others.map(route => makeCard(state, route)));
  document.querySelector("#other-tabs").hidden = others.length === 0;
}

function makeCard(state, route) {
  const card = template.content.firstElementChild.cloneNode(true);
  const title = card.querySelector("h3");
  const select = card.querySelector("select");
  const tabId = route?.tabId ?? activeTab.id;
  const tabTitle = route?.tabTitle || activeTab?.title || `Tab ${tabId}`;
  title.textContent = title.title = tabTitle;
  card.setAttribute("aria-label", tabTitle);
  for (const device of state.devices) select.add(new Option(device.label, device.deviceId));
  const selected = route?.activeSinkId ?? state.lastSelectedSinkId;
  if (state.devices.some(device => device.deviceId === selected)) select.value = selected;

  async function change(type, payload) {
    status.textContent = "";
    card.inert = true;
    try {
      await sendBackgroundRequest(type, { tabId, ...payload });
    } catch (error) {
      showError(error);
    } finally {
      card.inert = false;
      await render().catch(showError);
    }
  }

  if (!route) {
    const start = card.querySelector(".start");
    start.hidden = false;
    start.onclick = () => change(MESSAGE_TYPE.ROUTE_START, { sinkId: select.value });
    return card;
  }

  card.classList.add("live");
  const stop = card.querySelector(".stop");
  stop.hidden = false;
  stop.onclick = () => change(MESSAGE_TYPE.ROUTE_STOP, { reason: "popup" });
  select.onchange = () => change(MESSAGE_TYPE.ROUTE_SET_SINK, { sinkId: select.value });
  const note = card.querySelector(".note");
  if (route.status === ROUTE_STATUS.FALLBACK) note.textContent = `${route.deviceLabel} is unavailable. Using the system default.`;
  if (route.status === ROUTE_STATUS.ERROR) {
    note.textContent = "Output lost. Choose another device or stop routing.";
    select.selectedIndex = -1;
  }
  note.hidden = !note.textContent;
  setupVolume(card, route);
  return card;
}

function setupVolume(card, route) {
  const slider = card.querySelector("input");
  const mute = card.querySelector(".mute");
  const reset = card.querySelector(".reset");
  card.querySelector(".volume").hidden = false;
  slider.value = Math.round(route.volume * 100);
  let muted = route.muted;
  let sending = false;
  let pending;

  function paint() {
    const percent = slider.value + "%";
    reset.textContent = percent;
    slider.setAttribute("aria-valuetext", percent);
    mute.title = muted ? "Unmute" : "Mute";
    mute.setAttribute("aria-label", mute.title);
    mute.querySelector("use").setAttribute("href", "../shared/icons.svg#" + (muted ? "muted" : "volume"));
    card.classList.toggle("silent", muted || slider.value === "0");
    card.querySelector("h3").title = route.tabTitle + " · " + (muted ? "Muted" : "Routing");
  }

  // Keep at most one slider request in flight and always send the final value.
  async function setVolume() {
    pending = Number(slider.value) / 100;
    muted = false;
    paint();
    if (sending) return;
    sending = true;
    mute.disabled = true;
    status.textContent = "";
    try {
      while (pending !== undefined) {
        const volume = pending;
        pending = undefined;
        await sendBackgroundRequest(MESSAGE_TYPE.ROUTE_SET_VOLUME, { tabId: route.tabId, volume });
      }
    } catch (error) {
      showError(error);
      await render().catch(showError);
    } finally {
      sending = false;
      mute.disabled = false;
    }
  }

  slider.oninput = setVolume;
  reset.onclick = () => {
    slider.value = 100;
    void setVolume();
  };
  mute.onclick = async () => {
    mute.disabled = slider.disabled = reset.disabled = true;
    status.textContent = "";
    try {
      const result = await sendBackgroundRequest(MESSAGE_TYPE.ROUTE_SET_MUTED, {
        tabId: route.tabId, muted: !muted
      });
      muted = result.muted;
      paint();
    } catch (error) {
      showError(error);
      await render().catch(showError);
    } finally {
      mute.disabled = slider.disabled = reset.disabled = false;
    }
  };
  paint();
}

function showError(error) {
  status.textContent = describeError(error);
}

void initialize().catch(showError);
