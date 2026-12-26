// One line become a hundred and sixty-eight of itself, which part, twist and settle into a turning
// iris. Every one is the same rigid edge, only moved and turned, as in a drawing. A frame is a pure
// function of time. The graphics card works out each line, its light and what that spills over.

import { RULER } from './ruler-lines.mjs';

export const COUNT = 168;
/** Seconds: when the lines start to part, when they start to twist, and when the iris is whole. */
export const PART = 0.72, TWIST = 1.2, WHOLE = 2.75;
const clamp = (v) => Math.min(1, Math.max(0, v));
const smooth = (v) => { const x = clamp(v); return x * x * x * (x * (x * 6 - 15) + 10); };
const settle = (v) => 1 - (1 - clamp(v)) ** 3;
const lerp = (a, b, t) => a + (b - a) * t;
const POINTS = 161, LEVELS = 6;

const LINES = `#version 300 es
precision highp float;
layout(location=0) in vec3 edge; // place along the edge, its height there, and its slope
uniform vec2 size; uniform float dpr, unit, t, shut, progress, pupil, wide, far, spread, spin, reach0, pulse, thick;
uniform vec4 lean; // cos and sin of each way it leans
out vec4 light; out vec3 across;
const float PI = 3.14159265;
float ease(float v) { float x = clamp(v, 0., 1.); return x * x * x * (x * (x * 6. - 15.) + 10.); }
float settle(float v) { float x = 1. - clamp(v, 0., 1.); return 1. - x * x * x; }
vec3 hue(float p) { return p < .5 ? mix(vec3(.10, .16, 1.), vec3(.42, .5, 1.), p * 2.) : mix(vec3(.42, .5, 1.), vec3(.95, .965, 1.), p * 2. - 1.); }
vec3 swayed(vec3 p) {
  vec2 a = vec2(p.y * lean.x - p.z * lean.y, p.y * lean.y + p.z * lean.x);
  return vec3(p.x * lean.z + a.y * lean.w, a.x, a.y * lean.z - p.x * lean.w);
}
void main() {
  float u = 2. * float(gl_InstanceID) / ${COUNT - 1}. - 1., out_ = abs(u), side = gl_InstanceID % 2 == 1 ? -1. : 1.;
  float back = 1. - ease((shut - .12 * (1. - out_)) / .46);
  float apart = settle((t - ${PART} - out_ * .22) / .62) * back, twist = ease((t - ${TWIST} - out_ * .3) / 1.1) * back;
  float turn = mix(u * .42 * apart, side * (u * PI + spin), twist), angle = side * (u * PI + spin) - PI * .5;
  float ripple = sin(u * 7. - t * 3.1) * 16. * unit * apart * (1. - twist), skew = side * .86 * twist;
  vec3 middle = vec3(pupil * cos(angle) * twist, mix(u * spread * apart + ripple, pupil * sin(angle), twist), 0.);
  vec3 way = vec3(vec2(cos(turn), sin(turn)) * cos(skew), sin(skew)), up = vec3(-sin(turn), cos(turn), 0.);
  vec3 here = swayed(middle + way * edge.x + up * edge.y), next = swayed(middle + way * (edge.x + 1.) + up * (edge.y + edge.z));
  float room = max(.05, 1. - here.z / far), nearer = 1. / room;
  vec2 a = here.xy * nearer, b = next.xy / max(.05, 1. - next.z / far), dir = b - a;
  dir /= max(1e-5, length(dir));
  // Lit from the top of the iris round both ways, as far as the work has come.
  float lit = mix(1., .16 + .84 * clamp((progress * 1.04 - out_) * 14., 0., 1.), twist);
  float depth = here.z / far, r = abs(edge.x) / mix(reach0 * 1.6, wide, twist);
  float strength = clamp(apart * 5., 0., 1.) * lit * mix(.5, .84, twist) * exp(-r * r * 2.1) * clamp(.62 + depth * .9, 0., 1.);
  strength *= clamp((reach0 - abs(edge.x)) / (reach0 * .3), 0., 1.) * clamp((.72 - depth) / .3, 0., 1.);
  if (pulse >= 0.) { float d = (r - pulse * 1.5) / .09; strength *= 1. + 1.6 * twist * exp(-d * d) * (1. - pulse); }
  // Out of focus toward the eye and away from it.
  float half_ = thick * clamp(nearer, .8, 1.7), blur = 1. + dpr * unit * 2.8 * twist * smoothstep(.12, .6, abs(depth));
  float w = half_ + blur;
  across = vec3(gl_VertexID % 2 == 0 ? -w : w, half_, blur);
  light = vec4(hue(clamp(depth / .3 + .52, 0., 1.)), strength * half_ / (half_ + (blur - 1.) * .55));
  vec2 at = a * dpr + vec2(-dir.y, dir.x) * across.x;
  gl_Position = strength < .003 && r > 1. ? vec4(2., 2., 2., 1.) : vec4(at / (size * dpr * .5) * vec2(1., -1.), 0., 1.);
}`;
const LIT = `#version 300 es
precision highp float;
in vec4 light; in vec3 across; out vec4 o;
void main() { float d = abs(across.x); o = vec4(light.rgb * light.a * (1. - smoothstep(across.y - .5, across.y + across.z, d)), 1.); }`;
const FULL = `#version 300 es
out vec2 uv; void main() { uv = vec2(gl_VertexID % 2, gl_VertexID / 2) * 2.; gl_Position = vec4(uv * 2. - 1., 0., 1.); }`;
/** Halve, or spread back out: the same soft four taps, wider apart going up. */
const SPREAD = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o; uniform sampler2D from; uniform vec2 texel; uniform float gain;
void main() {
  vec3 c = texture(from, uv).rgb * 4.;
  for (int i = 0; i < 4; i++) { vec2 d = vec2(i % 2 == 0 ? -1. : 1., i < 2 ? -1. : 1.); c += texture(from, uv + d * texel).rgb * 2. + texture(from, uv + vec2(d.x, 0.) * texel * (i < 2 ? 2. : 0.) + vec2(0., d.y) * texel * (i % 2 == 0 ? 2. : 0.)).rgb; }
  o = vec4(c / 16. * gain, 1.);
}`;
const SHOW = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o; uniform sampler2D from, glow; uniform float spill; uniform vec3 ground;
float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
void main() {
  vec3 c = texture(from, uv).rgb + texture(glow, uv).rgb * spill;
  c = 1. - exp(-c * 1.35);
  o = vec4(min(vec3(1.), ground + c) + (grain(gl_FragCoord.xy) - .5) / 255., 1.);
}`;

