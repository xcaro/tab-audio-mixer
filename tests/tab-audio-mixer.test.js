import test from "node:test";
import assert from "node:assert/strict";

import { TabAudioMixer } from "../src/offscreen/tab-audio-mixer.js";

test("creates independent audio contexts for two tabs", async () => {
  const environment = createMixerEnvironment();
  const mixer = new TabAudioMixer(environment);

  const routeA = await mixer.startRoute({
    tabId: 1,
    streamId: "stream-a",
    sinkId: "speaker-a",
    deviceLabel: "Speaker A"
  });
  const routeB = await mixer.startRoute({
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
  const environment = createMixerEnvironment();
  const mixer = new TabAudioMixer(environment);

  await mixer.startRoute({ tabId: 1, streamId: "stream-a", sinkId: "speaker-a" });
  const changed = await mixer.startRoute({ tabId: 1, streamId: "unused", sinkId: "speaker-b" });

  assert.equal(environment.contexts.length, 1);
  assert.equal(changed.activeSinkId, "speaker-b");
  assert.deepEqual(environment.contexts[0].sinkIds, ["speaker-a", "speaker-b"]);
});

test("sets route volume through a dedicated gain node", async () => {
  const environment = createMixerEnvironment();
  const mixer = new TabAudioMixer(environment);

  await mixer.startRoute({ tabId: 1, streamId: "stream-a", sinkId: "speaker-a" });
  const changed = await mixer.setRouteVolume(1, 0.42);

  assert.equal(changed.volume, 0.42);
  assert.equal(environment.contexts[0].gainNodes[0].gain.value, 0.42);
});

test("clamps route volume", async () => {
  const environment = createMixerEnvironment();
  const mixer = new TabAudioMixer(environment);

  await mixer.startRoute({ tabId: 1, streamId: "stream-a", sinkId: "speaker-a" });
  const changed = await mixer.setRouteVolume(1, 2);

  assert.equal(changed.volume, 2);
  assert.equal(environment.contexts[0].gainNodes[0].gain.value, 2);
});

test("clamps route volume above boost limit", async () => {
  const environment = createMixerEnvironment();
  const mixer = new TabAudioMixer(environment);

  await mixer.startRoute({ tabId: 1, streamId: "stream-a", sinkId: "speaker-a" });
  const changed = await mixer.setRouteVolume(1, 4);

  assert.equal(changed.volume, 2);
  assert.equal(environment.contexts[0].gainNodes[0].gain.value, 2);
});

test("stops a route idempotently and releases resources", async () => {
  const environment = createMixerEnvironment();
  const mixer = new TabAudioMixer(environment);

  await mixer.startRoute({ tabId: 1, streamId: "stream-a", sinkId: "default" });
  const stopped = await mixer.stopRoute(1, "test");
  const stoppedAgain = await mixer.stopRoute(1, "test");

  assert.equal(stopped.alreadyStopped, false);
  assert.equal(stoppedAgain.alreadyStopped, true);
  assert.equal(environment.contexts[0].closed, true);
  assert.equal(environment.streams[0].tracks[0].stopped, true);
  assert.equal(environment.contexts[0].sourceNodes[0].connected, false);
  assert.equal(environment.contexts[0].sinkIds[0], "");
});

test("falls back to system default when active device disappears", async () => {
  const environment = createMixerEnvironment();
  const mixer = new TabAudioMixer(environment);

  await mixer.startRoute({ tabId: 1, streamId: "stream-a", sinkId: "speaker-a" });
  const [summary] = await mixer.handleDeviceRefresh(["speaker-b"]);

  assert.equal(summary.status, "fallback");
  assert.equal(summary.activeSinkId, "");
  assert.equal(environment.contexts[0].sinkIds.at(-1), "");
});

test("muting and fallback preserve the same gain and context until unmute", async () => {
  const environment = createMixerEnvironment();
  const mixer = new TabAudioMixer(environment);
  const start = await mixer.startRoute({ tabId: 1, streamId: "a", sinkId: "speaker" });
  await mixer.setRouteVolume(1, 1.45);
  await mixer.setRouteMuted(1, true);
  const gain = environment.contexts[0].gainNodes[0].gain;
  assert.equal(gain.value, 0);
  const [fallback] = await mixer.handleDeviceRefresh([]);
  assert.equal(fallback.muted, true);
  assert.equal(fallback.requestedSinkId, "speaker");
  const [reconnected] = await mixer.handleDeviceRefresh(["speaker"]);
  assert.equal(reconnected.activeSinkId, "");
  const changed = await mixer.setRouteSink(1, "speaker");
  assert.equal(changed.contextInstanceId, start.contextInstanceId);
  assert.equal(changed.lastError, null);
  assert.equal(changed.status, "active");
  await mixer.setRouteMuted(1, false);
  assert.equal(gain.value, 1.45);
  await mixer.setRouteMuted(1, true);
  assert.equal((await mixer.setRouteVolume(1, 0.5)).muted, false);
  assert.equal(gain.value, 0.5);
});

test("failed sink change leaves the previous route intact and unlocks the tab", async () => {
  const environment = createMixerEnvironment();
  const mixer = new TabAudioMixer(environment);
  const start = await mixer.startRoute({ tabId: 2, streamId: "a", sinkId: "speaker" });
  environment.contexts[0].setSinkId = async () => { throw new DOMException("Gone", "NotFoundError"); };
  await assert.rejects(mixer.setRouteSink(2, "missing"), /Gone/);
  assert.deepEqual(mixer.listRoutes(), [start]);
  const [error] = await mixer.handleDeviceRefresh([]);
  assert.equal(error.status, "error");
  assert.equal(error.lastError.code, "SINK_NOT_FOUND");
  await mixer.stopRoute(2);
  assert.equal(environment.contexts[0].closed, true);
});

test("device refresh waits for the current switch before deciding to fall back", async () => {
  const environment = createMixerEnvironment();
  const mixer = new TabAudioMixer(environment);
  await mixer.startRoute({ tabId: 1, streamId: "a", sinkId: "speaker" });
  await Promise.all([mixer.setRouteSink(1, "headset"), mixer.handleDeviceRefresh(["headset"])]);
  assert.equal(mixer.listRoutes()[0].activeSinkId, "headset");
  assert.deepEqual(environment.contexts[0].sinkIds, ["speaker", "headset"]);
});

test("late ended events cannot stop a replacement route", async () => {
  const environment = createMixerEnvironment();
  const ended = [];
  const mixer = new TabAudioMixer(environment, id => ended.push(id));
  await mixer.startRoute({ tabId: 1, streamId: "a", sinkId: "" });
  await mixer.stopRoute(1);
  await mixer.startRoute({ tabId: 1, streamId: "b", sinkId: "" });
  environment.streams[0].tracks[0].listeners.get("ended")();
  await mixer.setRouteVolume(1, 1);
  assert.deepEqual(ended, []);
  environment.streams[1].tracks[0].listeners.get("ended")();
  assert.equal((await mixer.stopRoute(1)).alreadyStopped, true);
  assert.deepEqual(ended, [1]);
  assert.equal(environment.contexts[1].closed, true);
});

test("a rejected initial output releases capture and context", async () => {
  const environment = createMixerEnvironment();
  environment.AudioContext.prototype.setSinkId = async () => {
    throw new DOMException("Permission denied", "NotAllowedError");
  };
  const mixer = new TabAudioMixer(environment);
  await assert.rejects(mixer.startRoute({ tabId: 1, streamId: "a", sinkId: "x" }),
    { code: "SINK_NOT_ALLOWED" });
  assert.deepEqual(mixer.listRoutes(), []);
  assert.equal(environment.streams[0].tracks[0].stopped, true);
  assert.equal(environment.contexts[0].closed, true);
});

function createMixerEnvironment() {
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
    this.gain = {
      value: 1,
      setTargetAtTime(value) { this.value = value; }
    };
  }

  connect(destination) {
    this.connected = true;
    this.destination = destination;
  }

  disconnect() {
    this.connected = false;
  }
}
