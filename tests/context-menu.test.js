import test from "node:test";
import assert from "node:assert/strict";

test("context menu obtains stream id before creating offscreen document", async () => {
  const calls = [];
  globalThis.chrome = createChromeMock(calls);

  const module = await import(`../src/background/context-menu.js?test=${Date.now()}`);
  await globalThis.chrome.storage.local.set({
    deviceRegistry: [{
      kind: "audiooutput",
      deviceId: "speaker-a",
      label: "Speaker A",
      permitted: true
    }]
  });
  await module.rebuildContextMenus();

  const deviceMenuId = globalThis.chrome.contextMenus.created.find(item =>
    item.title === "Speaker A"
  ).id;

  await module.handleContextMenuClick({ menuItemId: deviceMenuId }, {
    id: 7,
    url: "https://example.com/watch"
  });

  assert.deepEqual(calls.slice(0, 2), ["getMediaStreamId", "getContexts"]);
  assert.equal(globalThis.chrome.runtime.lastMessage.payload.tabId, 7);
  assert.equal(globalThis.chrome.runtime.lastMessage.payload.streamId, "stream-7");
});

test("context menu rejects unsupported urls before capture", async () => {
  const calls = [];
  globalThis.chrome = createChromeMock(calls);

  const module = await import(`../src/background/context-menu.js?test=${Date.now()}-unsupported`);
  await module.rebuildContextMenus();

  await module.handleContextMenuClick({ menuItemId: "route-device:default" }, {
    id: 8,
    url: "chrome://extensions"
  });

  assert.equal(calls.includes("getMediaStreamId"), false);
});

test("context menu rebuild removes existing items before recreating ids", async () => {
  const calls = [];
  globalThis.chrome = createChromeMock(calls);

  const module = await import(`../src/background/context-menu.js?test=${Date.now()}-rebuild`);
  await module.rebuildContextMenus();
  await module.rebuildContextMenus();

  const ids = globalThis.chrome.contextMenus.created.map(item => item.id);
  assert.equal(ids.length, new Set(ids).size);
  assert.equal(ids.includes("tab-audio-router"), true);
  assert.equal(ids.includes("route-device:default"), true);
});

function createChromeMock(calls) {
  const storageData = {};
  return {
    contextMenus: {
      created: [],
      removeAll(callback) {
        this.created = [];
        globalThis.chrome.runtime.lastError = null;
        setTimeout(callback, 0);
      },
      create(item, callback) {
        if (this.created.some(existing => existing.id === item.id)) {
          globalThis.chrome.runtime.lastError = { message: `Cannot create item with duplicate id ${item.id}` };
          setTimeout(callback, 0);
          return;
        }
        this.created.push(item);
        globalThis.chrome.runtime.lastError = null;
        setTimeout(callback, 0);
      }
    },
    storage: {
      local: {
        async get(key) {
          if (typeof key === "string") {
            return { [key]: storageData[key] };
          }
          return storageData;
        },
        async set(values) {
          Object.assign(storageData, values);
        }
      }
    },
    tabCapture: {
      async getMediaStreamId({ targetTabId }) {
        calls.push("getMediaStreamId");
        return `stream-${targetTabId}`;
      }
    },
    runtime: {
      lastMessage: null,
      getURL(path) {
        return `chrome-extension://id/${path}`;
      },
      async getContexts() {
        calls.push("getContexts");
        return [];
      },
      async sendMessage(message) {
        calls.push("sendMessage");
        this.lastMessage = message;
        return {
          ok: true,
          data: {
            tabId: message.payload.tabId,
            activeSinkId: message.payload.sinkId,
            deviceLabel: message.payload.deviceLabel,
            status: "active"
          }
        };
      }
    },
    offscreen: {
      async createDocument() {
        calls.push("createDocument");
      }
    },
    action: {
      async setBadgeText() {},
      async setBadgeBackgroundColor() {},
      async setTitle() {}
    }
  };
}
