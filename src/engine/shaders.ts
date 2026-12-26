export const FULLSCREEN_VERT = /* glsl */ `
in vec3 position;
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`

/**
 * One fragment per character cell. Decides which glyph goes there and in what color.
 * The screen, copied text and exported files are all read from this pass's output.
 */
export const CELL_FRAG = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;

layout(location = 0) out vec4 oCell;   // glyph index, tone, is outline, coverage
layout(location = 1) out vec4 oColor;  // sRGB, opacity

uniform sampler2D tLit;     // lit color, premultiplied by coverage
uniform sampler2D tGeo;     // normal, nearness
uniform sampler2D tAlbedo;
uniform sampler2D tPrev;
uniform sampler2D tPrevColor;
uniform sampler2D tGlyphs;

uniform ivec2 uSub;         // samples per cell
uniform ivec2 uGrid;        // cells
uniform ivec2 uSpare;       // of those, how many are outside the picture on each side
uniform vec2 uCellPx;
uniform int uRamp;
uniform int uEdgeStart;
uniform int uBackdrop;

uniform float uBrightness, uContrast, uGamma, uFloor, uLevels, uDither, uDepthFade;
uniform bool uInvert;
uniform bool uShape;
uniform float uSharpness, uSteady, uShimmer, uSeed, uTrail;
uniform int uOutline;       // 0 off, 1 over the fill, 2 only
uniform float uThreshold;

uniform int uColorMode;     // 0 solid, 1 tone, 2 gradient, 3 source, 4 iridescent
uniform vec3 uInk, uInk2, uPaper;
uniform vec3 uGradient;     // how far along it is: dot(vec3(cell, 1), uGradient)
uniform float uSaturation, uShadowFade;

float hash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}

float bayer(ivec2 c) {
  int x = c.x & 3, y = c.y & 3;
  int v = ((x ^ y) & 1) * 8 + (y & 1) * 4 + (((x ^ y) >> 1) & 1) * 2 + ((y >> 1) & 1);
  return (float(v) + 0.5) / 16.0 - 0.5;
}

float curve(float lum, float nearness) {
  // Ink coverage adds up as linear light, so this needs far less lift than sRGB would.
  float t = pow(max(lum, 0.0), 1.0 / 1.45) * uBrightness;
  t = clamp((t - 0.5) * uContrast + 0.5, 0.0, 1.0);
  t = pow(t, 1.0 / uGamma);
  t *= mix(1.0, smoothstep(0.0, 0.9, nearness), uDepthFade);
  if (uInvert) t = 1.0 - t;
  if (uLevels > 1.5) t = floor(min(t, 0.9999) * uLevels) / (uLevels - 1.0);
  return mix(uFloor, 1.0, t);
}

