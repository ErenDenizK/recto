/**
 * The drop (DSN-143): a selection's puck while it is held or slid, drawn over the controls as clear
 * glass that bends and magnifies what lies under it, and flat again as it lands. Sent by a tap it is
 * the flat fill all the way (DSN-154).
 *
 * What is under it is what is there: each frame the ground, the pages, the pieces' glass as just
 * drawn and the row of controls (`LensRow`) are painted into one small picture round the drop, and
 * a shader bends that. It is drawn on a context of its own, because the stage's glass lies under
 * the controls and this over them, and shown on a 2D canvas laid at whole device px in the piece.
 * All of it happens in the stage's own frame, so it is never a frame behind the glass; with no drop
 * nothing is drawn and nothing is kept on screen. Without WebGL, sent by a tap or under reduced
 * motion (`clear` 0), the drop is the flat fill with the row in its ink, painted in 2D.
 *
 * The optics are Liquid Glass UI's lens (glass-lens.tsx, and `main` in engine.ts, MIT; NOTICE.md):
 * the magnified middle, the bend at the rim, the split of colours, the inner shading, the rim's
 * light and the shadow. Ours: the bend reads outwards, so the piece's own edge is seen through the
 * drop; the body is clear and light; and landing, its fill pours out from round the icon.
 */
import type { PageSource, GroundSource } from './renderer';
import { floorBound, hexRgb } from './renderer';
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
  /** It is turning flat for good: its fill comes, where in an opening drop it goes. */
  readonly landing: boolean;
  /** How large it is of itself: a drop that appears grows from 0 to 1. */
  readonly size: number;
  /** The fill at rest: its size, CSS px, and its colour. */
  readonly rest: number;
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
/** Landing, the fill reaches the rim when this much of the glass is left: the drop is then flat. */
export const LENS_WHOLE = 0.3;

/**
 * The drop's body over what it lies on, by day and by night: a tint towards its `top` and its
 * `foot` (under the controls, so their ink stays as strong as it is), the light under its top edge
 * (`crown`), the shade inside its rim, the rim's line and the shadow under it. By day it is lighter
 * than the piece and has no colour of its own; by night, where light alone would leave it grey, it
 * is faintly blue.
 */
