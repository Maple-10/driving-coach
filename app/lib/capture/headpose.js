// Where the driver is looking, from MediaPipe Face Landmarker output.
// Pure functions (no browser APIs), unit tested in test/capture-headpose.test.mjs.
//
// Two signals are combined:
//   1. Head pose from the face's 3D transformation matrix (yaw, pitch, roll in degrees).
//   2. Eye direction from blendshapes (eyeLookIn/Out/Up/Down), because drivers
//      often check a mirror mostly with their eyes.
// Angles here are in the IMAGE frame: +yaw = face turning toward the image's
// right edge. Which side that is for the driver depends on whether the video is
// mirrored, so glance.js works that out per drive (see calibrateSide).

const DEG = 180 / Math.PI;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// Read a 4x4 matrix as R[row][col], whichever way MediaPipe packed it.
// The translation (face ~30-80 cm from the camera) sits in the last column, so
// whichever layout puts the big numbers there is the right one.
export function matrixRows(m) {
  const d = m?.data ?? m;
  if (!d || d.length < 16) return null;
  const colMajorT = Math.abs(d[12]) + Math.abs(d[13]) + Math.abs(d[14]);
  const rowMajorT = Math.abs(d[3]) + Math.abs(d[7]) + Math.abs(d[11]);
  const at = rowMajorT > colMajorT ? (r, c) => d[r * 4 + c] : (r, c) => d[c * 4 + r];
  return [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => at(r, c)));
}

// Head angles from a rotation R = Ry(yaw) * Rx(pitch) * Rz(roll).
export function poseFromMatrix(m) {
  const R = matrixRows(m);
  if (!R) return null;
  const yaw = Math.atan2(R[0][2], R[2][2]) * DEG;
  const pitch = Math.asin(clamp(-R[1][2], -1, 1)) * DEG;
  const roll = Math.atan2(R[1][0], R[1][1]) * DEG;
  if (![yaw, pitch, roll].every(Number.isFinite)) return null;
  return { yaw, pitch, roll, distCm: Math.abs(R[2][3]) || null };
}

// Fallback yaw from landmark positions (nose tip between the two face edges).
// Same sign as poseFromMatrix: nose toward the image's right = positive.
export function yawFromLandmarks(lm) {
  const nose = lm?.[1], left = lm?.[234], right = lm?.[454];
  if (!nose || !left || !right) return null;
  const width = right.x - left.x;
  if (Math.abs(width) < 1e-6) return null;
  const ratio = (nose.x - left.x) / width;
  return clamp((ratio - 0.5) * 180, -90, 90);
}

// Eye direction from blendshapes, in degrees, image frame.
// MediaPipe names eyes from the person's point of view. In an unmirrored image
// the person's right eye is on the image's left. "Look out" on the right eye and
// "look in" on the left eye both mean looking toward the person's right, which
// is the image's LEFT (negative). The same for both mirrored and unmirrored
// video as long as head and eyes use one convention, which they do here.
const EYE_RANGE_DEG = 30; // a blendshape of 1.0 is roughly a 30 degree eye turn
export function eyesFromBlendshapes(cats) {
  if (!cats || !cats.length) return null;
  const b = {};
  for (const c of cats) b[c.categoryName] = c.score;
  if (b.eyeLookOutRight == null) return null;
  const towardPersonsRight = (b.eyeLookOutRight + b.eyeLookInLeft) / 2;
  const towardPersonsLeft = (b.eyeLookOutLeft + b.eyeLookInRight) / 2;
  const up = (b.eyeLookUpLeft + b.eyeLookUpRight) / 2;
  const down = (b.eyeLookDownLeft + b.eyeLookDownRight) / 2;
  const closed = (b.eyeBlinkLeft + b.eyeBlinkRight) / 2;
  return {
    yaw: (towardPersonsLeft - towardPersonsRight) * EYE_RANGE_DEG,
    pitch: (up - down) * EYE_RANGE_DEG,
    closed,
  };
}

// One driver sample from one Face Landmarker result. Null fields mean "no face".
export function driverSample(t, result) {
  const lm = result?.faceLandmarks?.[0];
  if (!lm) return { t, yaw: null, pitch: null, eyeYaw: null, eyePitch: null, closed: null };
  const pose = poseFromMatrix(result.facialTransformationMatrixes?.[0]);
  const eyes = eyesFromBlendshapes(result.faceBlendshapes?.[0]?.categories);
  return {
    t,
    yaw: r1(pose ? pose.yaw : yawFromLandmarks(lm)),
    pitch: pose ? r1(pose.pitch) : null,
    roll: pose ? r1(pose.roll) : null,
    eyeYaw: eyes ? r1(eyes.yaw) : null,
    eyePitch: eyes ? r1(eyes.pitch) : null,
    closed: eyes ? Math.round(eyes.closed * 100) / 100 : null,
  };
}

const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);
