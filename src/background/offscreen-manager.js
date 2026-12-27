import { MESSAGE_TARGET } from "../shared/constants.js";
import { createRequest } from "../shared/messages.js";
import { RouteError } from "../shared/errors.js";

const documentPath = "src/offscreen/offscreen.html";

export async function isOffscreenDocumentOpen() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [chrome.runtime.getURL(documentPath)]
  });
  return contexts.length > 0;
}

export async function createOffscreenDocument() {
  await chrome.offscreen.createDocument({
    url: documentPath,
    reasons: ["USER_MEDIA"],
    justification: "Play captured tab audio through the selected output devices."
  });
}

export async function sendOffscreenRequest(type, payload = {}) {
  const request = createRequest(MESSAGE_TARGET.OFFSCREEN, type, payload);
  // A newly created document may still be loading its module. Only retry if
  // no listener received the request. Stream IDs are single use.
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await chrome.runtime.sendMessage(request);
      if (!response?.ok) {
        const error = response?.error;
        throw new RouteError(error?.code || "OFFSCREEN_UNAVAILABLE",
          error?.message || "Offscreen document did not respond.", error?.details);
      }
      return response.data;
    } catch (error) {
      if (attempt >= 4 || !error.message.includes("Receiving end does not exist")) throw error;
      await new Promise(resolve => setTimeout(resolve, 50 * (attempt + 1)));
    }
  }
}