interface Look {
  readonly tint: string;
  readonly top: number;
  readonly foot: number;
  readonly crown: number;
  readonly shade: number;
  readonly rim: number;
  readonly shadow: number;
}
const DAY: Look = {
  tint: '255 255 255',
  top: 0.25,
  foot: 0,
  crown: 0.8,
  shade: 0.15,
  rim: 1,
  shadow: 0.12,
};
const NIGHT: Look = {
  tint: '88 146 246',
  top: 0.17,
  foot: 0.05,
  crown: 0.25,
  shade: 0.1,
  rim: 1,
  shadow: 0.18,
};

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
uniform float u_k, u_unit, u_fine, u_clear, u_shadow, u_landing;
uniform vec3 u_fill, u_shade;
// The light under its top edge, the shade inside its rim, the rim's line of light.
uniform vec3 u_body;
uniform sampler2D u_back, u_front;
out vec4 o;
// Round an icon: 22 px of the fill's 40, to its corners.
const float ICON = 32.0, WHOLE = ${LENS_WHOLE};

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
  float edge = 1.0 - smoothstep(0.0, bevel * 0.45, -d);

  // The bend: the middle magnified, and the rim reading outwards, so the edge of the piece and the
  // icons beside it are drawn in along it, small and whole, their colours a little apart.
  vec2 at = p / (0.12 * c * h + 1.0);
  vec2 bend = dir * 8.0 * c * pow(edge, 1.6);
  float split = 0.25 * c;
  float lod = max(1.2 * c * pow(edge, 1.3) + u_fine, 0.0);
  vec3 glass = vec3(back(at + bend * (1.0 + split), lod).r, back(at + bend, lod).g,
    back(at + bend * (1.0 - split), lod).b);

  // Light from above, gathered under its top edge.
  float crown = exp(-max(-d, 0.0) / 9.0) * smoothstep(0.1, -0.9, n.y);
  glass = mix(glass, vec3(1.0), clamp(u_body.x * crown, 0.0, 1.0) * c);

  // Shading inside the rim.
  float up = max(-dir.y, 0.0), down = max(dir.y, 0.0), left = max(-dir.x, 0.0), right = max(dir.x, 0.0);
  float inner = u_body.y * c;
  glass *= dim(1.0 - smoothstep(bevel * -0.19, bevel * -0.024, d)
    * (down + right * 0.7 + left * 0.5 + up * 0.2) * inner * 2.2);

  // The rim's light and the warmth gathered at the bottom.
  float w = max(1.1 / (u_k * u_unit), 1.0);
  float line = 1.0 - smoothstep(0.0, w * 1.6, abs(d + w * 1.8));
  float fall = exp(-(p.y / 30.0) * (p.y / 30.0));
  float studio = right * right * fall * 0.9 + down * down * 0.2 + left * left * 0.55 + up * up * 0.8;
  glass += line * studio * u_body.z * c + pow(clamp(1.0 - normal.z, 0.0, 1.0), 6.0) * right * 0.02 * c;
  glass += vec3(1.0, 0.92, 0.86) * smoothstep(0.72, 0.98, 1.0 - h) * down * 0.08 * c;

  // Opening, the fill drains into the middle; landing, it pours out to the rim, and what lies on it
  // turns to its ink. It begins as wide as an icon, so that the icon it lands on stands whole on
  // clear glass in one ink or on the fill in the other.
  float rim = max(u_half.x, u_half.y) / u_unit;
  float pour = u_landing > 0.0 ? mix(rim + 4.0, ICON, max(c - WHOLE, 0.0) / (1.0 - WHOLE))
    : (1.0 - c) * 1.1 * rim;
  float poured = (1.0 - smoothstep(pour - 4.0, pour, length(p))) * smoothstep(0.0, 0.1, 1.0 - c);
  glass = mix(glass, u_fill, poured);
  vec4 fg = texture(u_front, px / u_size) * poured;
  glass = fg.rgb + glass * (1.0 - fg.a);
  o = mix(outside, vec4(clamp(glass, 0.0, 1.0), 1.0), mask);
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

  /**
   * Draws one pixel that is never shown. A browser finishes a shader only when it is first drawn
   * with (0.1 s where WebGL runs in software): in a quiet moment, that is not the first hold's.
   */
  warm(): void {
    const { gl, program } = this;
    if (!gl || !program) return;
    gl.useProgram(program);
    gl.viewport(0, 0, 1, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.flush();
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
    const look = floorBound(scene.tone)[1] ? NIGHT : DAY;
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
        if (canvas.width > 0 && canvas.height > 0) ctx.drawImage(canvas, b.x, b.y, b.w, b.h);
        else ctx.fillRect(b.x, b.y, b.w, b.h);
      }
      scene.glass(ctx);
      // The drop's body: a little lighter than what it lies on, more towards its top. Under the
      // controls, so their ink stays as strong as it is.
      const { shape } = drop;
      const { tint, top, foot } = look;
      const body = ctx.createLinearGradient(0, shape.cy - shape.hh, 0, shape.cy + shape.hh);
      body.addColorStop(0, `rgb(${tint} / ${top * drop.clear})`);
      body.addColorStop(1, `rgb(${tint} / ${foot * drop.clear})`);
      ctx.fillStyle = body;
      ctx.fillRect(...box);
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
    gl.uniform1f(this.u('u_unit'), (drop.rest / 80) * drop.size);
    gl.uniform1f(this.u('u_fine'), Math.log2((fine * drop.rest) / 80 / 2.27));
    gl.uniform1f(this.u('u_clear'), drop.clear);
    gl.uniform1f(this.u('u_landing'), drop.landing ? 1 : 0);
    gl.uniform1f(this.u('u_shadow'), look.shadow);
    gl.uniform3f(this.u('u_body'), look.crown, look.shade, look.rim);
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
