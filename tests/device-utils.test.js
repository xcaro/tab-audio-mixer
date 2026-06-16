import test from "node:test";
import assert from "node:assert/strict";

import { filterOutputRegistry, mergeDeviceRegistry, normalizeOutputDevices, normalizeSinkId } from "../src/shared/device-utils.js";

test("normalizes system default and audio outputs only", () => {
  const devices = normalizeOutputDevices([
    { kind: "audioinput", deviceId: "mic", groupId: "g1", label: "Mic" },
    { kind: "audiooutput", deviceId: "speaker", groupId: "g2", label: "Speakers" },
    { kind: "audiooutput", deviceId: "hidden", groupId: "g3", label: "" }
  ], 1000);

  assert.equal(devices.length, 3);
  assert.equal(devices[0].deviceId, "");
  assert.equal(devices[0].label, "System default");
  assert.equal(devices[1].label, "Speakers");
  assert.equal(devices[2].label, "Output device 2");
  assert.equal(devices[2].permitted, false);
});

test("marks missing devices stale when merging registry", () => {
  const merged = mergeDeviceRegistry(
    [{ kind: "audiooutput", deviceId: "old", label: "Old", permitted: true }],
    [{ deviceId: "", label: "System default", permitted: true }]
  );

  assert.equal(merged[1].deviceId, "old");
  assert.equal(merged[1].permitted, false);
});

test("does not preserve stale microphone entries", () => {
  const merged = mergeDeviceRegistry(
    [{ kind: "audioinput", deviceId: "mic", label: "Mic", permitted: true }],
    [{ kind: "audiooutput", deviceId: "", label: "System default", permitted: true }]
  );

  assert.equal(merged.length, 1);
  assert.equal(merged[0].deviceId, "");
});

test("filters stored registry to output devices only", () => {
  const filtered = filterOutputRegistry([
    { kind: "audioinput", deviceId: "mic", label: "Mic" },
    { kind: "audiooutput", deviceId: "speaker", label: "Speaker" },
    { deviceId: "", label: "System default" }
  ]);

  assert.deepEqual(filtered.map(device => device.deviceId), ["speaker", ""]);
});

test("normalizes default sink id to empty string", () => {
  assert.equal(normalizeSinkId("default"), "");
  assert.equal(normalizeSinkId(null), "");
  assert.equal(normalizeSinkId("speaker"), "speaker");
});
