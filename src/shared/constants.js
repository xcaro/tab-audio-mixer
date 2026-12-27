export const MENU_ROOT = "tab-audio-mixer";
export const MENU_DEFAULT = "route-device:default";
export const MENU_STOP = "route-stop";
export const MENU_MANAGE = "route-manage-devices";

export const MESSAGE_TARGET = {
  BACKGROUND: "background",
  OFFSCREEN: "offscreen",
  POPUP: "popup"
};

export const MESSAGE_TYPE = {
  ROUTE_START: "ROUTE_START",
  ROUTE_SET_SINK: "ROUTE_SET_SINK",
  ROUTE_SET_VOLUME: "ROUTE_SET_VOLUME",
  ROUTE_SET_MUTED: "ROUTE_SET_MUTED",
  ROUTE_STOP: "ROUTE_STOP",
  ROUTE_LIST: "ROUTE_LIST",
  ROUTE_ENDED: "ROUTE_ENDED",
  ROUTES_CHANGED: "ROUTES_CHANGED",
  DEVICE_REFRESH: "DEVICE_REFRESH"
};

export const ROUTE_STATUS = {
  STARTING: "starting",
  ACTIVE: "active",
  FALLBACK: "fallback",
  STOPPING: "stopping",
  STOPPED: "stopped",
  ERROR: "error"
};

export const DEFAULT_DEVICE = {
  kind: "audiooutput",
  deviceId: "",
  label: "System default",
  groupId: "",
  permitted: true
};
