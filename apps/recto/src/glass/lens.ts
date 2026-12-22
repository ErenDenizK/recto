/**
 * The drop (DSN-143): a selection's puck while it is pressed, held or on its way, drawn over the
 * controls as clear glass that bends and magnifies what lies under it, and flat again as it lands.
 *
 * What is under it is what is there: each frame the ground, the pages, the pieces' glass as just
 * drawn and the row of controls (`LensRow`) are painted into one small picture round the drop, and
 * a shader bends that. It is drawn on a context of its own, because the stage's glass lies under
 * the controls and this over them, and shown on a 2D canvas laid at whole device px in the piece.
 * All of it happens in the stage's own frame, so it is never a frame behind the glass; with no drop
 * nothing is drawn and nothing is kept on screen. Without WebGL, and at rest or under reduced
 * motion (`clear` 0), the drop is the flat fill with the row in its ink, painted in 2D.
 *
 * The optics are Liquid Glass UI's lens (glass-lens.tsx, and `main` in engine.ts, MIT; NOTICE.md):
 * the magnified middle, the bend at the rim, the split of colours, the top's reflection, the inner
 * shading, the rim's light, the shadow and the way it frosts over into its flat colour.
 */
import type { PageSource, GroundSource } from './renderer';
import { hexRgb } from './renderer';
import type { Shape, Tone } from './shapes';

/** The controls under the drop, painted once for each drop: where they stand, and `scale` px per CSS px. */
export interface LensRow {
  /** As they show through clear glass, and as they lie on the flat fill. */
  readonly under: HTMLCanvasElement;
  readonly front: HTMLCanvasElement;
  readonly scale: number;
}

/** One drop this frame, in stage CSS px. */
export interface LensDrop {
  /** The canvas it is shown on, a child of the piece whose top left corner is at `origin`. */
  readonly canvas: HTMLCanvasElement;
  readonly origin: readonly [number, number];
  readonly row: LensRow;
  readonly shape: Shape;
  /** 0: the flat fill, 1: clear glass. */
  readonly clear: number;
  /** How large it is of itself: a drop that appears grows from 0 to 1. */
  readonly size: number;
  readonly fill: string;
}

/** What is under the drop besides the row: the stage as the glass has it this frame. */
export interface LensScene {
  readonly pages: readonly PageSource[];
  readonly ground: GroundSource | null;
  readonly tone: Tone;
  /** Paints the pieces' glass, as last drawn, on a context in stage CSS px. */
  glass(ctx: CanvasRenderingContext2D): void;
}

/** The picture is finer than the screen by this much, so what the drop magnifies stays crisp. */
export const LENS_FINE = 1.5;

/** Room round the drop for its shadow, CSS px. */
const PAD_X = 22;
const PAD_TOP = 8;
const PAD_BOTTOM = 34;

