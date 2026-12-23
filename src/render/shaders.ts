export const VERTEX = /* glsl */ `
precision highp float; precision highp int;
in vec3 position;           // unit quad: x,y in 0..1
in uvec4 aPosition;         // x, y, z, run
in uvec4 aLook;             // material, face, occlusion, touchesGround
#ifdef TURNED
in uint aFrame;             // row in the frame table
uniform sampler2D uFrames, uColours;
flat out vec4 vRoof, vWall;
#endif
uniform mat4 viewMatrix, projectionMatrix;
uniform float uUnit;        // size of one stored unit, in 2 m voxels
uniform float uSize;        // horizontal size of a cell, in stored units
uniform float uRise;        // height of one stored step: 1, or 0.25 for the close-up ground
flat out vec3 vNormal; out vec2 vLocal; out vec3 vWorld; out vec2 vCell; out float vOcclusion; out float vAbove;
flat out int vMaterial; flat out int vFace; flat out float vBottom; flat out vec2 vColumn; flat out int vPaint; flat out vec2 vStorey;
#ifdef TURNED
void main() {
  vec2 q = position.xy; ivec2 at = ivec2(int(aFrame & 1023u) * 2, int(aFrame >> 10));
  vec4 place = texelFetch(uFrames, at, 0), size = texelFetch(uFrames, at + ivec2(1, 0), 0);
  vRoof = texelFetch(uColours, at, 0); vWall = texelFetch(uColours, at + ivec2(1, 0), 0); vRoof.rgb = pow(vRoof.rgb, vec3(2.2)); vWall.rgb = pow(vWall.rgb, vec3(2.2));
  bool isPainted = aLook.x >= 128u;
  float cell = size.x, run = float(aPosition.w); int face = int(aLook.y);
  vec2 span = isPainted ? vec2(1.0) : vec2(aLook.zw), p = vec2(aPosition.xy); vec2 normal = vec2(0.0); float rise = float(aPosition.z);
  if (face == 0) p += q * span;
  else { rise += q.y * run; if (face == 1) { p += vec2(1.0, q.x * span.x); normal.x = 1.0; } else if (face == 2) { p.y += q.x * span.x; normal.x = -1.0; } else if (face == 3) { p += vec2(q.x * span.x, 1.0); normal.y = 1.0; } else { p.x += q.x * span.x; normal.y = -1.0; } }
  mat2 turn = mat2(place.z, place.w, -place.w, place.z);
  vec2 local = p * cell, flatNormal = turn * normal, ground = place.xy + turn * local;
  vWorld = vec3(ground.x, size.y + rise * cell, ground.y); vNormal = face == 0 ? vec3(0, 1, 0) : vec3(flatNormal.x, 0.0, flatNormal.y);
  vLocal = local + size.w; vCell = q; vOcclusion = 1.0; vAbove = size.z > 0.0 ? vWorld.y - size.y : 9.0;
  vMaterial = int(aLook.x); vFace = face; vBottom = vWorld.y; vColumn = vec2(aPosition.xy) + size.w; vPaint = int(aLook.z | (aLook.w << 8)); vStorey = size.yz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
#else
void main() {
  vec2 q = position.xy;
  bool isTerrain = uUnit == 1.0;
  bool isFine = uRise < 1.0;
  float z = isFine ? float(aPosition.z) * uRise : float(isTerrain ? aPosition.z & 255u : aPosition.z);
  vPaint = int(aLook.z | (aLook.w << 8)); vStorey = vec2(float(aPosition.z >> 8), isFine ? 0.0 : float(aLook.w >> 1) * 0.05);   // window anchor and storey height, in 2 m voxels
  vec3 p = vec3(aPosition.x, z, aPosition.y);
  float run = float(aPosition.w) * uRise, s = uSize;
  int face = int(aLook.y);
  vec2 corner = q;
  if (face == 0) p += vec3(q.x * s, 0.0, q.y * s);
  else if (face == 1) p += vec3(s, q.y * run, (1.0 - q.x) * s);
  else if (face == 2) p += vec3(0.0, q.y * run, q.x * s);
  else if (face == 3) p += vec3(q.x * s, q.y * run, s);
  else p += vec3((1.0 - q.x) * s, q.y * run, 0.0);
  uint shift = (q.x > 0.5 ? 2u : 0u) + (q.y > 0.5 ? 4u : 0u);
  vOcclusion = face == 0 && isTerrain ? 1.0 - 0.17 * float((aLook.z >> shift) & 3u) : 1.0;
  vAbove = isTerrain && (aLook.w & 1u) == 1u ? q.y * run * uUnit : 9.0;
  vWorld = p * uUnit; vCell = q; vMaterial = int(aLook.x); vFace = face; vBottom = z * uUnit; vColumn = vec2(aPosition.xy);
  vLocal = vWorld.xz; vNormal = face == 0 ? vec3(0, 1, 0) : face == 1 ? vec3(1, 0, 0) : face == 2 ? vec3(-1, 0, 0) : face == 3 ? vec3(0, 0, 1) : vec3(0, 0, -1);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
#endif`;

