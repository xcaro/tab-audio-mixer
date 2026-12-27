# Tab Audio Mixer

Send music to headphones and a meeting to speakers from the same Chrome window.
Each routed tab has independent output, volume and mute controls. Requires
desktop Chrome 116 or later. The interface follows the system light or dark theme.

## Install

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the folder containing `manifest.json`.
   Use the repository root, `dist/unpacked` after building, or an extracted
   release ZIP. Running the extension from source requires no npm install.
3. Pin **Tab Audio Mixer** to the toolbar. After editing the source, click
   **Reload** on the extensions page.

## Use

- On a normal HTTP or HTTPS page, open the popup, choose an output and click
  **Route audio**. You can also right-click the page and use **Tab audio output**.
- Open **Devices** to find other outputs. Use **Choose a device** if Chrome
  offers it, or **Find devices** to reveal device names. **Test** plays a short
  tone on the selected device.
- Switch outputs from the popup without starting a second capture. The last
  available selection is preselected for new routes. Each tab starts at 100%.
- Drag the slider from 0 to 200%. Click the percentage to reset to 100%.
  Boosting above 100% can cause clipping. The speaker button toggles mute
  and remembers the previous level. Moving the slider also unmutes the tab.
- **Stop** returns the tab to normal Chrome playback. Choosing **System default**
  keeps the extension’s volume controls active.

**If headphones disconnect, sound may play through your speakers.** When Chrome
reports a missing output, affected routes switch to the system default and keep
their volume and mute settings. Select the device again after reconnecting.
Use **Devices → Refresh** if Chrome does not report a hardware change.

| Badge | Meaning |
| --- | --- |
| OUT | The tab is routed to the chosen device. |
| DEF | The device disappeared and audio moved to the system default. |
| ERR | Capture or playback failed. Check device access, protected content and competing captures. |

## Privacy and limitations

- Processing stays in the extension’s offscreen document. Audio is never
  recorded to disk or sent to a server. The system output setting is unchanged.
- **Find devices** is the only action that requests microphone capture. Chrome
  may need permission to enumerate outputs. The extension stops microphone
  tracks immediately after enumeration, including on failure.
- Local extension storage holds the output registry and last selected output.
  **Forget** removes an unavailable entry. Chrome manages device permissions.
- `activeTab` and `tabCapture` allow user-initiated capture. `tabs` provides page
  URLs for eligibility checks and titles for the mixer. Tab URLs, titles and
  audio streams are never persisted. No host permissions or content scripts are used.
- Chrome shows its capture indicator. Browser pages, the Chrome Web Store and
  protected media can block capture. Web Audio may add latency. Closing a tab
  or restarting the browser ends its route.

## Development

Use Node.js 22.12+ and npm. Dependencies are development tools only.

```sh
npm ci
npm run lint
npm test
npm run build
```

The build creates `dist/unpacked` and `dist/tab-audio-mixer-<version>.zip`.
The ZIP contains the manifest, runtime files and icons.

### Chrome integration test

```sh
npx playwright-core install chromium
npm run test:chrome -- dist/unpacked
```

Run `npm run test:chrome` without a path to test the source tree. The script
uses a temporary Chromium profile, in-memory test pages and fake audio devices.
It grants the test extension capture access in that profile to stand in for
the toolbar click. It checks two live tab captures, switching outputs, gain,
mute, simulated device loss, badge updates and cleanup. Screenshots are saved
under `dist/screenshots`. Verify physical speaker selection, Bluetooth removal
and audible levels separately on real hardware.
