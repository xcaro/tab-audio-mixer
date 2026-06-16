import { DEFAULT_DEVICE } from "./constants.js";

export function normalizeSinkId(sinkId) {
  return sinkId === "default" || sinkId == null ? "" : sinkId;
}

export function fallbackDeviceLabel(device, index) {
  if (device.deviceId === "") {
    return DEFAULT_DEVICE.label;
  }
  return device.label || `Output device ${index + 1}`;
}

export function normalizeOutputDevices(devices, now = Date.now()) {
  const outputs = devices
    .filter(device => device.kind === "audiooutput")
    .map((device, index) => ({
      kind: "audiooutput",
      deviceId: device.deviceId,
      groupId: device.groupId || "",
      label: fallbackDeviceLabel(device, index),
      permitted: Boolean(device.label),
      lastSeenAt: now
    }));

  return [
    { ...DEFAULT_DEVICE, lastSeenAt: now },
    ...outputs.filter(device => device.deviceId !== "")
  ];
}

export function mergeDeviceRegistry(previous, current) {
  const currentIds = new Set(current.map(device => device.deviceId));
  const stale = previous
    .filter(device =>
      device.kind === "audiooutput" &&
      !currentIds.has(device.deviceId) &&
      device.deviceId !== ""
    )
    .map(device => ({ ...device, permitted: false }));

  return [...current, ...stale];
}

export function filterOutputRegistry(devices) {
  return devices.filter(device =>
    device.deviceId === "" || device.kind === "audiooutput"
  );
}
