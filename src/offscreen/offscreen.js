import { MESSAGE_TARGET, MESSAGE_TYPE } from "../shared/constants.js";
import {
  createErrorResponse,
  createSuccessResponse,
  sendBackgroundRequest,
  validateRequest
} from "../shared/messages.js";
import { refreshDevices, watchDevices } from "../shared/discovery.js";
import { TabAudioMixer } from "./tab-audio-mixer.js";

const mixer = new TabAudioMixer(globalThis, tabId => {
  void sendBackgroundRequest(MESSAGE_TYPE.ROUTE_ENDED, { tabId }).catch(console.warn);
});

watchDevices(() => {
  void refreshDevices().catch(console.warn);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.target !== MESSAGE_TARGET.OFFSCREEN) {
    return false;
  }
  void handleMessage(message).then(sendResponse);
  return true;
});

async function handleMessage(message) {
  try {
    const request = validateRequest(message, MESSAGE_TARGET.OFFSCREEN);
    const data = await routeRequest(request.type, request.payload);
    return createSuccessResponse(request.requestId, data);
  } catch (error) {
    return createErrorResponse(message?.requestId || "", error);
  }
}

async function routeRequest(type, payload) {
  switch (type) {
    case MESSAGE_TYPE.ROUTE_START:
      return mixer.startRoute(payload);
    case MESSAGE_TYPE.ROUTE_SET_SINK:
      return mixer.setRouteSink(payload.tabId, payload.sinkId, payload.deviceLabel);
    case MESSAGE_TYPE.ROUTE_SET_VOLUME:
      return mixer.setRouteVolume(payload.tabId, payload.volume);
    case MESSAGE_TYPE.ROUTE_SET_MUTED:
      return mixer.setRouteMuted(payload.tabId, payload.muted);
    case MESSAGE_TYPE.ROUTE_STOP:
      return mixer.stopRoute(payload.tabId, payload.reason);
    case MESSAGE_TYPE.ROUTE_LIST:
      return { routes: mixer.listRoutes() };
    case MESSAGE_TYPE.DEVICE_REFRESH:
      return { routes: await mixer.handleDeviceRefresh(payload.visibleSinkIds) };
    default:
      throw new Error(`Unsupported message type: ${type}`);
  }
}
