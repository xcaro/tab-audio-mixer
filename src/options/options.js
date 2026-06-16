import { filterOutputRegistry, normalizeOutputDevices, mergeDeviceRegistry } from "../shared/device-utils.js";

const refreshButton = document.querySelector("#refresh-devices");
const authorizeButton = document.querySelector("#authorize-output");
const discoveryButton = document.querySelector("#grant-discovery");
const statusElement = document.querySelector("#status");
const deviceList = document.querySelector("#device-list");

refreshButton.addEventListener("click", () => {
  void refreshDeviceRegistry("Device list refreshed.");
});

authorizeButton.addEventListener("click", () => {
  void authorizeOutputDevice();
});

discoveryButton.addEventListener("click", () => {
  void grantDiscoveryAccess();
});

if (navigator.mediaDevices?.addEventListener) {
  navigator.mediaDevices.addEventListener("devicechange", debounce(() => {
    void refreshDeviceRegistry("Device change detected.");
  }, 500));
}

void renderStoredDevices();

async function authorizeOutputDevice() {
  if (typeof navigator.mediaDevices?.selectAudioOutput !== "function") {
    setStatus("selectAudioOutput() is unavailable; use discovery access instead.");
    return;
  }

  try {
    await navigator.mediaDevices.selectAudioOutput();
    await refreshDeviceRegistry("Output device authorized.");
  } catch (error) {
    setStatus(`Output authorization failed: ${error.message}`);
  }
}

async function grantDiscoveryAccess() {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    await refreshDeviceRegistry("Device discovery access granted.");
  } catch (error) {
    setStatus(`Device discovery failed: ${error.message}`);
  } finally {
    stream?.getTracks().forEach(track => track.stop());
  }
}

async function refreshDeviceRegistry(message) {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const current = normalizeOutputDevices(devices);
    const { deviceRegistry = [] } = await chrome.storage.local.get("deviceRegistry");
    const merged = mergeDeviceRegistry(filterOutputRegistry(deviceRegistry), current);
    await chrome.storage.local.set({ deviceRegistry: merged });
    renderDevices(merged);
    setStatus(message);
  } catch (error) {
    setStatus(`Device refresh failed: ${error.message}`);
  }
}

async function renderStoredDevices() {
  const { deviceRegistry = [] } = await chrome.storage.local.get("deviceRegistry");
  const outputs = filterOutputRegistry(deviceRegistry);
  if (outputs.length !== deviceRegistry.length) {
    await chrome.storage.local.set({ deviceRegistry: outputs });
  }
  renderDevices(outputs);
}

function renderDevices(devices) {
  deviceList.replaceChildren(
    ...devices.map(device => {
      const item = document.createElement("li");
      const title = document.createElement("div");
      const meta = document.createElement("div");

      title.textContent = device.label;
      meta.className = "meta";
      meta.textContent = [
        device.permitted ? "permitted" : "not currently visible",
        `id: ${device.deviceId || "(system default)"}`,
        device.lastSeenAt ? `last seen: ${new Date(device.lastSeenAt).toLocaleString()}` : ""
      ].filter(Boolean).join(" | ");

      item.append(title, meta);
      return item;
    })
  );
}

function setStatus(message) {
  statusElement.textContent = message;
}

function debounce(callback, delay) {
  let timeoutId;
  return () => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(callback, delay);
  };
}