const VERTEX = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }`;

/** Lengths are the reference's design units (a lens 80 tall at rest) unless they say px. */
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 u_size, u_centre, u_half;
uniform float u_k, u_unit, u_fine, u_clear, u_shadow, u_rim;
uniform vec3 u_fill, u_shade;
uniform sampler2D u_back, u_front;
out vec4 o;

vec2 uv(vec2 d) { return clamp((u_centre + d * u_unit) / u_size, vec2(0.0005), vec2(0.9995)); }
vec3 back(vec2 d, float lod) { return textureLod(u_back, uv(d), lod).rgb; }
float shape(vec2 p) {
  vec2 h = u_half / u_unit;
  float r = min(h.x, h.y);
  vec2 q = abs(p) - h + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float dim(float k) { return pow(clamp(k, 0.0, 1.0), 1.0 / 2.2); }
float height(vec2 p, float bevel) {
  float t = pow(clamp(-shape(p) / bevel, 0.0, 1.0), 1.0 / 1.4);
  return sqrt(1.0 - (1.0 - t) * (1.0 - t));
}

void main() {
  vec2 px = vec2(gl_FragCoord.x / u_k, u_size.y - gl_FragCoord.y / u_k);
  vec2 p = (px - u_centre) / u_unit;
  float d = shape(p);
  vec2 n = p / (u_half / u_unit);
  float c = u_clear;
  float frost = 1.0 - c;

  // The shadow: a tight and a wide one, near the drop, stronger under it.
  float soft = 30.6 * mix(0.6, 1.0, c);
  float drop = 19.8 * mix(0.5, 1.0, c);
  float near = 1.0 - smoothstep(-6.0, soft, shape(p - vec2(0.0, drop)));
  float far = 1.0 - smoothstep(-10.0, soft * 1.5, shape(p - vec2(0.0, drop * 1.6)));
  float room = min(min(px.x, u_size.x - px.x), min(px.y, u_size.y - px.y));
  float shade = clamp((near + far) * u_shadow * c * (smoothstep(-0.1, 0.9, n.y) * 0.92 + 0.08)
    * smoothstep(-4.0, 14.0, d), 0.0, 0.85) * smoothstep(0.0, 8.0, room);
  float sa = 1.0 - dim(1.0 - shade);
  vec4 outside = vec4(u_shade * sa, sa);
  float aa = max(fwidth(d), 1e-4);
  float mask = 1.0 - smoothstep(-aa, aa, d);
  if (mask <= 0.0) { o = outside; return; }

  float bevel = mix(33.6, 55.8, c);
  float e = 1.25;
  float h = height(p, bevel);
  vec2 grad = vec2(height(p + vec2(e, 0.0), bevel) - h, height(p + vec2(0.0, e), bevel) - h) / e;
  vec3 normal = normalize(vec3(-grad * 42.0, 1.0));
  vec2 dir = normalize(vec2(shape(p + vec2(e, 0.0)) - d, shape(p + vec2(0.0, e)) - d) + 1e-6);
  float edge = 1.0 - smoothstep(0.0, bevel * 0.35, -d);

  // The bend: the middle magnified, the rim pulled in, its colours read a little apart.
  vec2 at = p / (0.12 * c * h + 1.0);
  vec2 bend = -dir * mix(0.32, 33.3, c) * pow(edge, 1.6);
  float split = 0.042 * c;
  float lod = max(mix(mix(0.0, 4.0, frost), mix(1.2, 4.0, frost), pow(edge, 1.3)) + u_fine, 0.0);
  vec3 glass = vec3(back(at + bend * (1.0 + split), lod).r, back(at + bend, lod).g,
    back(at + bend * (1.0 - split), lod).b);

  // The top's reflection, then the flat fill as it frosts over.
  float top = (1.0 - smoothstep(-0.05, 0.75, n.y)) * (1.0 - n.x * 0.12) * 0.15 * c + 0.015 * c;
  glass *= vec3(dim(1.0 - top), dim(1.0 - top * 0.8), dim(1.0 - top * 0.45));
  glass = mix(glass, u_fill, frost);

  // Shading inside the rim.
  float up = max(-dir.y, 0.0), down = max(dir.y, 0.0), left = max(-dir.x, 0.0), right = max(dir.x, 0.0);
  float inner = 0.1 * c;
  glass *= dim(1.0 - smoothstep(bevel * -0.19, bevel * -0.024, d)
    * (up + left * 0.6 + right * 0.3 + down * 0.15) * inner * 2.2);
  glass *= dim(1.0 - smoothstep(bevel * -0.73, bevel * -0.13, d) * left * inner * 2.0);
  float hx = (d + bevel * 0.45) / (bevel * 0.26);
  glass *= dim(1.0 - exp(-hx * hx) * (right * 0.9 + up * 0.5 + left * 0.4 + down * 0.3) * inner * 1.5);

  // The rim's light and the warmth gathered at the bottom.
  float w = max(1.1 / (u_k * u_unit), 1.0);
  float line = 1.0 - smoothstep(0.0, w * 1.6, abs(d + w * 1.8));
  float fall = exp(-(p.y / 30.0) * (p.y / 30.0));
  float studio = right * right * fall * 0.9 + down * down * 0.2 + left * left * 0.55 + up * up * 0.12;
  glass += line * studio * u_rim * c + pow(clamp(1.0 - normal.z, 0.0, 1.0), 6.0) * right * 0.02 * c;
  glass += vec3(1.0, 0.92, 0.86) * smoothstep(0.72, 0.98, 1.0 - h) * down * 0.08 * c;

  vec4 col = mix(outside, vec4(clamp(glass, 0.0, 1.0), 1.0), mask);
  // What lies on the flat fill comes with it.
  vec4 fg = texture(u_front, px / u_size) * mask * frost;
  o = fg + col * (1.0 - fg.a);
}`;

/** The drops of a stage. One context and two small textures, made when a stage first shows glass. */
export class Lens {
  private readonly canvas = document.createElement('canvas');
  private readonly gl: WebGL2RenderingContext | null;
  private readonly program: WebGLProgram | null = null;
  private readonly at = new Map<string, WebGLUniformLocation | null>();
  /** The pictures the shader reads: what is under the drop, and what lies on its fill. */
  private readonly back = document.createElement('canvas');
  private readonly front = document.createElement('canvas');
  private readonly textures: WebGLTexture[] = [];

