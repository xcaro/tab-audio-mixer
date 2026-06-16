import { MENU_DEFAULT } from "./constants.js";

export function deviceMenuId(deviceId, existingIds = new Set()) {
  if (deviceId === "") {
    return MENU_DEFAULT;
  }

  const base = `route-device:${shortHash(deviceId)}`;
  if (!existingIds.has(base)) {
    return base;
  }

  let suffix = 2;
  while (existingIds.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}

export function buildDeviceMenuMap(devices) {
  const ids = new Set();
  const entries = devices.map(device => {
    const menuId = deviceMenuId(device.deviceId, ids);
    ids.add(menuId);
    return [menuId, device];
  });
  return new Map(entries);
}

function shortHash(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}