export const FRAGMENT = /* glsl */ `
precision highp float; precision highp int;
flat in vec3 vNormal; in vec2 vLocal; in vec3 vWorld; in vec2 vCell; in float vOcclusion; in float vAbove;
flat in int vMaterial; flat in int vFace; flat in float vBottom; flat in vec2 vColumn; flat in int vPaint; flat in vec2 vStorey;
uniform sampler2D uPaints, uPalette, uShade, uLight, uEdges;
uniform float uRise, uEdgeReach;
#ifdef CAR
flat in vec3 vTint;
#endif
#ifdef TURNED
flat in vec4 vRoof, vWall;
#endif
uniform vec2 uMapSize; uniform vec3 uSunDirection, uSunColour, uSkyColour, uViewForward;
uniform float uNight, uTime, uUnit;
uniform vec3 uSpotPosition[4]; uniform vec3 uSpotColour[4]; uniform float uSpotRadius[4];
uniform vec3 uFallsA, uFallsB;
out vec4 outColour;

float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
vec3 readLight(vec2 column) { vec3 l = texture(uLight, column / uMapSize).rgb; l = l * l * 2.0; return l / (1.0 + l * 0.55); }

vec3 paintWindows(vec3 colour, inout vec3 glow) {
  float along = vFace <= 2 ? vLocal.y : vLocal.x;
  // Rows follow the real storeys: the roll's floor count spread over the lidar height.
  float rise = (vWorld.y - vStorey.x) / vStorey.y;
  if (vStorey.y <= 0.0 || rise < 0.0) return colour;
  vec2 cell = vec2(floor(along), floor(rise)), f = vec2(fract(along), fract(rise));
  if (f.x < 0.24 || f.x > 0.76 || f.y < 0.28 || f.y > 0.74) return colour;
  float r = hash(cell + float(vFace) * 17.0 + floor(vColumn) * 0.37);
  if (r > 0.8) return colour;
  float lit = step(r, 0.27) * uNight;
  glow += lit * mix(vec3(1.0, 0.56, 0.2), vec3(1.0, 0.82, 0.56), hash(cell.yx + 3.0)) * (0.55 + 0.7 * hash(cell + 9.0));
  return mix(colour, vec3(0.05, 0.07, 0.1), 0.75);
}

/** Redraws pavement from its distance to the mapped edges, so kerbs run straight at any angle. */
vec3 paintPavement(int row, vec2 at, float blur) {
  vec2 uv = at / uMapSize; vec3 inside = (vec3(texture(uShade, uv).a, texture(uEdges, uv).rg) * 255.0 - 128.0) / 127.0 * uEdgeReach;   // road, parking, path
  vec3 cover = clamp(inside / blur + 0.5, 0.0, 1.0);
  vec3 colour = texelFetch(uPalette, ivec2(vMaterial == 9 ? 9 : 1, row), 0).rgb;
  colour = mix(colour, texelFetch(uPalette, ivec2(8, row), 0).rgb, cover.y); colour = mix(colour, texelFetch(uPalette, ivec2(3, row), 0).rgb, cover.z);
  return mix(colour, texelFetch(uPalette, ivec2(2, row), 0).rgb, cover.x);
}

void main() {
  vec3 normal = vNormal; float blur = max(0.02, length(fwidth(vWorld.xz)) * 0.7);
  bool isTop = vFace == 0;
  bool isHero = vMaterial >= 128 && vMaterial < 140, isBuilding = vMaterial >= 30 && vMaterial < 40, isTree = vMaterial == 20 || vMaterial == 21 || vMaterial == 24 || vMaterial == 25;
  vec3 colour = texelFetch(uPalette, ivec2(vMaterial, isTop ? 0 : 1), 0).rgb;
  vec3 glow = texelFetch(uPalette, ivec2(vMaterial, 2), 0).rgb * uNight;
  if (isHero) {
    colour = texelFetch(uPaints, ivec2(vPaint, 0), 0).rgb;
    if (vMaterial == 131) glow = mix(vec3(1.0, 0.56, 0.2), vec3(1.0, 0.82, 0.56), hash(floor(vWorld.zx * 0.25))) * 0.8 * uNight;
    if (vMaterial == 132) glow = colour * 1.5 * uNight;
    if (isTop) colour = mix(colour, vec3(0.8, 0.86, 0.94), vMaterial == 129 ? 0.35 : 0.82);   // snow settles on flat roofs, slides off steep ones
  }
#ifdef TURNED
  if (vRoof.a > 0.0 && (isBuilding || vMaterial == 40)) {
    if (isTop) colour = mix(colour, vRoof.rgb, 0.16);               // thin snow lets some roof through
    else if (vMaterial == 40) colour = mix(vRoof.rgb, colour, 0.2);  // the steps of a slope show bare shingles
    else if (vWall.a > 0.0) colour = mix(vec3(dot(vWall.rgb, vec3(0.3, 0.59, 0.11))), vWall.rgb, 0.68) * 0.86;   // the photos already hold sunlight; the scene adds its own
  }
#endif
#ifdef CAR
  if (vMaterial == 140) colour = vTint;
#endif
  bool isGround = uUnit == 1.0 && vMaterial < 20 && (uRise < 1.0 || vMaterial != 5);
  if (isGround && (vMaterial <= 3 || vMaterial == 8 || vMaterial == 9)) colour = paintPavement(isTop ? 0 : 1, vWorld.xz - normal.xz * 0.02, blur);
  float grain = hash(floor(vColumn) + float(vMaterial));
  float layer = hash(floor(vColumn) + floor(vWorld.y + 0.001) * 7.31);
  colour *= isTree ? 0.8 + 0.36 * (isTop ? grain : layer) : isBuilding && !isTop ? 0.97 : 0.95 + 0.07 * grain;
  if (isTree && isTop && grain > 0.46) colour = mix(colour, vec3(0.8, 0.86, 0.94), 0.75);   // snow caught in the canopy

  vec2 outside = vWorld.xz + normal.xz * 0.6;
  vec3 shade = texture(uShade, outside / uMapSize).rgb;
  float open = shade.g, lit = smoothstep(-0.6, 0.8, vWorld.y - shade.r * 255.0) * max(0.0, dot(normal, uSunDirection));
  float height = max(0.0, vWorld.y - shade.b * 255.0);
  float contact = isTop ? vOcclusion : mix(0.62, 1.0, smoothstep(0.0, 2.5, vAbove));
  float facing = isTop ? 1.0 : 0.56 + 0.16 * normal.x * normal.x;
  if (isGround && !isTop) { facing = mix(facing, 1.0, 0.45); contact = 1.0; }   // half-metre steps read as slopes, not walls
  if (isBuilding && !isTop) colour = paintWindows(colour, glow);

  vec3 street = readLight(outside) * exp(-max(0.0, height - 3.0) * 0.22);
  for (int i = 0; i < 4; i++) {
    vec3 to = uSpotPosition[i] - vWorld; float d = length(to) / uSpotRadius[i];
    street += uSpotColour[i] * exp(-d * d * 2.0) * (0.45 + 0.55 * max(0.0, dot(normal, normalize(to))));
  }
  vec3 light = uSkyColour * mix(0.3, 1.0, open) * facing * contact + uSunColour * lit * mix(0.7, 1.0, contact) + street * uNight * mix(0.6, 1.0, contact) * (isTop ? 1.0 : 0.85);

  if (vMaterial == 5 && isTop) {   // open water mirrors the lamps standing behind it, stretched toward the viewer
    vec2 back = normalize(uViewForward.xz); vec3 mirror = vec3(0);
    for (int i = 1; i <= 7; i++) mirror += readLight(vWorld.xz + back * float(i) * 3.2) / (1.0 + float(i) * 0.35);
    float ripple = 0.55 + 0.45 * sin(dot(floor(vWorld.xz), back) * 2.4 + hash(floor(vWorld.xz)) * 5.0 + uTime * 1.6);
    glow += mirror * 0.24 * ripple * uNight; glow += uSkyColour * 0.12;
  }
  if (vMaterial == 5 && !isTop && vAbove < 200.0) colour = mix(colour, vec3(0.8, 0.88, 0.94), 0.55);
  if (vMaterial == 64 || vMaterial == 65 || vMaterial == 76) {
    float streak = 0.7 + 0.45 * hash(vec2(floor((vFace <= 2 ? vWorld.z : vWorld.x) * 2.0), floor(vWorld.y * 2.0 + uTime * 9.0)));
    colour *= streak; if (vMaterial != 76) glow += (vMaterial == 64 ? uFallsA : uFallsB) * streak * uNight * 1.25; else glow *= streak;
  }
  if (vMaterial == 72) {
    float pick = floor(hash(floor(vWorld.xz * 0.5) + 4.0) * 5.0);
    vec3 bulb = pick < 1.0 ? vec3(1, 0.08, 0.05) : pick < 2.0 ? vec3(0.08, 0.9, 0.2) : pick < 3.0 ? vec3(0.12, 0.4, 1) : vec3(1, 0.7, 0.3);
    glow = bulb * 2.0 * uNight * (0.75 + 0.25 * sin(uTime * 2.0 + pick * 2.0 + vWorld.x));
  }
  // City hall is floodlit amber and the cathedral cool white, from the ground up.
  if ((vMaterial == 37 || vMaterial == 133) && !isTop) glow += vec3(1.0, 0.6, 0.2) * colour * 2.1 * uNight * exp(-height * 0.13);
  if ((vMaterial == 38 || vMaterial == 134) && !isTop) glow += vec3(0.8, 0.95, 0.88) * colour * 1.5 * uNight * exp(-height * 0.09);
  if (vMaterial == 90) { colour *= 0.75 + 0.25 * step(0.5, fract(vWorld.y / 8.0)); light = uSkyColour * facing + vec3(0.05); }
  outColour = vec4(colour * light + glow, 1.0);
}`;

