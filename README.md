# X32 EQ Assistant

A phone app that helps you EQ live vocals on a Behringer X32 at church.
It gives advice only. It never changes your EQ or mix on the desk.

It comes in two forms:

| | Web app (any phone, Chrome) | Android app |
|---|---|---|
| RTA, Ring-out, Vocals, Curve, Saved (phone mic) | ✓ | ✓ |
| **Desk Listen** (reads the X32's own RTA over Wi-Fi) | – | ✓ |
| Get it | https://danielheslop.github.io/x32-eq-assistant/ | [Releases](https://github.com/DanielHeslop/x32-eq-assistant/releases/latest), see the [install guide](docs/INSTALL-ANDROID.md) |

## What it does

- **RTA**: live spectrum from the phone mic, with peak hold, a 1/3-octave view and the strongest peaks labelled.
- **Ring-out**: finds feedback while you ring out wedges or mains and suggests a narrow PEQ cut. Keeps a list of notches per bus (Mains, Wedge 1–4, add your own).
- **Vocals**: starting EQs for male, female, speech, backing, headset and handheld vocals, plus a problem fixer ("muddy", "harsh", "can't hear the words" and more).
- **Curve**: enter what is set on a channel (low cut + 4 bands) or bus (6 bands) and see the combined curve.
- **Desk** (Android app): connect to the X32 by IP and pick a vocal channel (names are read from the desk). You see the desk's RTA live with peak hold. Tap **Start listening** while they sing or speak for 20–30 s. The app compares the average with a target for the voice type and suggests a low cut and 4-band EQ, with a reason per band and the desk's current values alongside. You can save the result per singer.
- **Saved**: store EQ per singer/speaker and per bus on the phone, and back it up to a file.

Every suggestion uses X32 band types (LCut, LShv, PEQ, VEQ, HShv, HCut) and is rounded to values the desk can dial in: 20 Hz–20 kHz in 201 steps, ±15 dB in 0.25 dB steps, Q 10 to 0.3 in 72 steps, low cut 20–400 Hz.

## Web app on your phone

1. In Chrome on your phone, open **https://danielheslop.github.io/x32-eq-assistant/**
2. Tap the ⋮ menu, then **Add to Home screen** (or **Install app**), then **Install**.
3. Open it from the home screen. Tap **Mic** and allow the microphone when asked.

After the first visit it works offline.

## Android app and Desk Listen

- Install: [docs/INSTALL-ANDROID.md](docs/INSTALL-ANDROID.md)
- Network setup (router, X32 IP address, joining the phone): [docs/DESK-SETUP.md](docs/DESK-SETUP.md)

### How Desk Listen works
1. It connects with `/xinfo` over OSC/UDP port 10023, and reads channel names (`/ch/NN/config/name`) and the desk's RTA settings.
2. It points the desk's RTA at your channel. It **asks first**, because the desk's own RTA screen changes too. It remembers the previous source and offers to restore it.
3. It streams the desk RTA (`/meters/15`: 100 bands, 20 Hz–18.66 kHz). It averages only the frames where someone is singing, ignoring breaths and gaps.
4. **Pre- or post-EQ:** if the RTA reads post-EQ (`/-prefs/rta/pos`), it reads the channel's current EQ and takes it out first. The suggestion is then a full replacement for the current settings, not something to stack on top.
5. It fits up to 4 bands towards the target for the voice type: cuts up to −6 dB, boosts up to +3 dB, bands at least an octave apart. A band that wouldn't make a real difference is left at 0 dB.

The result reflects the mic, how close the person was and how they sang in those few seconds. **It's a starting point to judge by ear.**

### Read-only by design
The desk client blocks every write in code except `/-prefs/rta/source`. The tests check against a simulated desk that nothing else is ever written.

### Verify on the desk
These come from Patrick-Gilles Maillot's *Unofficial X32/M32 OSC Remote Protocol* (v4.09-03, Dec 2026, firmware 4.0+), cross-checked with v0.64 (2016). The following points could **not** be confirmed from the document. They are marked `VERIFY ON THE DESK` in `js/x32.js` and `js/match.js`:

1. **Whether `/meters/15` follows `/-prefs/rta/source`.** The document says /meters/15 is used for the RTA, but not which source setting it follows.
2. **Which of three RTA source settings the desk's RTA uses.** The document lists three, numbered differently: `/-prefs/rta/source` (Ch01 = 2), `/-stat/rtasource` (Ch01 pre-EQ = 0, post-EQ = 98) and `/-action/setrtasrc` (Ch1 = 0). The app writes the first and shows what the other reports.
3. **The exact request for `/meters/15`.** The app sends `/meters ,s /meters/15` with no time factor, from the general format. The document gives no /meters/15 example.
4. **Whether RTA gain or auto-gain shift the values.** The app warns when auto-gain is on.
5. **Whether the low cut acts before the RTA's pre-EQ tap.** The app assumes it does.
6. **How 0.0–1.0 values convert to Hz, dB and Q.** The app assumes plain log or linear scaling between the documented min and max. Check one band against the desk screen.
7. **Older firmware:** `/ch/NN/preamp/hpslope` may be missing. The app then assumes 12 dB/oct.

### Not yet tested on real hardware
All Desk Listen tests run against a simulated X32 (`test/mock-x32.mjs`) that follows the document's formats. These are untested:

- the Java UDP plugin on a real phone;
- keeping traffic on Wi-Fi on a Samsung phone;
- the real desk's answers to every point in the list above.

## Ideas for later: applying EQ to the desk safely
Not in this version. A later version could:
- **Before and after:** read the live value, then show "Ch 03 band 2: −1.0 → −4.0 dB" with one **Send** button per change, never automatic.
- **Undo:** keep a list of previous values, with one tap to put any change back. The desk's echo confirms each change.
- **Service mode:** a lock that blocks sending, or only allows cuts of 3 dB or less, on one channel at a time.

## Development

- `npm test`: OSC encoding (checked byte for byte against the document's hex examples), the desk client against the mock X32, and the EQ matching.
- `npm run e2e`: drives the Desk tab in Chromium against the mock. Needs a static server on port 8765.
- `npm run mock`: runs the simulated X32 on UDP port 10023.
- Android: `npm run android:sync`, then `cd android && ./gradlew assembleRelease`. Needs Node 24, JDK 21 and the Android SDK. GitHub Actions builds every push. The first build on `main` after the `version` in `package.json` changes publishes a Release `v<version>` with the APK (a `v*` tag also works).
- The signing key `android/app/x32eq-public-update-key.jks` is **public on purpose**, so updates install over the old version. Only install APKs from this repository's Releases.
- The web app is plain HTML, CSS and JavaScript with no build step. GitHub Pages serves the repo root.

Settings are stored only on the phone. Use **Saved → Export backup** now and then.
