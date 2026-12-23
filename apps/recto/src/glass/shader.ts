/** The glass shader (WebGL2, GLSL ES 3.00): fused rounded rects over the page canvases as textures. */
import { FROST, FROST_TAPS, HOVER, OPTICS } from './look';

/** How far past a body its shadow reaches, CSS px (offset, spread, and 3σ of the blur). */
export const SHADOW_REACH = OPTICS.shadowY + OPTICS.shadowSpread + OPTICS.shadowBlur * 1.5;

export const MAX_SHAPES = 4;
export const MAX_PAGES = 4;

const f = (n: number): string => (Number.isInteger(n) ? `${n}.0` : String(n));

export const VERTEX = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }`;

/**
 * Per pixel of a group's quad (CSS px, stage origin):
 * - the field: rounded-rect SDFs melted by a smooth minimum whose softness gathers about a neck
 *   point (the neck falloff is the reference's `blobSoft`, Liquid Glass UI engine.ts, MIT), so a
 *   bridge thins to a thread before it lets go; the normal is the fused field's gradient;
 * - outside: the drop shadow from the same field, as CSS draws box-shadow; inside: the convex-squircle bezel and
 *   Snell's law through its normal (Recto's glass-gpu/shaders.ts), a Gaussian frost of the
 *   backdrop (taps on a golden-angle spiral, each from a mip about as wide as the gap between
 *   taps: the reference's `frosted`, MIT), dispersion at the bezel only, saturate and
 *   brightness, the tint, a soft two-lobe rim light and fresnel glow (Recto's GLS-22), the press
 *   light (the reference's LIGHT), the pointer's light (HOVER: the rim leaning towards a mouse
 *   near the body and a soft sheen under it, GLS-32), and last the legibility floor over the whole body while it
 *   carries labels (GLS-31): each pixel mixed towards the floor tone just as far as the
 *   bound needs, so text keeps 4.5:1 and a disabled icon 3:1 whatever is beneath, in the body's
 *   own shape.
 * - the backdrop is the page canvases mapped by their on-stage boxes over the ground (its colour,
 *   or a texture when the app gives one).
 */
export const GLASS = `#version 300 es
precision highp float;
#define MAX_SHAPES ${MAX_SHAPES}
#define MAX_PAGES ${MAX_PAGES}
#define FROST_TAPS ${FROST_TAPS}
const float BEZEL = ${f(OPTICS.bezel)};
const float IOR = ${f(OPTICS.ior)};
const float DEPTH = ${f(OPTICS.depth)};
const float MAX_PULL = ${f(OPTICS.maxPull)};
const float CHROMA = ${f(OPTICS.chroma)};
const float RIM_W = ${f(OPTICS.rimWidth)};
const float FRESNEL = ${f(OPTICS.fresnel)};
const float SHADOW_Y = ${f(OPTICS.shadowY)};
const float SHADOW_SIGMA = ${f(OPTICS.shadowBlur / 2)};
const float SHADOW_SPREAD = ${f(OPTICS.shadowSpread)};
const float SHADOW_REACH = ${f(SHADOW_REACH)};
const float SIGMA_INK = ${f(FROST.sigmaInk)};
const float HOVER_LEAN = ${f(HOVER.lean)};
const float HOVER_GLINT = ${f(HOVER.glint)};
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

// The stage's size in device px, and the stage's device px at the drawing buffer's bottom-left
// corner (y down): the buffer holds one group's quad at a time.
uniform vec2 u_canvas;
uniform vec2 u_at;
uniform float u_dpr;
uniform vec3 u_ground;
// The ground as a texture over the stage, when the app gives one (x: on, y: log2 of its texture
// px per CSS px); otherwise the flat ground colour.
uniform sampler2D u_groundTex;
uniform vec2 u_groundOn;
// How far that texture steps back towards the ground colour.
uniform float u_groundVeil;
uniform vec3 u_paper;

uniform int u_count;
uniform vec4 u_rect[MAX_SHAPES];
uniform vec4 u_melt[MAX_SHAPES];
uniform vec4 u_look[MAX_SHAPES];

