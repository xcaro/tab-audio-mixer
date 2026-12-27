import { ROUTE_STATUS } from "../shared/constants.js";
import { normalizeSinkId } from "../shared/device-utils.js";
import { RouteError, normalizeRouteError, serializeError } from "../shared/errors.js";

let nextContextInstanceId = 1;

export class TabAudioMixer {
  constructor(environment = globalThis, onTrackEnded = () => {}) {
    this.environment = environment;
    this.onTrackEnded = onTrackEnded;
    this.routes = new Map();
    this.locks = new Map();
  }

  startRoute(payload) {
    return this.#enqueue(payload.tabId, () => this.#startRoute(payload));
  }

  setRouteSink(tabId, sinkId, deviceLabel = "") {
    return this.#enqueue(tabId, () => this.#setRouteSink(tabId, sinkId, deviceLabel));
  }

  setRouteVolume(tabId, volume) {
    return this.#enqueue(tabId, () => this.#updateGain(tabId, { volume: clampVolume(volume), muted: false }));
  }

  setRouteMuted(tabId, muted) {
    return this.#enqueue(tabId, () => this.#updateGain(tabId, { muted }));
  }

  stopRoute(tabId, reason = "unknown") {
    return this.#enqueue(tabId, () => this.#stopRoute(tabId, reason));
  }

  listRoutes() {
    return [...this.routes.values()].map(route => summarizeRoute(route));
  }

