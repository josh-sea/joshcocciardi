/* Finding faces in the camera, on the device.
 *
 * Close (a phone or laptop at arm's length): MediaPipe's face detector,
 * which is small and fast and finds several faces at once.
 *
 * Far (across the room, say with the screen on a TV): the face detector is
 * built for faces near the lens and loses you past a couple of metres, so
 * this mode uses the body pose model instead and draws the ring around the
 * head from the nose and ears.
 *
 * Both return faces as { x, y, r }: x and y as fractions of the video frame
 * as the camera sees it (not mirrored), r as a fraction of the short side.
 */

import { FilesetResolver, FaceDetector, PoseLandmarker } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/vision_bundle.mjs';

const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/wasm';
const MODELS = {
  close: 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite',
  far: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
};

let fileset = null;
const cache = {};

async function create(kind, delegate) {
  const baseOptions = { modelAssetPath: MODELS[kind], delegate };
  if (kind === 'close') {
    return FaceDetector.createFromOptions(fileset, {
      baseOptions, runningMode: 'VIDEO', minDetectionConfidence: 0.5, minSuppressionThreshold: 0.3,
    });
  }
  return PoseLandmarker.createFromOptions(fileset, {
    baseOptions, runningMode: 'VIDEO', numPoses: 4,
    minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
  });
}

/** Load (once) and return a detector: { kind, detect(video, nowMs) -> faces }. */
export async function loadDetector(kind = 'close') {
  if (cache[kind]) return cache[kind];
  if (!fileset) fileset = await FilesetResolver.forVisionTasks(WASM);
  let model;
  try { model = await create(kind, 'GPU'); }
  catch { model = await create(kind, 'CPU'); } // phones and browsers with no usable WebGL
  let lastTs = -1;
  const detector = {
    kind,
    detect(video, nowMs) {
      const vw = video.videoWidth, vh = video.videoHeight;
      if (!vw || !vh) return [];
      // The task refuses a timestamp that does not move forward.
      const ts = Math.max(lastTs + 1, Math.round(nowMs));
      lastTs = ts;
      const short = Math.min(vw, vh);
      if (kind === 'close') {
        const res = model.detectForVideo(video, ts);
        return (res.detections || []).map((d) => {
          const b = d.boundingBox;
          return {
            x: (b.originX + b.width / 2) / vw,
            // The box runs brow to chin; nudge up so the ring sits on the whole head.
            y: (b.originY + b.height * 0.42) / vh,
            r: (Math.max(b.width, b.height) * 0.62) / short,
          };
        });
      }
      const res = model.detectForVideo(video, ts);
      const out = [];
      for (const lm of res.landmarks || []) {
        const nose = lm[0], earL = lm[7], earR = lm[8], shL = lm[11], shR = lm[12];
        if (!nose || (nose.visibility ?? 1) < 0.4) continue;
        const px = (p) => ({ x: p.x * vw, y: p.y * vh });
        let size;
        const eL = px(earL), eR = px(earR);
        const earSpan = Math.hypot(eL.x - eR.x, eL.y - eR.y);
        if ((earL.visibility ?? 1) > 0.3 && (earR.visibility ?? 1) > 0.3 && earSpan > 4) size = earSpan * 0.85;
        else {
          const sL = px(shL), sR = px(shR);
          size = Math.hypot(sL.x - sR.x, sL.y - sR.y) * 0.4;
        }
        out.push({ x: nose.x, y: nose.y - (size * 0.15) / vh, r: Math.max(size, short * 0.05) / short });
      }
      return out;
    },
  };
  cache[kind] = detector;
  return detector;
}

/* Turn camera-space faces into what the player sees: on the front camera
 * the picture is drawn mirrored, like a mirror, so the faces flip too. */
export function toView(faces, { mirror }) {
  return faces.map((f) => ({ x: mirror ? 1 - f.x : f.x, y: f.y, r: f.r }));
}