// How much the body carries labels now (0: none; a bud's content as it shows).
uniform float u_ink;

uniform vec3 u_tint;
uniform vec3 u_solid;
uniform vec2 u_floor;
uniform vec2 u_filter;
uniform float u_shadow;
uniform vec3 u_shadowCol;
uniform float u_rim;
uniform vec4 u_light;
uniform vec2 u_lightDir;
// The pointer's light: where the pointer is (CSS px), the sheen's radius and whiteness; and how
// far the rim leans towards it (0: not at all).
uniform vec4 u_hover;
uniform float u_lean;
uniform float u_alpha;

uniform int u_pageCount;
uniform vec4 u_page[MAX_PAGES];
uniform vec2 u_pageInfo[MAX_PAGES];
uniform sampler2D u_p0;
uniform sampler2D u_p1;
uniform sampler2D u_p2;
uniform sampler2D u_p3;

out vec4 o;

// Premultiplied: where a picture has nothing, what is behind it shows.
vec4 pageTexel(int i, vec2 uv, float lod) {
  if (i == 0) return textureLod(u_p0, uv, lod);
  if (i == 1) return textureLod(u_p1, uv, lod);
  if (i == 2) return textureLod(u_p2, uv, lod);
  return textureLod(u_p3, uv, lod);
}

// What lies under the glass at p: the pages over the ground. lodPx: log2 of the read's footprint
// in CSS px; soft: how far a page's edge is blended (a tap's footprint), so taps never band.
vec3 backdrop(vec2 p, float lodPx, float soft) {
  vec3 c = u_ground;
  if (u_groundOn.x > 0.5) {
    vec2 uv = clamp(p * u_dpr / u_canvas, vec2(0.0), vec2(1.0));
    c = textureLod(u_groundTex, uv, max(lodPx + u_groundOn.y, 0.0)).rgb;
    c = mix(c, u_ground, u_groundVeil);
  }
  for (int i = 0; i < MAX_PAGES; i++) {
    if (i >= u_pageCount) break;
    vec4 r = u_page[i];
    vec2 d = min(p - r.xy, r.xy + r.zw - p);
    float e = min(d.x, d.y);
    if (e < -soft - 0.5) continue;
    float cover = smoothstep(-soft - 0.5, soft + 0.5, e);
    vec4 pc = vec4(u_paper, 1.0);
    if (u_pageInfo[i].y > 0.5) {
      vec2 uv = clamp((p - r.xy) / r.zw, vec2(0.0), vec2(1.0));
      pc = pageTexel(i, uv, max(lodPx + log2(u_pageInfo[i].x), 0.0));
    }
    c = mix(c, pc.rgb + c * (1.0 - pc.a), cover);
  }
  return c;
}

// Gaussian frost of deviation sigma (CSS px): FROST_TAPS taps on a golden-angle spiral out to
// 2.5σ, Gaussian-weighted, each read from a mip about as wide as the gap between taps, so the
// mips do the rest of the blur (Liquid Glass UI's frosted(), engine.ts, MIT; fewer taps here).
vec3 frost(vec2 p, float sigma) {
  float lodPx = log2(sigma * 2.5 / sqrt(float(FROST_TAPS)) * 1.6);
  float soft = sigma * 0.45;
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int i = 0; i < FROST_TAPS; i++) {
    float fi = float(i) + 0.5;
    float r = sqrt(fi / float(FROST_TAPS)) * 2.5 * sigma;
    float a = fi * 2.39996323;
    float w = exp(-0.5 * r * r / (sigma * sigma));
    sum += backdrop(p + r * vec2(cos(a), sin(a)), lodPx, soft) * w;
    total += w;
  }
  return sum / total;
}

