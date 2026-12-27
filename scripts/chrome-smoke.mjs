import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const root = resolve(process.argv[2] || ".");
// Chrome derives the unpacked ID from the absolute path. Allow the test
// extension to capture without a toolbar click in this isolated profile only.
const extensionId = createHash("sha256").update(root, process.platform === "win32" ? "utf16le" : "utf8")
  .digest("hex").slice(0, 32).replace(/./g, c => String.fromCharCode(97 + parseInt(c, 16)));
const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  viewport: { width: 1000, height: 850 },
  args: [
    "--disable-extensions-except=" + root,
    "--load-extension=" + root,
    "--allowlisted-extension-id=" + extensionId,
    "--use-fake-device-for-media-stream",
    "--mute-audio"
  ]
});

const errors = [];
context.setDefaultTimeout(7000);
context.on("weberror", event => errors.push(event.error().message));

try {
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
  assert.equal(new URL(worker.url()).host, extensionId);
  const base = "chrome-extension://" + extensionId;
  const music = context.pages()[0];
  const video = await context.newPage();
  const ui = await context.newPage();

  // Serve both pages entirely in memory. Only fake media devices are used.
  for (const [tab, title] of [[music, "Music player"], [video, "Video player"]]) {
    await tab.route("https://example.test/", route => route.fulfill({
      contentType: "text/html",
      body: `<title>${title}</title><button>Play</button>
        <script>document.querySelector("button").onclick = () => {
          const audio = new AudioContext();
          const osc = audio.createOscillator();
          const gain = audio.createGain();
          gain.gain.value = 0.01;
          osc.connect(gain).connect(audio.destination);
          osc.start();
        };</script>`
    }));
    await tab.goto("https://example.test/");
    await tab.locator("button").click();
  }

  await ui.bringToFront();
  await ui.goto(base + "/src/options/options.html");
  await ui.waitForSelector("#device-list button:enabled");
  assert.equal(await ui.locator("h1").textContent(), "Output devices");
  const screenshots = "dist/screenshots";
  await mkdir(screenshots, { recursive: true });
  assert.equal(await ui.locator("#device-list li").count(), 1);
  await context.grantPermissions(["microphone"]);
  await ui.locator("#grant-discovery").click();
  await ui.waitForSelector("#device-list li:nth-child(3)");
  await ui.locator("#device-list button").nth(1).click();
  await ui.waitForSelector("#device-list button:enabled");
  assert.equal(await ui.locator("#status").textContent(), "");
  await ui.screenshot({ path: screenshots + "/devices.png", fullPage: true });

  // Load the popup document in a background tab so tabs.query sees our player.
  async function openPopup(tab) {
    await tab.bringToFront();
    await ui.goto(base + "/src/popup/popup.html");
    await ui.waitForSelector("#current > *");
  }

  function state() {
    return ui.evaluate(async () => {
      const { sendBackgroundRequest } = await import("../shared/messages.js");
      return sendBackgroundRequest("ROUTE_LIST");
    });
  }

  async function start() {
    await ui.locator("#current .start").click();
    await ui.waitForSelector("#current .live, #status:not(:empty)");
    assert.equal(await ui.locator("#status").textContent(), "");
  }

  await openPopup(music);
  await ui.locator("body").screenshot({ path: screenshots + "/start.png" });
  await ui.locator("#current select").selectOption({ index: 1 });
  await start();
  const initial = (await state()).routes[0];
  assert.equal(initial.audioContextState, "running");
  assert.equal(initial.tabTitle, "Music player");
  assert.ok(initial.activeSinkId);

  await ui.locator("#current input").evaluate(slider => {
    for (const value of [95, 114, 130, 148]) {
      slider.value = value;
      slider.dispatchEvent(new Event("input"));
    }
  });
  await ui.locator("#current .mute").click();
  await ui.waitForSelector("#current .silent");
  await ui.locator("#current select").selectOption({ index: 2 });
  await ui.waitForSelector("#current .route:not([inert])");
  const changed = (await state()).routes[0];
  assert.notEqual(changed.activeSinkId, initial.activeSinkId);
  assert.equal(changed.contextInstanceId, initial.contextInstanceId);
  assert.equal(changed.volume, 1.48);
  assert.equal(changed.muted, true);

  await openPopup(video);
  assert.equal(await ui.locator("#current select").inputValue(), changed.activeSinkId);
  await ui.locator("#current select").selectOption({ index: 1 });
  await start();
  await ui.locator("#routes .mute").click();
  await ui.waitForSelector("#routes .route:not(.silent)");
  const { routes } = await state();
  assert.equal(routes.length, 2);
  assert.equal(routes[0].volume, 1.48);
  assert.equal(routes[0].muted, false);
  assert.equal(routes[1].volume, 1);
  assert.notEqual(routes[0].activeSinkId, routes[1].activeSinkId);
  assert.notEqual(routes[0].contextInstanceId, routes[1].contextInstanceId);
  assert.equal((await worker.evaluate(() => chrome.tabCapture.getCapturedTabs())).length, 2);
  await ui.emulateMedia({ colorScheme: "dark" });
  await ui.locator("body").screenshot({ path: screenshots + "/mixer.png" });

  // Simulate the OS withdrawing only one output. The real offscreen Web
  // Audio context must switch to the default sink without losing its gain.
  await ui.evaluate(id => {
    const media = navigator.mediaDevices;
    const enumerate = media.enumerateDevices.bind(media);
    media.enumerateDevices = async () => (await enumerate()).filter(device => device.deviceId !== id);
    media.dispatchEvent(new Event("devicechange"));
  }, changed.activeSinkId);
  await ui.waitForSelector("#routes .note:visible");
  assert.ok((await ui.locator("#routes .note").textContent()).includes(changed.deviceLabel));
  const fallback = (await state()).routes;
  assert.equal(fallback[0].status, "fallback");
  assert.equal(fallback[0].activeSinkId, "");
  assert.equal(fallback[0].volume, 1.48);
  assert.equal(fallback[1].status, "active");
  const badge = tabId => worker.evaluate(tabId => chrome.action.getBadgeText({ tabId }), tabId);
  assert.equal(await badge(initial.tabId), "DEF");
  await ui.locator("#routes .reset").click();
  await ui.waitForSelector("#routes .mute:enabled");
  assert.equal((await state()).routes[0].volume, 1);

  await music.close();
  await ui.waitForSelector("#other-tabs[hidden]", { state: "attached" });
  assert.equal((await state()).routes.length, 1);
  await ui.locator("#current .stop").click();
  await ui.waitForSelector("#current .start");
  assert.equal(await badge(routes[1].tabId), "");
  assert.deepEqual((await state()).routes, []);
  assert.equal(await worker.evaluate(() => chrome.offscreen.hasDocument()), false);
  await video.goto("about:blank");
  await openPopup(video);
  assert.equal(await ui.locator("#current .unsupported").count(), 1);
  assert.equal(await ui.locator(".start").count(), 0);
  assert.deepEqual(errors, []);
  console.log("Chrome smoke passed: discovery, tone, two captures, live volume, mute, switching, fallback and cleanup.");
} finally {
  await context.close();
}
