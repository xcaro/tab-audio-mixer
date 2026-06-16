# Tab Audio Router

Chrome extension for routing audio from individual tabs to different output
devices.

## What It Does

- Route one Chrome tab to speakers and another tab to headphones.
- Choose output devices from the page context menu.
- Manage authorized output devices from the extension options page.
- Adjust active route volume from the extension popup.
- Stop routing a tab when you want Chrome to return to normal playback.

## Install Locally

1. Run `npm install`.
2. Open `chrome://extensions`.
3. Enable Developer mode.
4. Click `Load unpacked`.
5. Select this project directory.

## Usage

1. Open the extension options page.
2. Add or authorize the output devices you want to use.
3. Open a normal HTTP/HTTPS page that plays audio.
4. Right-click the page and choose `Tab audio output`.
5. Select an output device for that tab.
6. Use the extension popup to view active routes, adjust volume, or stop a
   route.

## Local Commands

```sh
npm run lint
npm test
npm run build
```

## Known Limitations

- This extension changes output only for captured Chrome tabs; it does not change
  the operating-system default output.
- Chrome displays its normal tab-capture indicator.
- Output-device availability depends on Chrome permission and OS state.
- Device names may be hidden until permission is granted.
- Bluetooth or removable devices may disappear when disconnected.
- Capture and Web Audio processing may add latency.
- Popup volume controls adjust extension playback gain per route; they do not
  change the operating-system or device hardware volume.
- Browser-internal and protected pages may not be routable.
- Active routes are session-scoped and are not restored after browser restart.
- The system-default sink is represented internally by the empty string `""`.
