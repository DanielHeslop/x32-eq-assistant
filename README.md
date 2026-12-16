# X32 EQ Assistant

A phone web app that helps you EQ live vocals on a Behringer X32 at church.
It gives advice only. It does not connect to or change the desk.

## What it does

- **RTA**: live spectrum from the phone mic, with peak hold, a 1/3-octave view and the strongest peaks labelled.
- **Ring-out**: finds feedback while you ring out wedges or mains and suggests a narrow PEQ cut. Keeps a list of notches per bus (Mains, Wedge 1–4, add your own).
- **Vocals**: starting EQs for male, female, speech, backing, headset and handheld vocals, plus a problem fixer ("muddy", "harsh", "can't hear the words" and more).
- **Curve**: enter what is set on a channel (low cut + 4 bands) or bus (6 bands) and see the combined curve.
- **Saved**: store EQ per singer/speaker and per bus on the phone, and back it up to a file.

Every suggestion uses X32 band types (LCut, LShv, PEQ, VEQ, HShv, HCut) and is rounded to values the desk can dial in: 20 Hz–20 kHz, ±15 dB, Q 10 to 0.3.

## Open it on your phone

1. In Chrome on your phone, open the GitHub Pages address: `https://<your-github-name>.github.io/x32-eq-assistant/`
2. Tap the ⋮ menu, then **Add to Home screen** (or **Install app**), then **Install**.
3. Open it from the home screen. Tap **Mic** and allow the microphone when asked.

After the first visit it works offline.

## Notes

- The phone mic is not a measurement mic. Use the RTA to find frequencies, not to judge absolute levels.
- Settings are stored only on the phone (browser storage). Use **Saved → Export backup** now and then.
- Plain HTML, CSS and JavaScript. No build step, no accounts, no tracking.

## Run locally

Any static web server works, for example `python3 -m http.server 8000`, then open http://localhost:8000.
The microphone only works on `https://` or `localhost`.
