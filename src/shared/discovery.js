import { MESSAGE_TYPE } from "./constants.js";
import { normalizeOutputDevices } from "./device-utils.js";
import { sendBackgroundRequest } from "./messages.js";

export async function refreshDevices({ requestAccess = false } = {}) {
  let stream;
  let devices;
  try {
    if (requestAccess) {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    }
    devices = normalizeOutputDevices(await navigator.mediaDevices.enumerateDevices());
  } finally {
    // Never wait on storage, offscreen playback or messaging with the mic open.
    stream?.getTracks().forEach(track => track.stop());
  }
  return sendBackgroundRequest(MESSAGE_TYPE.DEVICE_REFRESH, { devices });
}

export function watchDevices(refresh) {
  let timer;
  navigator.mediaDevices?.addEventListener("devicechange", () => {
    clearTimeout(timer);
    timer = setTimeout(refresh, 350);
  });
}
