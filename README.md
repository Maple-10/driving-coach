# Dryv

**Dryv** is an AI driving coach for Ontario G2 and G road-test prep. The phone's back camera watches the road and the front camera watches the driver. After you park, the app shows **one score**, the **top 3 things to fix**, a **5-second side-by-side replay** of each one, and your **G2 readiness**.

| Home (Midnight) | Home (Light) | Drive summary | G2 readiness |
| --- | --- | --- | --- |
| ![](docs/screens/app/home.png) | ![](docs/screens/app/home-light.png) | ![](docs/screens/app/summary.png) | ![](docs/screens/app/readiness.png) |

## What's here

| Path | What it is |
| --- | --- |
| `app/` | The app. An installable web app (PWA): open the link on a phone and "Add to Home Screen". No build step. |
| `app/lib/analysis.js` | Detection rules: head turns, turns, lane changes, stop signs, GPS speed and heading. |
| `app/lib/coach.js` | Turns detections into the score, top 3 fixes and G2 readiness. |
| `app/lib/engine.js` | Runs the MediaPipe face and stop-sign models over the videos, on the phone. |
| `app/lib/recorder.js` | Records both cameras and GPS in the browser. |
| `app/lib/store.js`, `drives.js`, `cloud.js` | Saving: videos on the phone only; scores and measurements synced to the account (Firebase on Google Cloud). |
| `app/lab/` | The original "Drive check" camera test, kept for tuning. |
| `mockups/` | The clickable design mockups. |
| `firebase.json`, `firestore.rules` | Google Cloud (Firebase) hosting and database settings. |
| `docs/google-cloud-setup.md` | Step-by-step setup to put the app online. |

## How a drive works

1. **Welcome**: mount the phone, agree to recording, tell passengers.
2. **Sign in** with Google or email (once Google Cloud is connected; before that the app runs on the phone with no account).
3. **Check your view**: both camera previews, a live "can see your face" check, and GPS.
4. **Recording**: a calm dark screen with a timer. Nothing pops up. Hold the button for a second to end the drive.
5. **Checking**: the models watch the video on the phone (about as long as the drive).
6. **Summary, replay, readiness.**

If a phone can't use both cameras at once in the browser (all iPhones, many Androids), the drive records the road only and checks stop signs. For shoulder checks too, record with a dual-camera app and use **Upload videos instead**.

### What it checks today

- **Shoulder checks** before turns and lane changes (head turn of 30°+ in the 5 s before).
- **Full stops** at stop signs. With GPS: at or below 3 km/h for 0.75 s. Without GPS: the picture stays still.
- **Turns** come from GPS heading when available (more reliable), otherwise from the picture sliding sideways. Lane changes come from the picture.

- **More of the test checklist** (`app/lib/capture/route.js`): speed in curves, looking around in three-point turns, looking left and right through intersections with traffic lights, roadside stops, and which moments were on residential streets or in business areas. Street kinds and traffic lights come from OpenStreetMap (`tools/build-speed-tiles.mjs`, built monthly with the speed limits). These items count toward readiness once they have been seen on a drive.
- **"Did Dryv get this right?"** under every replay. A moment marked wrong leaves the score, fixes, readiness and streaks, and can be put back.

**Score** starts at 100: −6 per missed shoulder check, −10 per rolling stop. **G2 readiness** uses the last 5 drives across the 3 skills the coach can check; a skill needs 3+ attempts and 90%+ right to count as "Ready". Other Ontario test items show "Not checked yet".

All thresholds are in `app/lib/analysis.js` (`DEFAULTS`). They are first guesses and need tuning on real drives.

## Test Pass

Free to start: 3 free drives, then a one-time CA$39 **Test Pass** (G2 and G, until you pass), bought through Apple, Google Play or by card on dryv.ca, all via RevenueCat, with Firebase as the record of who has it. It stays switched off until the keys in `app/config.js` are set. See `docs/test-pass-setup.md`.

## Privacy

Videos never leave the phone. The account stores the score, mistakes and the drive's measurements (GPS route points with speed and heading, head angle, picture movement; no images or sound) so progress follows the user and so the rules can be tuned later. People can delete a drive, or their whole account and its data (Settings, Delete account).

The Privacy Policy, Terms of Use and Driving safety pages are `app/privacy.html`, `app/terms.html` and `app/safety.html` (also served at `/privacy`, `/terms`, `/safety`). They are drafts written from the code on 2026-12-01 and need a lawyer's review before launch. If what the app collects or syncs changes, update `privacy.html` in the same change.

## Error reports

When the app hits an error while someone is signed in, a short note (message, screen name, app version, language, phone type; never pictures, sound, location or drive details) is added to the Firestore collection `errors`. Read them in the Firebase console, Firestore, `errors`. See `app/lib/errors.js`.

## Testing on real drives

See `docs/real-drive-testing.md` (Tester mode, and `tools/real-drive-report.mjs` for the accuracy report).

## Running it locally

```
cd app
python3 -m http.server 8000
# open http://localhost:8000
```

Tests: `cd app && npm test` (Node 18+). Database rules: `cd tools/rules-test && npm install && npm test` (needs Java; also runs on GitHub for every change to the rules).

Cameras and GPS need HTTPS on a real phone, so test on the hosted version (see `docs/google-cloud-setup.md`).

## Updating

- When app files change, bump `VERSION` in `app/sw.js` so installed phones pick up the update.
- `tools/build-firebase.sh` rebuilds `app/vendor/firebase.mjs` (the sign-in and database library) from a pinned version.

## Known limits (v1)

- Lane changes on gentle or curved roads may be missed.
- Thresholds have only been checked on synthetic clips so far, not real drives.
- Checking a drive recorded in the browser now reads the video forward instead of jumping around (about 7x faster in a test; the face and sign models still take their time). New browser recordings also get a key frame every second.
- Replays only work on the phone that recorded the drive.
