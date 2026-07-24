// Frame filter — the headless stand-in for a GLSL shader pass.
// -------------------------------------------------------------
// In a browser the "alter it" step of a video-feedback loop is a WebGL pass:
// draw the inbound <video> into a canvas, run a fragment shader, and read the
// canvas back out with canvas.captureStream(). Plain Node has no canvas/WebGL,
// so we operate on raw I420 (YUV420p) frames instead — the same pixels a shader
// would see, minus the GPU. Each pass shifts the luma (Y) plane by a constant;
// chroma (U/V) passes through untouched. Chaining the filter across the network
// (A filters, B filters, A filters, …) marches the luma a little further every
// hop — the observable signature of the feedback loop.

/** A raw I420 video frame: Y plane (w*h) followed by U and V planes (w*h/4 each). */
export interface I420Frame {
  width: number;
  height: number;
  data: Uint8Array;
}

/**
 * Apply one feedback pass to an I420 frame. Returns a fresh frame so the caller
 * can hand the input buffer back to WebRTC without aliasing. `shift` is the
 * per-pass luma offset (mod 256) — the knob a real shader would replace with an
 * actual visual effect.
 */
export function applyFeedbackFilter(frame: I420Frame, shift: number): I420Frame {
  const ySize = frame.width * frame.height;
  const out = new Uint8Array(frame.data.length);
  // Y plane: shift luma. This is where a GLSL fragment shader would go.
  for (let i = 0; i < ySize; i++) out[i] = (frame.data[i] + shift) & 0xff;
  // U/V planes: copy through unchanged.
  out.set(frame.data.subarray(ySize), ySize);
  return { width: frame.width, height: frame.height, data: out };
}

/** Average luma of a frame's Y plane — a cheap scalar to log so the otherwise
 *  invisible headless loop is observable in the console. */
export function averageLuma(frame: I420Frame): number {
  const ySize = frame.width * frame.height;
  let sum = 0;
  for (let i = 0; i < ySize; i++) sum += frame.data[i];
  return Math.round(sum / ySize);
}
