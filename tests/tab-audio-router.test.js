import test from "node:test";
import assert from "node:assert/strict";

import { TabAudioRouter } from "../src/offscreen/tab-audio-router.js";

test("creates independent audio contexts for two tabs", async () => {
  const environment = createRouterEnvironment();
  const router = new TabAudioRouter(environment);

  const routeA = await router.startRoute({
    tabId: 1,
    streamId: "stream-a",
    sinkId: "speaker-a",
    deviceLabel: "Speaker A"
  });
  const routeB = await router.startRoute({
    tabId: 2,
    streamId: "stream-b",
    sinkId: "speaker-b",
    deviceLabel: "Speaker B"
  });

  assert.notEqual(routeA.contextInstanceId, routeB.contextInstanceId);
  assert.equal(environment.contexts.length, 2);
  assert.equal(environment.contexts[0].sinkIds.at(-1), "speaker-a");
  assert.equal(environment.contexts[1].sinkIds.at(-1), "speaker-b");
  assert.equal(environment.contexts[0].sourceNodes[0].connected, true);
  assert.equal(environment.contexts[1].sourceNodes[0].connected, true);
});

test("changes sink for an existing route without creating a new context", async () => {
  const environment = createRouterEnvironment();
  const router = new TabAudioRouter(environment);

  await router.startRoute({ tabId: 1, streamId: "stream-a", sinkId: "speaker-a" });
  const changed = await router.startRoute({ tabId: 1, streamId: "unused", sinkId: "speaker-b" });

  assert.equal(environment.contexts.length, 1);
  assert.equal(changed.activeSinkId, "speaker-b");
  assert.deepEqual(environment.contexts[0].sinkIds, ["speaker-a", "speaker-b"]);
});

test("sets route volume through a dedicated gain node", async () => {
  const environment = createRouterEnvironment();
  const router = new TabAudioRouter(environment);

  await router.startRoute({ tabId: 1, streamId: "stream-a", sinkId: "speaker-a" });
  const changed = await router.setRouteVolume(1, 0.42);

  assert.equal(changed.volume, 0.42);
  assert.equal(environment.contexts[0].gainNodes[0].gain.value, 0.42);
});

test("clamps route volume", async () => {
  const environment = createRouterEnvironment();
  const router = new TabAudioRouter(environment);

  await router.startRoute({ tabId: 1, streamId: "stream-a", sinkId: "speaker-a" });
  const changed = await router.setRouteVolume(1, 2);

  assert.equal(changed.volume, 2);
  assert.equal(environment.contexts[0].gainNodes[0].gain.value, 2);
});

test("clamps route volume above boost limit", async () => {
  const environment = createRouterEnvironment();
  const router = new TabAudioRouter(environment);

  await router.startRoute({ tabId: 1, streamId: "stream-a", sinkId: "speaker-a" });
  const changed = await router.setRouteVolume(1, 4);

  assert.equal(changed.volume, 2);
  assert.equal(environment.contexts[0].gainNodes[0].gain.value, 2);
});

test("stops a route idempotently and releases resources", async () => {
  const environment = createRouterEnvironment();
  const router = new TabAudioRouter(environment);

  await router.startRoute({ tabId: 1, streamId: "stream-a", sinkId: "default" });
  const stopped = await router.stopRoute(1, "test");
  const stoppedAgain = await router.stopRoute(1, "test");

  assert.equal(stopped.alreadyStopped, false);
  assert.equal(stoppedAgain.alreadyStopped, true);
  assert.equal(environment.contexts[0].closed, true);
  assert.equal(environment.streams[0].tracks[0].stopped, true);
  assert.equal(environment.contexts[0].sourceNodes[0].connected, false);
  assert.equal(environment.contexts[0].sinkIds[0], "");
});

test("falls back to system default when active device disappears", async () => {
  const environment = createRouterEnvironment();
  const router = new TabAudioRouter(environment);

  await router.startRoute({ tabId: 1, streamId: "stream-a", sinkId: "speaker-a" });
  const [summary] = await router.handleDeviceRefresh(["speaker-b"]);

  assert.equal(summary.status, "fallback");
  assert.equal(summary.activeSinkId, "");
  assert.equal(environment.contexts[0].sinkIds.at(-1), "");
});

function createRouterEnvironment() {
  const environment = {
    streams: [],
    contexts: [],
    navigator: {
      mediaDevices: {
        async getUserMedia(constraints) {
          const stream = new FakeMediaStream(constraints.audio.mandatory.chromeMediaSourceId);
          environment.streams.push(stream);
          return stream;
        }
      }
    },
    AudioContext: class FakeAudioContext {
      constructor() {
        this.state = "running";
        this.destination = {};
        this.sinkIds = [];
        this.sourceNodes = [];
        this.gainNodes = [];
        environment.contexts.push(this);
      }

      async setSinkId(sinkId) {
        this.sinkIds.push(sinkId);
      }

      createMediaStreamSource() {
        const node = new FakeSourceNode();
        this.sourceNodes.push(node);
        return node;
      }

      createGain() {
        const node = new FakeGainNode();
        this.gainNodes.push(node);
        return node;
      }

      async resume() {
        this.state = "running";
      }

      async close() {
        this.state = "closed";
        this.closed = true;
      }
    }
  };

  return environment;
}

class FakeMediaStream {
  constructor(id) {
    this.id = id;
    this.tracks = [new FakeTrack()];
  }

  getAudioTracks() {
    return this.tracks;
  }

  getTracks() {
    return this.tracks;
  }
}

class FakeTrack {
  constructor() {
    this.stopped = false;
    this.listeners = new Map();
  }

  addEventListener(type, listener) {
    this.listeners.set(type, listener);
  }

  stop() {
    this.stopped = true;
  }
}

class FakeSourceNode {
  connect(destination) {
    this.connected = true;
    this.destination = destination;
  }

  disconnect() {
    this.connected = false;
  }
}

class FakeGainNode {
  constructor() {
    this.gain = { value: 1 };
  }

  connect(destination) {
    this.connected = true;
    this.destination = destination;
  }

  disconnect() {
    this.connected = false;
  }
}