  async handleDeviceRefresh(visibleSinkIds) {
    await Promise.all([...this.routes.values()].map(route => this.#enqueue(route.tabId, async () => {
      if (this.routes.get(route.tabId) !== route) return;
      if (route.activeSinkId && !visibleSinkIds.includes(route.activeSinkId)) {
        try {
          await switchOutput(route.audioContext, "");
          route.activeSinkId = "";
          route.status = ROUTE_STATUS.FALLBACK;
          route.lastError = {
            code: "DEVICE_DISCONNECTED",
            message: "Selected output disappeared. Using system default."
          };
        } catch (error) {
          route.status = ROUTE_STATUS.ERROR;
          route.lastError = serializeError(error);
        }
      }
    })));
    return this.listRoutes();
  }

  async #startRoute({ tabId, streamId, sinkId, deviceLabel = "" }) {
    const existing = this.routes.get(tabId);
    if (existing) {
      return this.#setRouteSink(tabId, sinkId, deviceLabel);
    }

    let stream;
    let audioContext;
    let sourceNode;
    let gainNode;

    try {
      stream = await this.environment.navigator.mediaDevices.getUserMedia({
        audio: {
          mandatory: {
            chromeMediaSource: "tab",
            chromeMediaSourceId: streamId
          }
        },
        video: false
      });

      const audioTrack = stream.getAudioTracks()[0];
      if (!audioTrack) {
        throw new RouteError("NO_AUDIO_TRACK", "Captured stream has no audio track.");
      }

      const AudioContextCtor =
        this.environment.AudioContext || this.environment.webkitAudioContext;
      if (!AudioContextCtor) {
        throw new RouteError("AUDIO_CONTEXT_FAILED", "AudioContext is not available.");
      }

      audioContext = new AudioContextCtor({ latencyHint: "interactive" });
      if (typeof audioContext.setSinkId !== "function") {
        throw new RouteError(
          "SET_SINK_ID_UNSUPPORTED",
          "AudioContext.setSinkId() is not available."
        );
      }

      const activeSinkId = normalizeSinkId(sinkId);
      await switchOutput(audioContext, activeSinkId);

      sourceNode = audioContext.createMediaStreamSource(stream);
      gainNode = audioContext.createGain();
      gainNode.gain.value = 1;
      sourceNode.connect(gainNode);
      gainNode.connect(audioContext.destination);

      if (audioTrack.readyState === "ended") {
        throw new RouteError("CAPTURE_FAILED", "Capture ended during setup.");
      }

      const route = {
        tabId,
        stream,
        audioTrack,
        audioContext,
        sourceNode,
        gainNode,
        volume: 1,
        muted: false,
        requestedSinkId: sinkId,
        activeSinkId,
        deviceLabel,
        status: ROUTE_STATUS.ACTIVE,
        startedAt: Date.now(),
        lastError: null,
        contextInstanceId: nextContextInstanceId++
      };

      audioTrack.addEventListener(
        "ended",
        () => {
          void this.#enqueue(tabId, async () => {
            if (this.routes.get(tabId) !== route) return;
            await this.#stopRoute(tabId, "track-ended");
            this.onTrackEnded(tabId);
          });
        },
        { once: true }
      );
      this.routes.set(tabId, route);
      return summarizeRoute(route);
    } catch (error) {
      await releaseAudio({ sourceNode, gainNode, stream, audioContext });
      if (!stream) throw new RouteError("CAPTURE_FAILED", error.message);
      throw normalizeRouteError(error, "STREAM_CONSUME_FAILED");
    }
  }

  async #setRouteSink(tabId, sinkId, deviceLabel = "") {
    const route = this.routes.get(tabId);
    if (!route) {
      throw new RouteError("ROUTE_NOT_FOUND", `No route exists for tab ${tabId}.`);
    }

    const activeSinkId = normalizeSinkId(sinkId);
    await switchOutput(route.audioContext, activeSinkId);
    route.requestedSinkId = sinkId;
    route.activeSinkId = activeSinkId;
    route.deviceLabel = deviceLabel;
    route.status = ROUTE_STATUS.ACTIVE;
    route.lastError = null;

    return summarizeRoute(route);
  }

  #updateGain(tabId, changes) {
    const route = this.routes.get(tabId);
    if (!route) {
      throw new RouteError("ROUTE_NOT_FOUND", `No route exists for tab ${tabId}.`);
    }

    const { muted, volume = route.volume } = changes;
    const gain = route.gainNode.gain;
    gain.setTargetAtTime(muted ? 0 : volume, route.audioContext.currentTime, 0.008);
    route.volume = volume;
    route.muted = muted;
    return summarizeRoute(route);
  }

  async #stopRoute(tabId, reason) {
    const route = this.routes.get(tabId);
    if (!route) {
      return { tabId, status: ROUTE_STATUS.STOPPED, reason, alreadyStopped: true };
    }

    this.routes.delete(tabId);
    route.status = ROUTE_STATUS.STOPPING;

    await releaseAudio(route);

    route.status = ROUTE_STATUS.STOPPED;
    return { tabId, status: ROUTE_STATUS.STOPPED, reason, alreadyStopped: false };
  }

  #enqueue(tabId, operation) {
    const previous = this.locks.get(tabId) || Promise.resolve();
    const next = previous.then(operation, operation).finally(() => {
      if (this.locks.get(tabId) === next) {
        this.locks.delete(tabId);
      }
    });
    this.locks.set(tabId, next);
    return next;
  }
}

export function summarizeRoute(route) {
  return {
    tabId: route.tabId,
    requestedSinkId: route.requestedSinkId,
    activeSinkId: route.activeSinkId,
    deviceLabel: route.deviceLabel,
    status: route.status,
    startedAt: route.startedAt,
    lastError: route.lastError,
    volume: route.volume,
    muted: route.muted,
    contextInstanceId: route.contextInstanceId,
    audioContextState: route.audioContext.state
  };
}

async function switchOutput(context, sinkId) {
  await context.setSinkId(sinkId);
  if (context.state === "suspended") await context.resume();
}

async function releaseAudio({ sourceNode, gainNode, stream, audioContext }) {
  for (const node of [sourceNode, gainNode]) {
    try {
      node?.disconnect();
    } catch {}
  }
  stream?.getTracks().forEach(track => track.stop());
  if (audioContext && audioContext.state !== "closed") {
    await audioContext.close().catch(() => {});
  }
}

function clampVolume(volume) {
  return Math.min(2, Math.max(0, volume));
}
