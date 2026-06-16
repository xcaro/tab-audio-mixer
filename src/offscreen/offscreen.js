import { MESSAGE_TARGET, MESSAGE_TYPE } from "../shared/constants.js";
import {
  createErrorResponse,
  createSuccessResponse,
  validateRequest
} from "../shared/messages.js";
import { TabAudioRouter } from "./tab-audio-router.js";

const router = new TabAudioRouter(globalThis);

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
      return router.startRoute(payload);
    case MESSAGE_TYPE.ROUTE_SET_SINK:
      return router.setRouteSink(payload.tabId, payload.sinkId, payload.deviceLabel);
    case MESSAGE_TYPE.ROUTE_SET_VOLUME:
      return router.setRouteVolume(payload.tabId, payload.volume);
    case MESSAGE_TYPE.ROUTE_STOP:
      return router.stopRoute(payload.tabId, payload.reason);
    case MESSAGE_TYPE.ROUTE_LIST:
      return { routes: router.listRoutes() };
    case MESSAGE_TYPE.DEVICE_REFRESH:
      return { routes: await router.handleDeviceRefresh(payload.visibleSinkIds || []) };
    default:
      throw new Error(`Unsupported message type: ${type}`);
  }
}
