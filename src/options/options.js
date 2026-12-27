import { availableOutputs, filterOutputRegistry } from "../shared/device-utils.js";
import { refreshDevices, watchDevices } from "../shared/discovery.js";
import { describeError } from "../shared/errors.js";

const refreshButton = document.querySelector("#refresh-devices");
const authorizeButton = document.querySelector("#authorize-output");
const discoveryButton = document.querySelector("#grant-discovery");
const status = document.querySelector("#status");
const deviceList = document.querySelector("#device-list");
const unavailableList = document.querySelector("#unavailable-list");
const template = document.querySelector("#device-template");

authorizeButton.hidden = typeof navigator.mediaDevices?.selectAudioOutput !== "function";
(authorizeButton.hidden ? discoveryButton : authorizeButton).classList.add("primary");
refreshButton.onclick = () => refresh("refresh");
authorizeButton.onclick = () => refresh("choose");
discoveryButton.onclick = () => refresh("discover");
watchDevices(() => void refresh());

let refreshing = false;
async function refresh(action) {
  if (refreshing) return;
  refreshing = true;
  refreshButton.disabled = authorizeButton.disabled = discoveryButton.disabled = true;
  try {
    if (action === "choose") await navigator.mediaDevices.selectAudioOutput();
    const { devices } = await refreshDevices({ requestAccess: action === "discover" });
    renderDevices(devices);
    if (action) {
      const onlyDefault = availableOutputs(devices).length === 1;
      setStatus(onlyDefault
        ? "Only the system default is visible. Connect a device and check Chrome’s microphone permission."
        : "Device list updated.");
    }
  } catch (error) {
    setStatus(describeError(error), true);
  } finally {
    refreshing = false;
    refreshButton.disabled = authorizeButton.disabled = discoveryButton.disabled = false;
  }
}

function renderDevices(devices) {
  const unavailable = filterOutputRegistry(devices).filter(device => device.deviceId && !device.permitted);
  document.querySelector("#saved").hidden = !unavailable.length;
  unavailableList.replaceChildren(...unavailable.map(makeItem));
  deviceList.replaceChildren(...availableOutputs(devices).map(makeItem));
}

function makeItem(device) {
  const item = template.content.firstElementChild.cloneNode(true);
  const name = device.label;
  item.querySelector("strong").textContent = name;
  const note = item.querySelector("p");
  const button = item.querySelector("button");
  if (!device.deviceId) note.textContent = "Follows your computer’s sound settings";
  if (!device.permitted) {
    note.textContent = "Reconnect the device or grant access to use it again.";
    button.className = "quiet";
    button.textContent = "Forget";
    button.title = `Remove ${name} from the saved list`;
    button.onclick = () => forget(device.deviceId).catch(error => setStatus(describeError(error), true));
  } else {
    button.title = `Play a short tone on ${name}`;
    button.onclick = () => playTone(device);
  }
  button.setAttribute("aria-label", button.title);
  return item;
}

async function forget(id) {
  const { deviceRegistry = [], lastSelectedSinkId } = await chrome.storage.local.get([
    "deviceRegistry", "lastSelectedSinkId"
  ]);
  const devices = deviceRegistry.filter(device => device.deviceId !== id || device.permitted);
  await chrome.storage.local.set({
    deviceRegistry: devices,
    ...(lastSelectedSinkId === id && { lastSelectedSinkId: "" })
  });
  renderDevices(devices);
}

async function playTone(device) {
  const buttons = deviceList.querySelectorAll("button");
  buttons.forEach(button => { button.disabled = true; });
  let context;
  try {
    context = new AudioContext();
    await context.setSinkId(device.deviceId);
    if (context.state === "suspended") await context.resume();
    setStatus(`Playing on ${device.label}…`);
    const tone = context.createOscillator();
    const gain = context.createGain();
    tone.connect(gain).connect(context.destination);
    const now = context.currentTime;
    tone.frequency.setValueAtTime(440, now);
    tone.frequency.setValueAtTime(660, now + 0.25);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.065, now + 0.03);
    gain.gain.linearRampToValueAtTime(0, now + 0.24);
    gain.gain.linearRampToValueAtTime(0.065, now + 0.28);
    gain.gain.linearRampToValueAtTime(0, now + 0.65);
    await new Promise((resolve, reject) => {
      tone.onended = resolve;
      context.onerror = () => reject(new Error("Device unavailable. Check the connection and refresh Devices."));
      tone.start();
      tone.stop(now + 0.7);
    });
    setStatus("");
  } catch (error) {
    setStatus(describeError(error), true);
  } finally {
    if (context) await context.close().catch(() => {});
    buttons.forEach(button => { button.disabled = false; });
  }
}

function setStatus(message, error = false) {
  status.textContent = message;
  status.classList.toggle("error", error);
}

async function initialize() {
  const { deviceRegistry = [] } = await chrome.storage.local.get("deviceRegistry");
  renderDevices(deviceRegistry);
  await refresh();
}

void initialize().catch(error => setStatus(describeError(error), true));
