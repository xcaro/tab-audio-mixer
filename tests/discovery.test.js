import test from "node:test";
import assert from "node:assert/strict";
import { refreshDevices } from "../src/shared/discovery.js";

function mockDiscovery(t) {
  const events = [];
  const mediaDevices = {
    async getUserMedia({ audio, video }) {
      assert.equal(audio, true);
      assert.equal(video, false);
      events.push("capture");
      return { getTracks: () => [{ stop() { events.push("stop"); } }] };
    },
    async enumerateDevices() {
      events.push("enumerate");
      return [
        { kind: "audioinput", deviceId: "mic", label: "Personal mic" },
        { kind: "audiooutput", deviceId: "headset", label: "Headset" }
      ];
    }
  };
  const originals = ["navigator", "chrome"].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  t.after(() => {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  Object.defineProperty(globalThis, "navigator", { value: { mediaDevices }, configurable: true });
  globalThis.chrome = {
    runtime: {
      async sendMessage(message) {
        events.push("message");
        assert.equal(message.type, "DEVICE_REFRESH");
        return { ok: true, data: message.payload };
      }
    }
  };
  return { mediaDevices, events };
}

test("automatic refresh never opens the mic and never shares input device details", async t => {
  const { events } = mockDiscovery(t);
  const { devices } = await refreshDevices();
  assert.deepEqual(events, ["enumerate", "message"]);
  assert.deepEqual(devices.map(device => device.deviceId), ["", "headset"]);
});

test("explicit discovery releases microphone tracks before sending the device list", async t => {
  const { events } = mockDiscovery(t);
  await refreshDevices({ requestAccess: true });
  assert.deepEqual(events, ["capture", "enumerate", "stop", "message"]);
});

test("failed enumeration stops the mic and does not report disconnection", async t => {
  const { mediaDevices, events } = mockDiscovery(t);
  mediaDevices.enumerateDevices = async () => { throw new Error("unavailable"); };
  await assert.rejects(refreshDevices({ requestAccess: true }), /unavailable/);
  assert.deepEqual(events, ["capture", "stop"]);
});