export class Iris {
  /** Null where the graphics card cannot do it. `keep` holds on to a frame after it was shown. */
  static make({ keep = false } = {}) {
    const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: keep, powerPreference: 'high-performance' });
    if (!gl) return null;
    try { return new Iris(canvas, gl); } catch (error) { console.warn(error); return null; }
  }

  constructor(canvas, gl) {
    Object.assign(this, { canvas, gl, chain: [], width: 0, height: 0 });
    const program = (...sources) => {
      const p = gl.createProgram(), at = {};
      sources.forEach((source, i) => { const s = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER); gl.shaderSource(s, source); gl.compileShader(s); gl.attachShader(p, s); });
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || gl.getAttachedShaders(p).map((s) => gl.getShaderInfoLog(s)).join('\n') || 'No program');
      for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const { name } = gl.getActiveUniform(p, i); at[name] = gl.getUniformLocation(p, name); }
      return { p, at };
    };
    this.lines = program(LINES, LIT); this.spread = program(FULL, SPREAD); this.show = program(FULL, SHOW);
    this.deep = Boolean(gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float'));
    this.edge = gl.createVertexArray(); this.none = gl.createVertexArray(); this.points = gl.createBuffer();
    gl.bindVertexArray(this.edge);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.points);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  }

  size(width, height, dpr, unit) {
    const { gl, canvas } = this, w = Math.round(width * dpr), h = Math.round(height * dpr);
    if (canvas.width === w && canvas.height === h && this.width === width) return;
    canvas.width = w; canvas.height = h; this.width = width; this.height = height;
    for (const { texture, frame } of this.chain) { gl.deleteTexture(texture); gl.deleteFramebuffer(frame); }
    this.chain = Array.from({ length: LEVELS + 1 }, (_, i) => {
      const texture = gl.createTexture(), frame = gl.createFramebuffer(), tw = Math.max(1, w >> i), th = Math.max(1, h >> i);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      if (this.deep) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, tw, th, 0, gl.RGBA, gl.HALF_FLOAT, null); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, tw, th, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      return { texture, frame, w: tw, h: th };
    });
    // The edge at the size it has in the window, twice over, for the two sides of a line.
    const k = 2.5 * unit, data = new Float32Array(POINTS * 6), half = (this.half = width * 0.75 + 60);
    for (let i = 0; i < POINTS; i++) { const s = half * ((2 * i) / (POINTS - 1) - 1), p = [s, k * RULER.f(s / k), k * (RULER.f((s + 1) / k) - RULER.f(s / k))]; data.set(p, i * 6); data.set(p, i * 6 + 3); }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.points);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  }

  /**
   * One frame on this.canvas. `closing` is seconds since the lines began to fold back into one,
   * `progress` how many of them are lit, 0 to 1, and `lean` where a pointer is, -1 to 1 each way.
   */
  paint({ width, height, dpr = 1, unit = 1, t, closing, progress = 1, lean = [0, 0], ground = 0.02 }) {
    this.size(width, height, dpr, unit);
    const { gl, chain, lines, spread, show } = this, small = Math.min(width, height), shut = closing ?? -1, since = Math.max(0, shut);
    const rise = settle((t - PART) / 0.8), form = smooth((t - TWIST) / 1.35), fold = 1 - smooth(shut / 0.56);
    // The sheet of lines leans back, then the iris sways as it turns.
    const tip = (rise * (1 - form) * 1.02 + form * (0.34 * Math.sin(t * 0.62 + 0.5) + lean[1] * 0.3)) * fold;
    const tilt = form * (0.39 * Math.sin(t * 0.47 - 1.1) + lean[0] * 0.38) * fold;
    const use = ({ p, at }, values) => { gl.useProgram(p); for (const [k, v] of Object.entries(values)) if (at[k]) { if (typeof v === 'number') gl.uniform1f(at[k], v); else gl[`uniform${v.length}fv`](at[k], v); } };
    const into = (level) => { const to = chain[level]; gl.bindFramebuffer(gl.FRAMEBUFFER, to?.frame ?? null); gl.viewport(0, 0, to?.w ?? this.canvas.width, to?.h ?? this.canvas.height); };
    const from = (level, slot = 0) => { gl.activeTexture(gl.TEXTURE0 + slot); gl.bindTexture(gl.TEXTURE_2D, chain[level].texture); };

    into(0);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    use(lines, {
      size: [width, height], dpr, unit, t, shut, progress, lean: [Math.cos(tip), Math.sin(tip), Math.cos(tilt), Math.sin(tilt)], reach0: this.half,
      pupil: small * (0.15 + 0.014 * Math.sin(t * 1.7)), wide: small * 0.54, far: small * 1.15, spread: Math.min(height * 0.4, width * 0.62),
      spin: 0.2 * Math.max(0, t - TWIST) + 5.5 * since * since, pulse: t > 1.9 ? ((t - 1.9) % 1.7) / 1.7 : -1, thick: 0.42 * dpr * Math.min(1.3, Math.max(0.9, unit)),
    });
    gl.bindVertexArray(this.edge);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, POINTS * 2, COUNT);
    gl.bindVertexArray(this.none);

    // What is bright spills over what is round it: down to a sixty-fourth of the size and back.
    gl.disable(gl.BLEND);
    for (let i = 1; i <= LEVELS; i++) { into(i); from(i - 1); use(spread, { texel: [0.5 / chain[i - 1].w, 0.5 / chain[i - 1].h], gain: 1 }); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    gl.enable(gl.BLEND);
    for (let i = LEVELS; i > 1; i--) { into(i - 1); from(i); use(spread, { texel: [1 / chain[i].w, 1 / chain[i].h], gain: 0.8 }); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    gl.disable(gl.BLEND);
    into(-1);
    use(show, { spill: 0.3 + 0.45 * smooth((shut - 0.2) / 0.4), ground: [ground, ground, ground] });
    gl.uniform1i(show.at.from, 0); gl.uniform1i(show.at.glow, 1);
    from(0, 0); from(1, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.canvas;
  }

  /** Give the graphics card its memory back. */
  end() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
