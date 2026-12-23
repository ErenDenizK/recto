/**
 * The WebGL2 renderer: one context, the page canvases as textures keyed by their revision
 * (uploaded with mips only when redrawn, so glass over a page never lags it), and one scissored
 * triangle per group. A group whose shapes, look and backdrop did not change since the last frame
 * is not redrawn. Where WebGL runs on a GPU its canvas over the stage is the drawing, preserved
 * between frames. Where it runs in software the browser reads a shown WebGL canvas back whole in
 * every frame it changes (40 to 66 ms at 2880 × 1800), so there the canvas is hidden and each
 * group that changed is drawn at its corner and copied to a canvas of its own (PF-35). */
import { OPTICAL_GLASS_INSET } from '../design/system';
import { CONTRAST, CONTRAST_OFF, MAX_DPR, OPTICS } from './look';
import { GLASS, MAX_PAGES, MAX_SHAPES, SHADOW_REACH, VERTEX } from './shader';
import type { GlassGroup, Tone } from './shapes';

/**
 * A page as the app exposes it: its canvas, the revision of its bitmap and its box on the stage.
 * Where the canvas has nothing, what is behind it shows through.
 */
export interface PageSource {
  readonly canvas: HTMLCanvasElement;
  readonly revision: number;
  readonly box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

/**
 * The stage's ground as a canvas covering the stage, `scale` texture px per CSS px, for a ground
 * that is not flat. The system page's stage is flat and gives none; the glass then reads the
 * ground colour.
 */
export interface GroundSource {
  readonly canvas: HTMLCanvasElement;
  readonly revision: number;
  readonly scale: number;
}

interface PageTexture {
  tex: WebGLTexture;
  width: number;
  height: number;
  revision: number;
  used: number;
}

type Rgb = [number, number, number];
/** Device px: left, top, right, bottom (top-left origin). */
type Quad = [number, number, number, number];
const hit = (a: Quad, b: Quad): boolean => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
/** How far past a group's box the backdrop is read: the pull plus the frost's reach. */
const REACH = OPTICS.maxPull + 30;
/** A group's quad reaches this far past its shapes for the shadow. */
const SHADOW_PAD = SHADOW_REACH + 4;
/** The hidden canvas is sized in steps of this many px, so a turning pill rarely resizes it. */
const STEP = 128;
const stepped = (n: number): number => Math.max(STEP, Math.ceil(n / STEP) * STEP);

/** A group this frame: its quad (null when it shows nothing) and what it looks like. */
interface Item {
  readonly g: GlassGroup;
  readonly quad: Quad | null;
  readonly sig: string;
}

/** A group to draw this frame, and its own canvas when it has one. */
interface Todo {
  readonly g: GlassGroup;
  readonly quad: Quad;
  readonly shown: Shown | null;
}

/** A group's own canvas, as laid. */
interface Shown {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  sig: string;
  /** Its size and the transform it is laid with. */
  at: string;
  /** Where it lies, CSS px. */
  box: readonly [x: number, y: number, w: number, h: number];
}

/** '#rrggbb' to 0–1. */
export function hexRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.trim().slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Relative luminance (WCAG). */
export function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/**
 * The legibility floor (GLS-31): the glass luminance bound that keeps 4.5:1 against the label
 * inks (the first and the second) and 3:1 against the disabled ink, the strictest of the three,
 * and whether the labels are light (the glass must then stay darker than the bound, else lighter).
 */
export function floorBound(tone: Pick<Tone, 'label' | 'label2' | 'labelOff'>): [number, boolean] {
  const light = luminance(hexRgb(tone.label)) > 0.4;
  // A twentieth over each ratio: the drawn pixels are rounded to 8 bits.
  const keep = (colour: string, ratio: number) => {
    const l = luminance(hexRgb(colour));
    return light ? (l + 0.05) / (ratio + 0.05) - 0.05 : (ratio + 0.05) * (l + 0.05) - 0.05;
  };
  const bounds = [
    keep(tone.label, CONTRAST),
    keep(tone.label2, CONTRAST),
    keep(tone.labelOff, CONTRAST_OFF),
  ];
  const bound = light ? Math.min(...bounds) : Math.max(...bounds);
  return [Math.min(1, Math.max(0, bound)), light];
}

/** A rasteriser that runs on the CPU, by the name WebGL gives its renderer. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render driver/i;

/**
 * Whether WebGL here is drawn in software, and so the browser composites in software too: there
 * a shown WebGL canvas that changes is read back whole in each frame (PF-35). The renderer's
 * name says it where the browser gives it; where it does not, a context that asks to fail on a
 * major performance caveat is refused only in software.
 */
export function softwareGl(gl: WebGL2RenderingContext): boolean {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  if (info) return SOFTWARE.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)));
  const probe = document.createElement('canvas').getContext('webgl2', {
    failIfMajorPerformanceCaveat: true,
  });
  probe?.getExtension('WEBGL_lose_context')?.loseContext();
  return probe === null;
}

