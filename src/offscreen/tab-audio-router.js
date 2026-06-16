import { ROUTE_STATUS } from "../shared/constants.js";
import { normalizeSinkId } from "../shared/device-utils.js";
import { RouteError, normalizeRouteError, serializeError } from "../shared/errors.js";

let nextContextInstanceId = 1;

export class TabAudioRouter {
  constructor(environment = globalThis) {
    this.environment = environment;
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
    return this.#enqueue(tabId, () => this.#setRouteVolume(tabId, volume));
  }

  stopRoute(tabId, reason = "unknown") {
    return this.#enqueue(tabId, () => this.#stopRoute(tabId, reason));
  }

  listRoutes() {
    return [...this.routes.values()].map(route => summarizeRoute(route));
  }

  async handleDeviceRefresh(visibleSinkIds) {
    const summaries = [];
    for (const route of this.routes.values()) {
      if (route.activeSinkId && !visibleSinkIds.includes(route.activeSinkId)) {
        try {
          await route.audioContext.setSinkId("");
          route.activeSinkId = "";
          route.status = ROUTE_STATUS.FALLBACK;
          route.lastError = {
            code: "DEVICE_DISCONNECTED",
            message: "Selected output disappeared; route moved to system default."
          };
        } catch (error) {
          route.status = ROUTE_STATUS.ERROR;
          route.lastError = serializeError(error);
        }
      }
      summaries.push(summarizeRoute(route));
    }
    return summaries;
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
      await audioContext.setSinkId(activeSinkId);

      sourceNode = audioContext.createMediaStreamSource(stream);
      gainNode = audioContext.createGain();
      gainNode.gain.value = 1;
      sourceNode.connect(gainNode);
      gainNode.connect(audioContext.destination);

      if (audioContext.state === "suspended") {
        await audioContext.resume();
      }

      const route = {
        tabId,
        stream,
        audioTrack,
        audioContext,
        sourceNode,
        gainNode,
        volume: 1,
        requestedSinkId: sinkId,
        activeSinkId,
        deviceLabel,
        status: ROUTE_STATUS.ACTIVE,
        startedAt: Date.now(),
        lastError: null,
        contextInstanceId: nextContextInstanceId++
      };

      this.routes.set(tabId, route);
      audioTrack.addEventListener(
        "ended",
        () => {
          void this.stopRoute(tabId, "track-ended");
        },
        { once: true }
      );

      return summarizeRoute(route);
    } catch (error) {
      try {
        sourceNode?.disconnect();
      } catch {}
      try {
        gainNode?.disconnect();
      } catch {}

      stream?.getTracks().forEach(track => track.stop());

      if (audioContext && audioContext.state !== "closed") {
        await audioContext.close().catch(() => {});
      }

      throw normalizeRouteError(error, "STREAM_CONSUME_FAILED");
    }
  }

  async #setRouteSink(tabId, sinkId, deviceLabel = "") {
    const route = this.routes.get(tabId);
    if (!route) {
      throw new RouteError("ROUTE_NOT_FOUND", `No route exists for tab ${tabId}.`);
    }

    const activeSinkId = normalizeSinkId(sinkId);
    await route.audioContext.setSinkId(activeSinkId);
    route.requestedSinkId = sinkId;
    route.activeSinkId = activeSinkId;
    route.deviceLabel = deviceLabel;
    route.status = ROUTE_STATUS.ACTIVE;
    route.lastError = null;

    return summarizeRoute(route);
  }

  async #setRouteVolume(tabId, volume) {
    const route = this.routes.get(tabId);
    if (!route) {
      throw new RouteError("ROUTE_NOT_FOUND", `No route exists for tab ${tabId}.`);
    }

    const normalizedVolume = clampVolume(volume);
    route.gainNode.gain.value = normalizedVolume;
    route.volume = normalizedVolume;
    return summarizeRoute(route);
  }

  async #stopRoute(tabId, reason) {
    const route = this.routes.get(tabId);
    if (!route) {
      return { tabId, status: ROUTE_STATUS.STOPPED, reason, alreadyStopped: true };
    }

    this.routes.delete(tabId);
    route.status = ROUTE_STATUS.STOPPING;

    try {
      route.sourceNode.disconnect();
    } catch {}
    try {
      route.gainNode.disconnect();
    } catch {}

    route.stream.getTracks().forEach(track => track.stop());

    if (route.audioContext.state !== "closed") {
      await route.audioContext.close().catch(() => {});
    }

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
    contextInstanceId: route.contextInstanceId,
    audioContextState: route.audioContext.state
  };
}

function clampVolume(volume) {
  return Math.min(2, Math.max(0, volume));
}
