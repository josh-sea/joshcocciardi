/* Finding the player's body in the camera, on the device.
 *
 * MediaPipe's pose landmarker gives 33 body points, and with segmentation
 * on, a mask of which pixels are the person. The mask is what lets the game
 * cut you out of your living room and drop a green you onto the road.
 *
 * The full model on laptops and desktops (steadier fists), the lite one on
 * phones. If the mask cannot be made, the game still plays and shows your
 * whole camera picture tinted green instead.
 */

import { FilesetResolver, PoseLandmarker } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/vision_bundle.mjs';

const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/wasm';
const MODELS = {
  lite: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  full: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
};

const isPhone = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent));

let cached = null;

/** Load (once) and return { detect(video, nowMs) -> { lm, mask } }. */
export async function loadDetector({ masks = true } = {}) {
  if (cached) return cached;
  const fileset = await FilesetResolver.forVisionTasks(WASM);
  const model = isPhone() ? 'lite' : 'full';
  const make = (delegate, withMasks) => PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODELS[model], delegate },
    runningMode: 'VIDEO', numPoses: 1,
    minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
    outputSegmentationMasks: withMasks,
  });
  let pose = null, hasMasks = masks;
  for (const [delegate, m] of [['GPU', masks], ['CPU', masks], ['CPU', false]]) {
    try { pose = await make(delegate, m); hasMasks = m; break; } catch (err) { console.warn('pose model', delegate, m, err); }
  }
  if (!pose) throw new Error('The body tracker would not start on this device.');

  let lastTs = -1;
  let buf = null;
  cached = {
    model, hasMasks,
    detect(video, nowMs) {
      if (!video.videoWidth) return { lm: null, mask: null };
      const ts = Math.max(lastTs + 1, Math.round(nowMs));
      lastTs = ts;
      const res = pose.detectForVideo(video, ts);
      const lm = res.landmarks && res.landmarks[0] ? res.landmarks[0] : null;
      let mask = null;
      const mk = res.segmentationMasks && res.segmentationMasks[0];
      if (mk) {
        try {
          const data = mk.getAsFloat32Array();
          if (!buf || buf.length !== data.length) buf = new Float32Array(data.length);
          buf.set(data);
          mask = { w: mk.width, h: mk.height, data: buf };
        } catch (err) { console.warn('mask', err); }
      }
      if (res.segmentationMasks) for (const m of res.segmentationMasks) { try { m.close(); } catch {} }
      return { lm, mask };
    },
  };
  return cached;
}