float sdRR(vec2 p, vec4 b, float r) {
  r = min(r, min(b.z, b.w));
  vec2 q = abs(p - b.xy) - b.zw + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float smin(float a, float b, float k) {
  if (k <= 1e-3) return min(a, b);
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

// The group's one body: each shape melts into the union before it; its softness peaks at its
// neck point and falls off away from it (the reference's peaked falloff, MIT).
float field(vec2 p) {
  float d = sdRR(p, u_rect[0], u_melt[0].x);
  for (int i = 1; i < MAX_SHAPES; i++) {
    if (i >= u_count) break;
    float di = sdRR(p, u_rect[i], u_melt[i].x);
    float k = u_melt[i].y;
    if (k > 0.0) {
      float n = length(p - u_melt[i].zw) / max(u_look[i].x, 1.0);
      k *= exp(0.2 - sqrt(n * n + 0.04));
    }
    d = smin(d, di, k);
  }
  return d;
}

// Frost and tint cover, blended between shapes by nearness so a bridge has no seam.
vec2 material(vec2 p) {
  float best = 1e5;
  float ds[MAX_SHAPES];
  for (int i = 0; i < MAX_SHAPES; i++) {
    if (i >= u_count) break;
    ds[i] = sdRR(p, u_rect[i], u_melt[i].x);
    best = min(best, ds[i]);
  }
  vec2 sum = vec2(0.0);
  float total = 0.0;
  for (int i = 0; i < MAX_SHAPES; i++) {
    if (i >= u_count) break;
    float w = exp(-max(ds[i] - best, 0.0) / 4.0);
    sum += w * u_look[i].yz;
    total += w;
  }
  return sum / total;
}

float bezelSlope(float inward) {
  if (inward <= 0.0 || inward >= BEZEL) return 0.0;
  float u = 1.0 - inward / BEZEL;
  float inside = max(1.0 - u * u * u * u, 1e-4);
  return min(2.0 * u * u * u / sqrt(inside), 11.43);
}

vec2 pull(vec3 n, float ior) {
  vec3 r = refract(vec3(0.0, 0.0, -1.0), n, 1.0 / ior);
  vec2 d = r.xy / max(-r.z, 1e-4) * DEPTH;
  float len = length(d);
  return len > MAX_PULL ? d * (MAX_PULL / len) : d;
}

float luma(vec3 c) {
  vec3 l = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
  return dot(l, LUMA);
}

void main() {
  vec2 p = vec2(u_at.x + gl_FragCoord.x, u_at.y - gl_FragCoord.y) / u_dpr;
  float d = field(p);
  if (d > SHADOW_REACH + 2.0) {
    o = vec4(0.0);
    return;
  }
  float aa = 0.7 / u_dpr;
  float fill = 1.0 - smoothstep(-aa, aa, d);
  // The drop shadow from the same body, as CSS draws box-shadow (offset, spread, then a Gaussian
  // of σ = blur / 2; the normal CDF by its logistic fit), so glass and solid pieces share one
  // recipe. It never shows under the glass.
  float shade = 0.0;
  if (fill < 1.0) {
    float ds = field(p - vec2(0.0, SHADOW_Y)) - SHADOW_SPREAD;
    shade = u_shadow / (1.0 + exp(1.702 * ds / SHADOW_SIGMA)) * (1.0 - fill);
  }
  if (fill <= 0.0) {
    o = vec4(u_shadowCol * shade, shade) * u_alpha;
    return;
  }

  float inward = max(-d, 0.0);
  vec2 g = vec2(0.0, -1.0);
  if (inward < max(BEZEL, RIM_W * 3.0)) {
    float e = 0.5;
    g = vec2(field(p + vec2(e, 0.0)) - field(p - vec2(e, 0.0)),
             field(p + vec2(0.0, e)) - field(p - vec2(0.0, e)));
    g = length(g) > 1e-5 ? normalize(g) : vec2(0.0, -1.0);
  }
  vec3 n = normalize(vec3(g * bezelSlope(inward), 1.0));
  vec2 look = material(p);

  // A body with labels frosts a little deeper, all of it, so no label sits on a patch.
  float ink = u_ink;
  float sigma = mix(look.x, max(look.x, SIGMA_INK), ink);

  vec2 q = p + pull(n, IOR);
  vec3 col = frost(q, sigma);
  // Dispersion at the bezel only: red and blue read a little apart along the pull.
  if (CHROMA > 0.0 && inward < BEZEL) {
    float spread = 0.08 * CHROMA;
    float lodPx = log2(sigma * 0.8) - 0.5;
    float soft = sigma * 0.45;
    vec3 c0 = backdrop(q, lodPx, soft);
    col.r += backdrop(p + pull(n, IOR - spread), lodPx, soft).r - c0.r;
    col.b += backdrop(p + pull(n, IOR + spread), lodPx, soft).b - c0.b;
  }
  float grey = dot(col, LUMA);
  col = clamp(mix(vec3(grey), col, u_filter.x) * u_filter.y, 0.0, 1.0);
  col = mix(col, u_tint, look.y);

  // Rim light: brighter towards the light, gone by 1 + RIM_W inside; fresnel across the bezel.
  // Both start inside the edge, so the outermost pixel is the body and the bright line never
  // widens the silhouette past its box.
  float inside = smoothstep(0.0, 1.0, inward);
  float rimBand = inside * (1.0 - smoothstep(1.0, 1.0 + RIM_W, inward));
  float lobe = pow(max(dot(g, u_lightDir), 0.0), 2.0) + 0.6 * pow(max(dot(g, -u_lightDir), 0.0), 2.0);
  // A pointer near the body: the rim's light comes a little from where it is, the same two lobes
  // aimed at it (Liquid Glass UI's cursor light, MIT).
  if (u_lean > 0.0) {
    vec2 to = u_hover.xy - p;
    vec2 aim = length(to) > 0.5 ? normalize(to) : u_lightDir;
    float aimed = pow(max(dot(g, aim), 0.0), 2.0) + 0.6 * pow(max(dot(g, -aim), 0.0), 2.0);
    lobe = mix(lobe, aimed, HOVER_LEAN * u_lean);
  }
  float fres = inside * pow(1.0 - clamp(inward / BEZEL, 0.0, 1.0), 3.0);
  // Near the pointer the rim catches its light too (a glint along the edge it is nearest).
  float glint = 0.0;
  if (u_lean > 0.0) {
    float t = max(1.0 - length(p - u_hover.xy) / max(u_hover.z, 1.0), 0.0);
    glint = HOVER_GLINT * u_lean * t * t;
  }
  col = clamp(col + u_rim * rimBand * (lobe * 0.9 + glint) + FRESNEL * u_rim * fres, 0.0, 1.0);

  // The press light (LIGHT): white laid over the glass, falling off evenly to its radius.
  if (u_light.w > 0.0) {
    float white = u_light.w * max(1.0 - length(p - u_light.xy) / max(u_light.z, 1.0), 0.0);
    col = mix(col, vec3(1.0), min(white, 1.0));
  }

  // The pointer's sheen: a soft white under the pointer, quieter than a press, falling off
  // smoothly to nothing at its radius.
  if (u_hover.w > 0.0) {
    float t = max(1.0 - length(p - u_hover.xy) / max(u_hover.z, 1.0), 0.0);
    col = mix(col, vec3(1.0), u_hover.w * t * t);
  }

  // The legibility floor, last, over the whole body: never lighter (light labels) or darker
  // (dark labels) than the bound, mixing towards the floor tone by the least that holds it,
  // found by halving (luminance is not linear in the mix) (GLS-31).
  if (ink > 0.0) {
    bool lightInk = u_floor.y > 0.5;
    float lum = luma(col);
    if (lightInk ? lum > u_floor.x : lum < u_floor.x) {
      float lo = 0.0;
      float hi = 1.0;
      for (int i = 0; i < 10; i++) {
        float mid = 0.5 * (lo + hi);
        float l = luma(mix(col, u_solid, mid));
        if (lightInk ? l <= u_floor.x : l >= u_floor.x) hi = mid;
        else lo = mid;
      }
      col = mix(col, mix(col, u_solid, hi), ink);
    }
  }
  float alpha = fill + shade * (1.0 - fill);
  o = vec4(col * fill + u_shadowCol * shade * (1.0 - fill), alpha) * u_alpha;
}`;
