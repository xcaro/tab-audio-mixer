import { DEFAULT_DEVICE } from "./constants.js";

export function normalizeSinkId(sinkId) {
  return sinkId === "default" || sinkId == null ? "" : sinkId;
}

export function normalizeOutputDevices(devices, now = Date.now()) {
  const outputs = [{ ...DEFAULT_DEVICE, lastSeenAt: now }];
  for (const device of filterOutputRegistry(devices)) {
    if (!device.deviceId) continue;
    outputs.push({
      kind: "audiooutput",
      deviceId: device.deviceId,
      label: device.label || `Output device ${outputs.length}`,
      permitted: Boolean(device.label),
      lastSeenAt: now
    });
  }
  return outputs;
}

export function mergeDeviceRegistry(previous, current) {
  const known = new Map(filterOutputRegistry(previous).map(device => [device.deviceId, device]));
  const outputs = current.map(device => {
    const old = known.get(device.deviceId);
    known.delete(device.deviceId);
    return !device.permitted && old ? { ...old, permitted: false } : device;
  });
  for (const device of known.values()) {
    if (device.deviceId) outputs.push({ ...device, permitted: false });
  }
  return outputs;
}

// Also clean up legacy registries containing Chrome's "default" alias and duplicate IDs.
export function filterOutputRegistry(devices) {
  const seen = new Set();
  return devices.filter(device => {
    if (!device || typeof device.deviceId !== "string" || device.deviceId === "default" ||
        (device.kind !== "audiooutput" && !(device.deviceId === "" && !device.kind)) ||
        seen.has(device.deviceId)) {
      return false;
    }
    seen.add(device.deviceId);
    return true;
  });
}

export function availableOutputs(registry) {
  return [DEFAULT_DEVICE, ...filterOutputRegistry(registry).filter(device =>
    device.deviceId && device.permitted
  )];
}

export function isRoutableUrl(url) {
  let page;
  try {
    page = new URL(url);
  } catch {
    return false;
  }
  const { protocol, hostname, pathname } = page;
  return (protocol === "http:" || protocol === "https:") &&
    hostname !== "chromewebstore.google.com" &&
    !(hostname === "chrome.google.com" && pathname.startsWith("/webstore"));
}
