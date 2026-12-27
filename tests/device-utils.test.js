import test from "node:test";
import assert from "node:assert/strict";

import { filterOutputRegistry, isRoutableUrl, mergeDeviceRegistry, normalizeOutputDevices, normalizeSinkId } from "../src/shared/device-utils.js";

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

test("Chrome default aliases and duplicates never become additional output choices", () => {
  const normalized = normalizeOutputDevices([
    { kind: "audiooutput", deviceId: "default", label: "Default - Speaker" },
    { kind: "audiooutput", deviceId: "", label: "" },
    { kind: "audiooutput", deviceId: "a", label: "Speaker" },
    { kind: "audiooutput", deviceId: "a", label: "Duplicate" }
  ]);
  assert.deepEqual(normalized.map(device => device.deviceId), ["", "a"]);
});

test("hidden devices retain their last known label and become unavailable", () => {
  const device = { kind: "audiooutput", deviceId: "a", label: "Headphones" };
  const previous = normalizeOutputDevices([device], 10);
  const current = normalizeOutputDevices([{ ...device, label: "" }], 25);
  const merged = mergeDeviceRegistry(previous, current);
  assert.equal(merged[1].label, "Headphones");
  assert.equal(merged[1].lastSeenAt, 10);
  assert.equal(merged[1].permitted, false);
});

test("only normal web pages can start capture", () => {
  for (const url of [undefined, "about:blank", "chrome://extensions", "file:///index.html",
    "https://chromewebstore.google.com/detail/example", "https://chrome.google.com/webstore/detail/foo"]) {
    assert.equal(isRoutableUrl(url), false);
  }
  assert.equal(isRoutableUrl("http://localhost:8000"), true);
  assert.equal(isRoutableUrl("https://example.org"), true);
});
