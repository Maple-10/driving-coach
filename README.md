# Driving coach

An AI driving coach for Ontario G2 and G road-test prep. It uses the phone's own cameras: the back camera watches the road and the front camera watches the driver.

## What's here

| Folder | What it is |
| --- | --- |
| `camera-test/` | Working prototype. Load a road video and a driver video from the same drive. It flags **missed shoulder checks** and **rolling stops**. Runs entirely in the phone's browser; nothing is uploaded. |
| `mockups/` | Clickable screen designs (home, during a drive, drive summary, 5-second replay, G2 readiness). |
| `docs/screens/` | Screenshots of both. |

## How the camera test works

All of it uses off-the-shelf models from Google's MediaPipe, running on the phone.

1. **Head turns (driver video).** The MediaPipe Face Landmarker finds the face and the app works out which way the head points. A shoulder check is the head turning at least 30° away from the driver's normal position. A face that disappears partway through a turn also counts, because a real shoulder check often turns the face out of view.
2. **Turns and lane changes (road video).** The road picture slides sideways when the car turns. A big one-way slide is a turn. A small slide out and back is a possible lane change. Lane changes are the weakest part, so the player has a "Mark a lane change here" button.
3. **Missed shoulder check.** This is a turn or lane change with no head turn in the 5 seconds before it.
4. **Stop signs (road video).** The MediaPipe Object Detector (EfficientDet-Lite0, trained on COCO, which includes "stop sign") spots signs.
5. **Rolling stop.** The app watches how much the road picture changes. A full stop is the picture staying almost still for at least 0.75 s while a stop sign is in view or just after it. Otherwise it is a rolling stop.

All thresholds are in `camera-test/analysis.js` (`DEFAULTS`). They are first guesses and need tuning on real drives. The "Download data" button saves the raw numbers for that.

## Running it

Any static web server works, for example:

```
cd camera-test
python3 -m http.server 8000
# open http://localhost:8000
```

Tests for the detection logic: `cd camera-test && npm test` (Node 18+).

Hosting is planned on Google Cloud (e.g. Cloud Storage or Firebase Hosting). It's just static files.

## Recording tips

- The phone must be mounted. Never handle it while driving.
- Record both cameras for the whole drive. Many Android phones have "dual recording" in the camera app. On iPhone, a dual-camera app such as DoubleTake records both at once. Otherwise use two phones.
- If the two recordings didn't start at the same moment, enter the gap under "Videos didn't start at the same moment?".

## Known limits (prototype)

- Speed comes from how much the picture changes, not GPS. Stopped traffic beside you can confuse it.
- Lane changes on gentle or curved roads may be missed. Use the mark button.
- Thresholds have only been checked on synthetic test clips so far, not real drives.
- Nothing is double-checked by a vision AI model yet. That's a planned next step for flagged clips.
