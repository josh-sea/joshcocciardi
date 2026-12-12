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

import { FilesetResolver, FaceDetector, PoseLandmarker, FaceLandmarker } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/vision_bundle.mjs';

const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/wasm';
const MODELS = {
  close: 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite',
  far: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  mesh: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
};

/* Face mesh points the costumes hang off. */
const M = {
  top: 10, chin: 152, nose: 4, lipTop: 13, lipBottom: 14, mouthL: 61, mouthR: 291,
  eyeA: 33, eyeB: 263, sideA: 234, sideB: 454, cheekA: 50, cheekB: 280,
};

let fileset = null;
const cache = {};

async function create(kind, delegate) {
  const baseOptions = { modelAssetPath: MODELS[kind], delegate };
  if (kind === 'mesh') {
    return FaceLandmarker.createFromOptions(fileset, {
      baseOptions, runningMode: 'VIDEO', numFaces: 4,
      minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
      outputFaceBlendshapes: false, outputFacialTransformationMatrixes: false,
    });
  }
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
      if (kind === 'mesh') {
        const res = model.detectForVideo(video, ts);
        return (res.faceLandmarks || []).map((lm) => meshFace(lm, vw, vh));
      }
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

/* One face from the mesh, in camera space (not mirrored). */
function meshFace(lm, vw, vh) {
  const short = Math.min(vw, vh);
  const pt = (i) => ({ x: lm[i].x, y: lm[i].y });
  const px = (p) => ({ x: p.x * vw, y: p.y * vh });
  const d = (a, b) => { const A = px(a), B = px(b); return Math.hypot(A.x - B.x, A.y - B.y); };
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  // Left and right as they sit in the picture.
  const lr = (a, b) => (pt(a).x <= pt(b).x ? [pt(a), pt(b)] : [pt(b), pt(a)]);
  const [eyeL, eyeR] = lr(M.eyeA, M.eyeB);
  const [earL, earR] = lr(M.sideA, M.sideB);
  const [cheekL, cheekR] = lr(M.cheekA, M.cheekB);
  const top = pt(M.top), chin = pt(M.chin);
  const E1 = px(eyeL), E2 = px(eyeR);
  const width = d(earL, earR);
  const height = d(top, chin);
  const mouthWidth = d(pt(M.mouthL), pt(M.mouthR));
  const centre = mid(top, chin);
  return {
    x: centre.x, y: centre.y,
    r: (Math.max(width, height) * 0.6) / short,
    w: width / short,
    roll: Math.atan2(E2.y - E1.y, E2.x - E1.x),
    top, nose: pt(M.nose), mouth: mid(pt(M.lipTop), pt(M.lipBottom)),
    earL, earR, cheekL, cheekR,
    mouthOpen: mouthWidth > 0 ? d(pt(M.lipTop), pt(M.lipBottom)) / mouthWidth : 0,
    mouthW: mouthWidth / short,
  };
}