  constructor() {
    const gl = this.canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
    });
    this.gl = gl;
    if (!gl) return;
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) return;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, 'a');
    gl.linkProgram(program);
    this.program = program;
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    for (let i = 0; i < 2; i++) {
      const tex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        i === 0 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.textures.push(tex);
    }
  }

  destroy(): void {
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }

  /** Draws `drop` on its canvas at `k` device px per CSS px, over `scene` (null: solid pieces). */
  draw(drop: LensDrop, scene: LensScene | null, k: number): void {
    const { shape, canvas, origin } = drop;
    const s = drop.size;
    const [hw, hh] = [shape.hw * s, shape.hh * s];
    // The canvas's box, at whole device px of the stage.
    const l = Math.floor((shape.cx - hw - PAD_X) * k);
    const t = Math.floor((shape.cy - hh - PAD_TOP) * k);
    // (Even, so the finer picture has a whole number of px too.)
    const w = Math.ceil((hw + PAD_X) * k + 1) * 2;
    const h = Math.ceil((2 * hh + PAD_TOP + PAD_BOTTOM) * k * 0.5 + 1) * 2;
    const ctx = canvas.getContext('2d');
    if (!ctx || hw < 0.5 || hh < 0.5) {
      canvas.style.visibility = 'hidden';
      return;
    }
    canvas.style.visibility = '';
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      canvas.style.width = `${w / k}px`;
      canvas.style.height = `${h / k}px`;
    } else ctx.clearRect(0, 0, w, h);
    canvas.style.transform = `translate(${l / k - origin[0]}px, ${t / k - origin[1]}px)`;
    if (scene && drop.clear > 0 && this.bend(drop, scene, [l, t, w, h], [hw, hh], k)) {
      ctx.drawImage(this.canvas, 0, this.canvas.height - h, w, h, 0, 0, w, h);
      return;
    }
    // Flat: the fill, and in it the row in the fill's ink.
    ctx.save();
    ctx.setTransform(k, 0, 0, k, -l, -t);
    ctx.beginPath();
    ctx.roundRect(shape.cx - hw, shape.cy - hh, 2 * hw, 2 * hh, Math.min(hw, hh));
    ctx.fillStyle = drop.fill;
    ctx.fill();
    ctx.clip();
    this.row(ctx, drop, drop.row.front);
    ctx.restore();
  }

  private row(ctx: CanvasRenderingContext2D, drop: LensDrop, picture: HTMLCanvasElement): void {
    const { scale } = drop.row;
    const [x, y] = drop.origin;
    ctx.drawImage(picture, x, y, picture.width / scale, picture.height / scale);
  }

  /** The clear drop into this one's own canvas, at its bottom left; false when it cannot. */
  private bend(
    drop: LensDrop,
    scene: LensScene,
    [l, t, w, h]: readonly [number, number, number, number],
    half: [number, number],
    k: number,
  ): boolean {
    const { gl, program } = this;
    if (!gl || !program || gl.isContextLost()) return false;
    const fine = k * LENS_FINE;
    const [pw, ph] = [w * LENS_FINE, h * LENS_FINE];
    const paint = (canvas: HTMLCanvasElement, run: (ctx: CanvasRenderingContext2D) => void) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      } else {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, pw, ph);
      }
      ctx.setTransform(fine, 0, 0, fine, -l * LENS_FINE, -t * LENS_FINE);
      run(ctx);
    };
    paint(this.back, (ctx) => {
      const { ground, tone } = scene;
      const box = [l / k, t / k, w / k + 1, h / k + 1] as const;
      ctx.fillStyle = tone.ground;
      ctx.fillRect(...box);
      if (ground) {
        const { canvas, scale } = ground;
        ctx.drawImage(canvas, 0, 0, canvas.width / scale, canvas.height / scale);
        ctx.globalAlpha = tone.veil;
        ctx.fillRect(...box);
        ctx.globalAlpha = 1;
      }
      for (const { canvas, box: b } of scene.pages) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(b.x, b.y, b.w, b.h);
        if (canvas.width > 0 && canvas.height > 0) ctx.drawImage(canvas, b.x, b.y, b.w, b.h);
      }
      scene.glass(ctx);
      this.row(ctx, drop, drop.row.under);
    });
    if (drop.clear < 1) paint(this.front, (ctx) => this.row(ctx, drop, drop.row.front));

    if (this.canvas.width < w || this.canvas.height < h) {
      this.canvas.width = Math.max(this.canvas.width, w);
      this.canvas.height = Math.max(this.canvas.height, h);
    }
    gl.useProgram(program);
    gl.viewport(0, 0, w, h);
    [this.back, this.front].forEach((picture, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[i] ?? null);
      if (i === 1 && drop.clear === 1) return;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
      if (i === 0) gl.generateMipmap(gl.TEXTURE_2D);
    });
    const { tone } = scene;
    gl.uniform1i(this.u('u_back'), 0);
    gl.uniform1i(this.u('u_front'), 1);
    gl.uniform2f(this.u('u_size'), w / k, h / k);
    gl.uniform2f(this.u('u_centre'), drop.shape.cx - l / k, drop.shape.cy - t / k);
    gl.uniform2f(this.u('u_half'), ...half);
    gl.uniform1f(this.u('u_k'), k);
    gl.uniform1f(this.u('u_unit'), 0.5 * drop.size);
    gl.uniform1f(this.u('u_fine'), Math.log2(fine / 4.54));
    gl.uniform1f(this.u('u_clear'), drop.clear);
    gl.uniform1f(this.u('u_shadow'), tone.shadow * 0.6);
    gl.uniform1f(this.u('u_rim'), tone.rim);
    gl.uniform3f(this.u('u_fill'), ...hexRgb(drop.fill));
    gl.uniform3f(this.u('u_shade'), ...hexRgb(tone.shadowColour));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  private u(name: string): WebGLUniformLocation | null {
    if (!this.at.has(name) && this.gl && this.program)
      this.at.set(name, this.gl.getUniformLocation(this.program, name));
    return this.at.get(name) ?? null;
  }
}
