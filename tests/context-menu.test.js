import test from "node:test";
import assert from "node:assert/strict";
import { handleBackgroundMessage, runCommand } from "../src/background/route-controller.js";
import { MESSAGE_TYPE } from "../src/shared/constants.js";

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

  assert.deepEqual(calls, ["getContexts", "getMediaStreamId", "createDocument", "ROUTE_START"]);
  assert.equal(globalThis.chrome.runtime.lastMessage.payload.tabId, 7);
  assert.equal(globalThis.chrome.runtime.lastMessage.payload.streamId, "stream-7");
});

test("context menu rejects unsupported urls before capture", async () => {
  const calls = [];
  globalThis.chrome = createChromeMock(calls);

  const module = await import(`../src/background/context-menu.js?test=${Date.now()}-unsupported`);
  await module.rebuildContextMenus();

  await assert.rejects(module.handleContextMenuClick({ menuItemId: "route-device:default" }, {
    id: 8,
    url: "chrome://extensions"
  }), { code: "UNSUPPORTED_URL" });

  assert.equal(calls.includes("getMediaStreamId"), false);
  assert.equal(chrome.badges.get(8), "ERR");
});

test("context menu rebuild removes existing items before recreating ids", async () => {
  const calls = [];
  globalThis.chrome = createChromeMock(calls);

  const module = await import(`../src/background/context-menu.js?test=${Date.now()}-rebuild`);
  await module.rebuildContextMenus();
  await module.rebuildContextMenus();

  const ids = globalThis.chrome.contextMenus.created.map(item => item.id);
  assert.equal(ids.length, new Set(ids).size);
  assert.equal(ids.includes("tab-audio-mixer"), true);
  assert.equal(ids.includes("route-device:default"), true);
});

test("popup and context menu share one capture and ignore stale devices", async () => {
  const calls = [];
  globalThis.chrome = createChromeMock(calls);
  const { rebuildContextMenus, handleContextMenuClick } = await import("../src/background/context-menu.js");
  await chrome.storage.local.set({
    deviceRegistry: [
      { kind: "audiooutput", deviceId: "speaker", permitted: true, label: "Speaker" },
      { kind: "audiooutput", deviceId: "old", permitted: false, label: "Offline" },
      { kind: "audiooutput", deviceId: "default", permitted: true, label: "Alias" }
    ]
  });
  await rebuildContextMenus();
  const choices = chrome.contextMenus.created.filter(item => item.id.startsWith("route-device:"));
  assert.deepEqual(choices.map(item => item.title), ["System default", "Speaker"]);
  const response = await handleBackgroundMessage({
    type: "ROUTE_START", target: "background", requestId: "1",
    payload: { tabId: 7, sinkId: "", streamId: "untrusted" }
  });
  assert.equal(response.ok, true);
  assert.equal(chrome.runtime.lastMessage.payload.streamId, "stream-7");
  await handleContextMenuClick({ menuItemId: choices[1].id }, { id: 7 });
  assert.equal(chrome.runtime.lastMessage.type, "ROUTE_SET_SINK");
  assert.equal(calls.filter(call => call === "getMediaStreamId").length, 1);
  assert.equal(chrome.badges.get(7), "OUT");
  const state = await runCommand(MESSAGE_TYPE.ROUTE_LIST);
  assert.equal(state.lastSelectedSinkId, "speaker");
  assert.equal(state.routes[0].tabTitle, "Music");
  await assert.rejects(runCommand("ROUTE_SET_SINK", { tabId: 7, sinkId: "old" }),
    { code: "SINK_NOT_FOUND" });
  assert.equal(chrome.badges.get(7), "OUT");
});

test("closing a tab without capture never creates an offscreen document", async () => {
  const calls = [];
  globalThis.chrome = createChromeMock(calls);
  const result = await runCommand("ROUTE_STOP", { tabId: 7, reason: "tab-closed" });
  assert.equal(result.alreadyStopped, true);
  assert.deepEqual(calls, ["getContexts"]);
  await assert.rejects(runCommand("ROUTE_SET_SINK", { tabId: 7, sinkId: "" }),
    { code: "ROUTE_NOT_FOUND" });
  assert.equal(calls.includes("getMediaStreamId"), false);
});

test("overlapping starts share a document and only the last stop closes it", async () => {
  const calls = [];
  globalThis.chrome = createChromeMock(calls);
  await Promise.all([7, 9].map(tabId => runCommand("ROUTE_START", { tabId, sinkId: "" })));
  assert.equal(calls.filter(call => call === "createDocument").length, 1);
  await runCommand("ROUTE_STOP", { tabId: 7, reason: "popup" });
  assert.equal(chrome.badges.get(7), "");
  assert.equal(chrome.badges.get(9), "OUT");
  assert.equal(calls.includes("closeDocument"), false);
  await runCommand("ROUTE_STOP", { tabId: 9, reason: "popup" });
  assert.equal(calls.at(-1), "closeDocument");
});

test("startup failure preserves the offscreen error code and releases the idle document", async () => {
  const calls = [];
  globalThis.chrome = createChromeMock(calls);
  const send = chrome.runtime.sendMessage;
  chrome.runtime.sendMessage = async message => message.type === "ROUTE_START"
    ? { ok: false, error: { code: "SINK_NOT_ALLOWED", message: "Denied" } }
    : send.call(chrome.runtime, message);
  const response = await handleBackgroundMessage({
    target: "background", type: "ROUTE_START", requestId: "test", payload: { tabId: 7, sinkId: "" }
  });
  assert.equal(response.error.code, "SINK_NOT_ALLOWED");
  assert.equal(calls.at(-1), "closeDocument");
  assert.equal(chrome.badges.get(7), "ERR");
});

function createChromeMock(calls) {
  const storageData = {};
  const badges = new Map();
  const routes = new Map();
  let open = false;
  return {
    badges,
    tabs: {
      async get(id) {
        return { id, active: true, title: "Music", url: id === 8 ? "chrome://extensions" : "https://example.com" };
      }
    },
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
        return open ? [{}] : [];
      },
      async sendMessage(message) {
        calls.push(message.type);
        this.lastMessage = message;
        if (message.type === "ROUTE_LIST") return { ok: true, data: { routes: [...routes.values()] } };
        const { tabId, sinkId, deviceLabel } = message.payload;
        if (message.type === "ROUTE_STOP") {
          return { ok: true, data: { tabId, alreadyStopped: !routes.delete(tabId) } };
        }
        const data = { tabId, activeSinkId: sinkId, deviceLabel, status: "active" };
        routes.set(tabId, data);
        return { ok: true, data };
      }
    },
    offscreen: {
      async createDocument() {
        calls.push("createDocument");
        open = true;
      },
      async closeDocument() {
        calls.push("closeDocument");
        open = false;
      }
    },
    action: {
      async setBadgeText({ tabId, text }) { badges.set(tabId, text); },
      async setBadgeBackgroundColor() {},
      async setTitle() {}
    }
  };
}