/** Cars: a small box model in metres (x forward, y up, z right), placed and turned per instance. */
export const CAR_VERTEX = /* glsl */ `
precision highp float; precision highp int;
in vec3 position, aNormal; in vec2 aPart;   // part = material, face
in vec4 aPlace;             // x, height, y, heading; in 2 m voxels
in vec4 aShape;             // tint, height scale
uniform mat4 viewMatrix, projectionMatrix;
flat out vec3 vNormal; out vec2 vLocal; out vec3 vWorld; out vec2 vCell; out float vOcclusion; out float vAbove; flat out vec3 vTint;
flat out int vMaterial; flat out int vFace; flat out float vBottom; flat out vec2 vColumn; flat out int vPaint; flat out vec2 vStorey;
void main() {
  vec2 ahead = vec2(cos(aPlace.w), sin(aPlace.w)), right = vec2(-ahead.y, ahead.x), flatNormal = ahead * aNormal.x + right * aNormal.z;
  vec3 p = vec3(position.x, position.y * aShape.w, position.z) * 0.5; vec2 ground = aPlace.xz + ahead * p.x + right * p.z;
  vWorld = vec3(ground.x, aPlace.y + p.y, ground.y); vNormal = vec3(flatNormal.x, aNormal.y, flatNormal.y);
  vLocal = vWorld.xz; vCell = vec2(0.5); vOcclusion = 1.0; vAbove = 1.0 + p.y; vTint = aShape.rgb;
  vMaterial = int(aPart.x + 0.5); vFace = int(aPart.y + 0.5); vBottom = vWorld.y; vColumn = vec2(7.0); vPaint = 0; vStorey = vec2(0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  gl_Position.z += projectionMatrix[2][2] * 1.5;   // 3 m nearer in depth only: ground steps cannot swallow the car, walls still hide it
}`;

export const BEAM_VERTEX = /* glsl */ `
precision highp float;
in vec3 position; in vec4 aPlace;
uniform mat4 viewMatrix, projectionMatrix;
out vec2 vBeam;
void main() {
  vec2 ahead = vec2(cos(aPlace.w), sin(aPlace.w)), right = vec2(-ahead.y, ahead.x), p = aPlace.xz + ahead * (1.1 + position.x * 7.0) + right * position.y * 3.4;
  vBeam = vec2(position.x, position.y * 2.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(p.x, aPlace.y + 0.2, p.y, 1.0); gl_Position.z += projectionMatrix[2][2] * 1.4;
}`;

export const BEAM_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vBeam; uniform float uNight; out vec4 outColour;
void main() {
  float spread = 0.28 + 0.72 * vBeam.x, across = smoothstep(1.0, 0.0, abs(vBeam.y) / spread), along = smoothstep(0.0, 0.08, vBeam.x) * pow(max(0.0, 1.0 - vBeam.x), 1.5);
  outColour = vec4(vec3(1.0, 0.86, 0.62) * across * along * 0.34 * uNight, 1.0);
}`;