vec3 toSrgb(vec3 c) {
  c = max(c, 0.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

float luminance(vec3 srgb) { return dot(pow(srgb, vec3(2.2)), vec3(0.2126, 0.7152, 0.0722)); }

int glyphAt(int step) { return int(texelFetch(tGlyphs, ivec2(step, 2), 0).r + 0.5); }

vec4 feature(ivec2 p) {
  p = clamp(p, ivec2(0), uGrid * uSub - 1);
  float cov = texelFetch(tLit, p, 0).a;
  vec4 g = texelFetch(tGeo, p, 0);
  return vec4(g.xyz * 0.6, g.w * 2.5) * cov;
}

/** Strength and direction of creases and silhouettes crossing this cell. */
vec2 outline(ivec2 base) {
  vec2 scale = vec2(uSub) / uCellPx * min(uCellPx.x, uCellPx.y) * 0.25;
  float xx = 0.0, yy = 0.0, xy = 0.0, peak = 0.0;
  for (int j = 0; j < uSub.y; j++) {
    for (int i = 0; i < uSub.x; i++) {
      ivec2 p = base + ivec2(i, j);
      vec4 gx = (feature(p + ivec2(1, 0)) - feature(p - ivec2(1, 0))) * scale.x;
      vec4 gy = (feature(p + ivec2(0, 1)) - feature(p - ivec2(0, 1))) * scale.y;
      float x = dot(gx, gx), y = dot(gy, gy);
      xx += x; yy += y; xy += dot(gx, gy);
      peak = max(peak, x + y);
    }
  }
  return vec2(sqrt(peak), 0.5 * atan(2.0 * xy, xx - yy));
}

void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  ivec2 base = cell * uSub;

  float lum[6];
  float cov[6];
  for (int r = 0; r < 6; r++) { lum[r] = 0.0; cov[r] = 0.0; }
  vec3 albedo = vec3(0.0), normal = vec3(0.0);
  float nearness = 0.0, coverage = 0.0;

  for (int j = 0; j < uSub.y; j++) {
    int ry = 2 - (j * 3) / uSub.y;   // region 0 is top-left, texture rows run upwards
    for (int i = 0; i < uSub.x; i++) {
      ivec2 p = base + ivec2(i, j);
      vec4 lit = texelFetch(tLit, p, 0);
      vec4 geo = texelFetch(tGeo, p, 0);
      int r = ry * 2 + (i * 2) / uSub.x;
      lum[r] += dot(lit.rgb, vec3(0.2126, 0.7152, 0.0722));
      cov[r] += lit.a;
      albedo += texelFetch(tAlbedo, p, 0).rgb;
      normal += geo.xyz;
      nearness += geo.w;
      coverage += lit.a;
    }
  }

  float perRegion = float(uSub.x * uSub.y) / 6.0;
  float inv = 1.0 / max(coverage, 1e-4);
  albedo *= inv;
  nearness *= inv;
  coverage /= perRegion * 6.0;

  vec4 prev = texelFetch(tPrev, cell, 0);
  // Counted from the picture's corner, so it comes out the same with and without spare cells.
  ivec2 place = cell - uSpare;
  float noise = (hash(vec3(place, uSeed)) - 0.5) * uShimmer + bayer(place) * uDither * 0.4;

  float region[6];
  float tone = 0.0, peak = 0.0;
  for (int r = 0; r < 6; r++) {
    float t = curve(lum[r] / max(cov[r], 1e-4), nearness);
    region[r] = clamp(t + noise, 0.0, 1.0) * (cov[r] / perRegion);
    tone += region[r] / 6.0;
    peak = max(peak, region[r]);
  }

  int glyph = 0;
  float isEdge = 0.0;
  bool filled = coverage > 0.04 && uOutline != 2;

  if (filled) {
    if (uShape) {
      // Exaggerate differences inside the cell so edges pick glyphs that follow them.
      float s[6];
      float mean = 0.0, low = 1.0;
      for (int r = 0; r < 6; r++) {
        s[r] = peak * pow(region[r] / max(peak, 1e-4), uSharpness);
        mean += s[r] / 6.0;
        low = min(low, s[r]);
      }
      // Where the cell is evenly lit there is no shape to follow, so go by tone alone.
      // Otherwise centered glyphs like + and * would never be picked for flat areas.
      float shapeWeight = mix(0.06, 1.0, smoothstep(0.08, 0.45, peak - low));
      int last = int(prev.r * 255.0 + 0.5);
      float best = 1e9;
      for (int i = 0; i < uRamp; i++) {
        int g = glyphAt(i);
        vec4 a = texelFetch(tGlyphs, ivec2(g, 0), 0);
        vec4 b = texelFetch(tGlyphs, ivec2(g, 1), 0);
        float off = mean - b.z;
        vec4 d = vec4(s[0], s[1], s[2], s[3]) - a - off;
        vec2 e = vec2(s[4], s[5]) - b.xy - off;
        float cost = 6.0 * off * off + shapeWeight * (dot(d, d) + dot(e, e));
        if (g == last) cost *= 1.0 - uSteady;
        if (cost < best) { best = cost; glyph = g; }
      }
    } else {
      glyph = glyphAt(clamp(int(tone * float(uRamp)), 0, uRamp - 1));
    }
  }

  if (uOutline > 0) {
    vec2 o = outline(base);
    if (o.x > uThreshold && coverage > 0.02) {
      // The outline runs at right angles to the gradient.
      float a = mod(o.y + 1.5707963, 3.14159265) / 3.14159265;
      int dir = int(floor(a * 4.0 + 0.5)) % 4;             // 0 —, 1 /, 2 |, 3 backslash
      glyph = uEdgeStart + (dir == 0 ? 2 : dir == 1 ? 1 : dir == 2 ? 0 : 3);
      isEdge = 1.0;
      tone = 1.0;
      filled = true;
    }
  }

  vec3 color = uInk;
  if (uColorMode == 1) {
    color = mix(uInk2, uInk, smoothstep(0.0, 1.0, tone));
  } else if (uColorMode == 2) {
    color = mix(uInk, uInk2, clamp(dot(vec3(vec2(cell) + 0.5, 1.0), uGradient), 0.0, 1.0));
  } else if (uColorMode == 3) {
    color = toSrgb(albedo);
    float gray = dot(color, vec3(0.299, 0.587, 0.114));
    color = clamp(mix(vec3(gray), color, uSaturation), 0.0, 1.0);
    // Colors as dark or light as the paper can't be read, so ease those toward the ink.
    float a = luminance(color), b = luminance(uPaper);
    float ratio = (max(a, b) + 0.05) / (min(a, b) + 0.05);
    // Some of the color always stays, or half the letters would turn plain on light paper.
    color = mix(uInk, color, mix(0.4, 1.0, smoothstep(1.15, 2.6, ratio)));
  } else if (uColorMode == 4) {
    vec3 n = normalize(normal + 1e-5);
    float h = n.x * 0.35 + n.y * 0.5 + nearness * 0.4;
    vec3 rainbow = 0.5 + 0.5 * cos(6.2831853 * (h + vec3(0.0, 0.33, 0.67)));
    float gray = dot(rainbow, vec3(0.299, 0.587, 0.114));
    color = mix(uInk, clamp(mix(vec3(gray), rainbow, uSaturation), 0.0, 1.0), 0.75);
  }
  float opacity = mix(1.0, clamp(tone * 1.4, 0.12, 1.0), uShadowFade);

  // Leave a fading copy behind anything that moves away.
  float ghost = prev.g * uTrail - 0.004;
  if (uTrail > 0.0 && !filled && ghost > 0.03) {
    tone = ghost;
    glyph = glyphAt(clamp(int(ghost * float(uRamp)), 0, uRamp - 1));
    color = texelFetch(tPrevColor, cell, 0).rgb;
    opacity = clamp(ghost * 1.2, 0.1, 1.0);
    filled = true;
  }

  if (!filled) {
    glyph = uBackdrop;
    tone = 0.0;
    color = uInk;
    opacity = 0.35;
  }

  oCell = vec4(float(glyph) / 255.0, tone, isEdge, coverage);
  oColor = vec4(color, opacity);
}
`

/** Prints the chosen glyphs at full resolution, pixel for pixel from the atlas. */
export const PRINT_FRAG = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;

out vec4 outColor;
uniform sampler2D tCell, tColor, tAtlas;
uniform ivec2 uGrid, uCellSize, uOrigin;
uniform int uColumns;
uniform vec3 uPaper;
uniform float uPaperAlpha;
uniform bool uHardEdge;

void main() {
  vec4 bg = vec4(uPaper, 1.0) * uPaperAlpha;
  outColor = bg;
  ivec2 p = ivec2(gl_FragCoord.xy) - uOrigin;
  if (p.x < 0 || p.y < 0) return;
  ivec2 cell = p / uCellSize;
  if (cell.x >= uGrid.x || cell.y >= uGrid.y) return;
  int glyph = int(texelFetch(tCell, cell, 0).r * 255.0 + 0.5);
  if (glyph == 0) return;
  ivec2 q = p - cell * uCellSize;
  ivec2 at = ivec2(glyph % uColumns, glyph / uColumns) * uCellSize + ivec2(q.x, uCellSize.y - 1 - q.y);
  vec4 color = texelFetch(tColor, cell, 0);
  float ink = texelFetch(tAtlas, at, 0).a;
  if (uHardEdge) {
    // For GIF, where a pixel is either there or not: fade toward the paper color
    // instead, and keep no half-covered pixels that would show up as a halo.
    if (ink > 0.42) outColor = vec4(mix(uPaper, color.rgb, color.a), 1.0);
    return;
  }
  float a = ink * color.a;
  outColor = vec4(color.rgb, 1.0) * a + bg * (1.0 - a);
}
`