export class GlassRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly uniforms = new Map<string, WebGLUniformLocation | null>();
  private readonly textures = new Map<HTMLCanvasElement, PageTexture>();
  private readonly blank: WebGLTexture;
  private readonly maxTexture: number;
  /** Whether each group is shown on a canvas of its own: WebGL here is software (PF-35). */
  readonly own: boolean;
  private readonly prev = new Map<string, { sig: string; quad: Quad | null }>();
  private readonly shown = new Map<string, Shown>();
  private frameKey = '';
  private frame = 0;
  private ground: GroundSource | null = null;
  /** The stage's size as last drawn, CSS px. */
  private css: [number, number] = [0, 0];

  /** Throws when WebGL2 or the program is not there; the caller then renders solid. */
  constructor(
    readonly canvas: HTMLCanvasElement,
    onLost: () => void,
  ) {
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      // Kept between frames, so a group whose look and backdrop did not change is not redrawn.
      preserveDrawingBuffer: true,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
    });
    if (!gl) throw new Error('no WebGL2');
    this.gl = gl;
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      onLost();
    });
    this.program = this.compile();
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    this.blank = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.blank);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.maxTexture = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
    this.own = softwareGl(gl);
    // In software the canvas only draws; the groups show on canvases of their own.
    canvas.hidden = this.own;
  }

  destroy(): void {
    if (!this.gl.isContextLost()) {
      for (const t of this.textures.values()) this.gl.deleteTexture(t.tex);
    }
    this.textures.clear();
    for (const s of this.shown.values()) s.canvas.remove();
    this.shown.clear();
  }

  private compile(): WebGLProgram {
    const gl = this.gl;
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, GLASS],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('createShader failed');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new Error(`shader: ${gl.getShaderInfoLog(shader) ?? 'compile failed'}`);
      }
      gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, 'a');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`program: ${gl.getProgramInfoLog(program) ?? 'link failed'}`);
    }
    return program;
  }

  private u(name: string): WebGLUniformLocation | null {
    if (!this.uniforms.has(name)) {
      this.uniforms.set(name, this.gl.getUniformLocation(this.program, name));
    }
    return this.uniforms.get(name) ?? null;
  }

  /** The page's texture, uploaded (with mips, for the frost) only when its revision changed. */
  private texture(page: { canvas: HTMLCanvasElement; revision: number }): PageTexture | null {
    const gl = this.gl;
    const source = page.canvas;
    if (source.width === 0 || source.height === 0) return null;
    if (source.width > this.maxTexture || source.height > this.maxTexture) return null;
    let t = this.textures.get(source);
    if (t?.revision === page.revision && t.width === source.width && t.height === source.height) {
      t.used = this.frame;
      return t;
    }
    if (t?.width !== source.width || t.height !== source.height) {
      if (t) gl.deleteTexture(t.tex);
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      const levels = Math.floor(Math.log2(Math.max(source.width, source.height))) + 1;
      gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA8, source.width, source.height);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      t = { tex, width: source.width, height: source.height, revision: -1, used: this.frame };
      this.textures.set(source, t);
    }
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    t.revision = page.revision;
    t.used = this.frame;
    return t;
  }

  /** The ground behind the pages, or null for the flat ground colour. */
  setGround(ground: GroundSource | null): void {
    this.ground = ground;
  }

  /**
   * Draws the groups over the pages, in order (a later group lies over an earlier one); groups
   * whose shapes, look or backdrop did not change are kept as drawn. The stage's drawing size is
   * its CSS size times `dpr` (capped at MAX_DPR). Where WebGL is a GPU's, the shown canvas is the
   * drawing; in software, each group is copied to a canvas of its own (`own`, PF-35).
   */
  draw(groups: readonly GlassGroup[], pages: readonly PageSource[], tone: Tone, dpr: number): void {
    const gl = this.gl;
    const box = this.own ? this.canvas.parentElement : this.canvas;
    if (gl.isContextLost() || !box) return;
    this.frame++;
    const scale = Math.min(Math.max(dpr, 1), MAX_DPR);
    const cssW = box.clientWidth || 1;
    const cssH = box.clientHeight || 1;
    const width = Math.max(1, Math.round(cssW * scale));
    const height = Math.max(1, Math.round(cssH * scale));
    const k = width / cssW;
    this.css = [cssW, cssH];
    const ground = this.ground;
    const frameKey = `${width}x${height}:${JSON.stringify(tone)}:${ground ? ground.revision : '-'}`;
    const full = frameKey !== this.frameKey;
    this.frameKey = frameKey;
    const items = groups.map((g) => {
      const quad = quadOf(g, k, width, height);
      const under = quad ? pages.filter((p) => overlaps(p, quad, k)) : [];
      const sig = JSON.stringify([
        g,
        under.map((p) => [p.box.x, p.box.y, p.box.w, p.box.h, p.revision]),
      ]);
      return { g, quad, sig };
    });
    const todo = this.own ? this.toOwn(items, full) : this.toShown(items, full, width, height);
    if (todo.length === 0) return;
    gl.enable(gl.SCISSOR_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.program);
    gl.uniform2f(this.u('u_canvas'), width, height);
    gl.uniform1f(this.u('u_dpr'), k);
    gl.uniform3fv(this.u('u_ground'), hexRgb(tone.ground));
    // The ground's texture is bound per group, after the pages (an upload binds on the active unit).
    const groundTex = ground ? this.texture(ground) : null;
    gl.uniform1i(this.u('u_groundTex'), MAX_PAGES);
    gl.uniform2f(this.u('u_groundOn'), groundTex ? 1 : 0, ground ? Math.log2(ground.scale) : 0);
    gl.uniform1f(this.u('u_groundVeil'), tone.veil);
    gl.uniform3f(this.u('u_paper'), 1, 1, 1);
    gl.uniform2f(this.u('u_lightDir'), Math.sin(OPTICS.light), -Math.cos(OPTICS.light));
    const [bound, light] = floorBound(tone);
    gl.uniform3fv(this.u('u_tint'), hexRgb(tone.tint));
    gl.uniform3fv(this.u('u_solid'), hexRgb(tone.floor));
    gl.uniform2f(this.u('u_floor'), bound, light ? 1 : 0);
    gl.uniform2f(this.u('u_filter'), tone.saturate, tone.brightness);
    gl.uniform1f(this.u('u_shadow'), tone.shadow);
    gl.uniform3fv(this.u('u_shadowCol'), hexRgb(tone.shadowColour));
    gl.uniform1f(this.u('u_rim'), tone.rim);
    if (this.own) {
      // The hidden canvas holds the largest group drawn this frame, at its top-left corner.
      const w = stepped(Math.max(...todo.map((t) => t.quad[2] - t.quad[0])));
      const h = stepped(Math.max(...todo.map((t) => t.quad[3] - t.quad[1])));
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      for (const { g, quad, shown } of todo) {
        const qw = quad[2] - quad[0];
        const qh = quad[3] - quad[1];
        gl.scissor(0, h - qh, qw, qh);
        gl.clear(gl.COLOR_BUFFER_BIT);
        // The stage's device px at the hidden canvas's bottom-left corner, y down.
        gl.uniform2f(this.u('u_at'), quad[0], quad[1] + h);
        this.drawGroup(g, quad, pages, groundTex, k);
        if (shown) this.copy(shown, quad, k);
      }
    } else {
      gl.uniform2f(this.u('u_at'), 0, height);
      for (const { g, quad } of todo) {
        gl.scissor(quad[0], height - quad[3], quad[2] - quad[0], quad[3] - quad[1]);
        this.drawGroup(g, quad, pages, groundTex, k);
      }
    }
    // Textures of canvases gone, or not under glass for a while, go.
    for (const [canvas, t] of this.textures) {
      if (!canvas.isConnected || this.frame - t.used > 240) {
        gl.deleteTexture(t.tex);
        this.textures.delete(canvas);
      }
    }
  }

  /**
   * The shown canvas is the drawing: it is kept between frames, the regions of the groups that
   * changed are cleared, and a group those regions touch is drawn again too.
   */
  private toShown(items: readonly Item[], full: boolean, width: number, height: number): Todo[] {
    const gl = this.gl;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    const dirty = items.map(() => full);
    const clears: Quad[] = [];
    const seen = new Set<string>();
    items.forEach((it, i) => {
      seen.add(it.g.key);
      const before = this.prev.get(it.g.key);
      if (before?.sig !== it.sig) dirty[i] = true;
      if (dirty[i]) {
        if (before?.quad) clears.push(before.quad);
        if (it.quad) clears.push(it.quad);
      }
    });
    for (const [key, before] of this.prev)
      if (!seen.has(key) && before.quad) clears.push(before.quad);
    // A clean group that a cleared region touches is redrawn too.
    let grew = true;
    while (grew) {
      grew = false;
      items.forEach((it, i) => {
        const quad = it.quad;
        if (dirty[i] || !quad) return;
        if (clears.some((c) => hit(c, quad))) {
          dirty[i] = true;
          clears.push(quad);
          grew = true;
        }
      });
    }
    this.prev.clear();
    for (const it of items) this.prev.set(it.g.key, { sig: it.sig, quad: it.quad });
    gl.clearColor(0, 0, 0, 0);
    if (full) {
      gl.disable(gl.SCISSOR_TEST);
      gl.clear(gl.COLOR_BUFFER_BIT);
    } else {
      gl.enable(gl.SCISSOR_TEST);
      for (const c of clears) {
        gl.scissor(c[0], height - c[3], c[2] - c[0], c[3] - c[1]);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
    }
    const todo: Todo[] = [];
    items.forEach((it, i) => {
      if (dirty[i] && it.quad) todo.push({ g: it.g, quad: it.quad, shown: null });
    });
    return todo;
  }

  /**
   * Each group has a canvas of its own beside the hidden one, in draw order; a group is drawn
   * only when it changed, and a group gone takes its canvas with it (PF-35).
   */
  private toOwn(items: readonly Item[], full: boolean): Todo[] {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
    this.gl.clearColor(0, 0, 0, 0);
    const todo: Todo[] = [];
    const seen = new Set<string>();
    let after: Element = this.canvas;
    for (const { g, quad, sig } of items) {
      if (!quad) continue;
      seen.add(g.key);
      let shown = this.shown.get(g.key);
      if (!shown) {
        const canvas = document.createElement('canvas');
        canvas.dataset.glassGroup = g.key;
        canvas.style.position = 'absolute';
        canvas.style.left = '0';
        canvas.style.top = '0';
        canvas.style.transformOrigin = '0 0';
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('no 2d context');
        shown = { canvas, ctx, sig: '', at: '', box: [0, 0, 0, 0] };
        this.shown.set(g.key, shown);
      }
      if (after.nextElementSibling !== shown.canvas) after.after(shown.canvas);
      after = shown.canvas;
      if (full || shown.sig !== sig) {
        shown.sig = sig;
        todo.push({ g, quad, shown });
      }
    }
    for (const [key, s] of this.shown) {
      if (seen.has(key)) continue;
      s.canvas.remove();
      this.shown.delete(key);
    }
    return todo;
  }

  /** Copies a group from the hidden canvas's corner to its own canvas, and lays that at its quad. */
  private copy(shown: Shown, quad: Quad, k: number): void {
    const qw = quad[2] - quad[0];
    const qh = quad[3] - quad[1];
    const { canvas, ctx } = shown;
    if (canvas.width !== qw || canvas.height !== qh) {
      canvas.width = qw;
      canvas.height = qh;
    }
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(this.canvas, 0, 0, qw, qh, 0, 0, qw, qh);
    const at = `${qw}x${qh} translate(${quad[0] / k}px, ${quad[1] / k}px) scale(${1 / k})`;
    if (shown.at !== at) {
      // Laid by a transform, as one canvas over the stage was: a box at a fraction of a pixel
      // would be snapped to whole pixels inside a scaled stage, and the glass would shift.
      canvas.style.width = `${qw}px`;
      canvas.style.height = `${qh}px`;
      canvas.style.transform = at.slice(at.indexOf(' ') + 1);
      shown.at = at;
      shown.box = [quad[0] / k, quad[1] / k, qw / k, qh / k];
    }
  }

  /** Paints the glass as last drawn on `ctx`, whose unit is a CSS px of the stage (the drop's, DSN-143). */
  paint(ctx: CanvasRenderingContext2D): void {
    if (this.own) for (const s of this.shown.values()) ctx.drawImage(s.canvas, ...s.box);
    else ctx.drawImage(this.canvas, 0, 0, ...this.css);
  }

  private drawGroup(
    group: GlassGroup,
    quad: Quad,
    pages: readonly PageSource[],
    groundTex: PageTexture | null,
    k: number,
  ): void {
    const gl = this.gl;
    const shapes = group.shapes.slice(0, MAX_SHAPES);

    // The pages under the quad (with room for the pull and the frost's reach).
    const under = pages.filter((p) => overlaps(p, quad, k)).slice(0, MAX_PAGES);
    const boxes = new Float32Array(MAX_PAGES * 4);
    const infos = new Float32Array(MAX_PAGES * 2);
    under.forEach((page, i) => {
      // Its unit first: an upload binds on the active one, and would take the page's before it.
      gl.activeTexture(gl.TEXTURE0 + i);
      const tex = this.texture(page);
      gl.bindTexture(gl.TEXTURE_2D, tex?.tex ?? this.blank);
      boxes.set([page.box.x, page.box.y, page.box.w, page.box.h], i * 4);
      infos.set([tex ? tex.width / Math.max(page.box.w, 1) : 1, tex ? 1 : 0], i * 2);
    });
    for (let i = under.length; i < MAX_PAGES; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.blank);
    }
    gl.activeTexture(gl.TEXTURE0 + MAX_PAGES);
    gl.bindTexture(gl.TEXTURE_2D, groundTex?.tex ?? this.blank);
    for (let i = 0; i < MAX_PAGES; i++) gl.uniform1i(this.u(`u_p${i}`), i);
    gl.uniform1i(this.u('u_pageCount'), under.length);
    gl.uniform4fv(this.u('u_page'), boxes);
    gl.uniform2fv(this.u('u_pageInfo'), infos);

    const rect = new Float32Array(MAX_SHAPES * 4);
    const melt = new Float32Array(MAX_SHAPES * 4);
    const look = new Float32Array(MAX_SHAPES * 4);
    // Drawn inside its box by the optical correction (system.ts), so glass does not read larger
    // than the solid button beside it.
    const inset = OPTICAL_GLASS_INSET;
    shapes.forEach((s, i) => {
      rect.set([s.cx, s.cy, Math.max(s.hw - inset, 0), Math.max(s.hh - inset, 0)], i * 4);
      melt.set([Math.max(s.r - inset, 0), s.k, s.neckX, s.neckY], i * 4);
      look.set([s.neckW, s.sigma, s.tintAlpha, 0], i * 4);
    });
    gl.uniform1i(this.u('u_count'), shapes.length);
    gl.uniform4fv(this.u('u_rect'), rect);
    gl.uniform4fv(this.u('u_melt'), melt);
    gl.uniform4fv(this.u('u_look'), look);

    gl.uniform1f(this.u('u_ink'), group.ink);

    gl.uniform4fv(this.u('u_light'), group.light);
    gl.uniform4fv(this.u('u_hover'), group.hover ?? [0, 0, 0, 0]);
    gl.uniform1f(this.u('u_lean'), group.lean ?? 0);
    gl.uniform1f(this.u('u_alpha'), group.alpha);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

/** A group's scissor quad in device px (top-left origin), padded for its shadow. */
function quadOf(group: GlassGroup, k: number, width: number, height: number): Quad | null {
  const shapes = group.shapes.slice(0, MAX_SHAPES);
  if (shapes.length === 0) return null;
  let l = Infinity;
  let t = Infinity;
  let r = -Infinity;
  let b = -Infinity;
  for (const s of shapes) {
    l = Math.min(l, s.cx - s.hw);
    t = Math.min(t, s.cy - s.hh);
    r = Math.max(r, s.cx + s.hw);
    b = Math.max(b, s.cy + s.hh);
  }
  const q: Quad = [
    Math.max(0, Math.floor((l - SHADOW_PAD) * k)),
    Math.max(0, Math.floor((t - SHADOW_PAD) * k)),
    Math.min(width, Math.ceil((r + SHADOW_PAD) * k)),
    Math.min(height, Math.ceil((b + SHADOW_PAD) * k)),
  ];
  return q[2] <= q[0] || q[3] <= q[1] ? null : q;
}

function overlaps(p: PageSource, q: Quad, k: number): boolean {
  const { x, y, w, h } = p.box;
  return (
    x + w > q[0] / k - REACH &&
    x < q[2] / k + REACH &&
    y + h > q[1] / k - REACH &&
    y < q[3] / k + REACH
  );
}
