// WebGL feedback pipeline — the "alter it with GLSL" step.
// --------------------------------------------------------
// Renders a source (webcam or the inbound peer stream) through a fragment shader
// into a canvas, and exposes canvas.captureStream() as the outgoing MediaStream.
// This is the browser-native counterpart of examples/typescript's frame-filter.ts
// (which shifts raw I420 luma because Node has no GPU).
//
// The shader does a zoom + rotate about center plus a hue shift each pass. On its
// own that is one transform; chained across the network loop (A alters → B alters
// → A alters …) the repeated zoom+rotate compounds into the classic video-feedback
// tunnel — a camera pointed at its own monitor, except the "monitor" is the peer.

const VERT = `
attribute vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
`;

const FRAG = `
precision mediump float;
uniform sampler2D u_tex;
uniform float u_hasTex;
uniform float u_time;
uniform float u_hue;   // per-pass hue shift (radians); sign distinguishes the two peers
uniform vec2  u_res;

vec3 hueRotate(vec3 c, float a) {
  const mat3 toYIQ = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312);
  const mat3 toRGB = mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703);
  vec3 yiq = toYIQ * c;
  float cs = cos(a), sn = sin(a);
  yiq.yz = mat2(cs, -sn, sn, cs) * yiq.yz;
  return toRGB * yiq;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res;

  // No source yet: emit a moving gradient so the shared stream is never black.
  if (u_hasTex < 0.5) {
    float g = 0.5 + 0.5 * sin(uv.x * 6.2831 + u_time);
    gl_FragColor = vec4(hueRotate(vec3(g, 0.35, 1.0 - g), u_time * 0.3), 1.0);
    return;
  }

  // Feedback transform: zoom + rotate about center, then hue-shift.
  vec2 c = uv - 0.5;
  float a = 0.05;   // rotation per pass
  float s = 0.96;   // scale (<1 zooms in) — this is what builds the tunnel
  c = (mat2(cos(a), -sin(a), sin(a), cos(a)) * c) / s;
  vec3 col = texture2D(u_tex, c + 0.5).rgb;
  gl_FragColor = vec4(hueRotate(col, u_hue), 1.0);
}
`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error("shader compile failed: " + gl.getShaderInfoLog(sh));
  }
  return sh;
}

/**
 * Create the feedback pipeline on a canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {{ hue?: number, fps?: number }} opts  hue: per-pass shift; fps: capture rate
 * @returns {{ outputStream: MediaStream, setSource: (el: HTMLVideoElement|null) => void, stop: () => void }}
 */
export function createGLFeedback(canvas, opts = {}) {
  const hue = opts.hue ?? 0.1;
  const gl = canvas.getContext("webgl", { preserveDrawingBuffer: true });
  if (!gl) throw new Error("WebGL not available");

  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  gl.useProgram(prog);

  // Fullscreen triangle.
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "a_pos");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); // video origin is top-left

  const u = (n) => gl.getUniformLocation(prog, n);
  const uHasTex = u("u_hasTex");
  const uTime = u("u_time");
  const uHue = u("u_hue");
  const uRes = u("u_res");
  gl.uniform1f(uHue, hue);

  let source = null;
  let raf = 0;
  const start = performance.now();

  const render = () => {
    const ready = source && source.readyState >= 2 && source.videoWidth > 0;
    if (ready) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
    }
    gl.uniform1f(uHasTex, ready ? 1 : 0);
    gl.uniform1f(uTime, (performance.now() - start) / 1000);
    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    raf = requestAnimationFrame(render);
  };
  raf = requestAnimationFrame(render);

  return {
    outputStream: canvas.captureStream(opts.fps ?? 30),
    setSource: (el) => {
      source = el;
    },
    stop: () => cancelAnimationFrame(raf),
  };
}
