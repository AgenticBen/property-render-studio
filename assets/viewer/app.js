import * as THREE from 'https://unpkg.com/three@0.185.1/build/three.module.js';
import { OrbitControls } from 'https://unpkg.com/three@0.185.1/examples/jsm/controls/OrbitControls.js';

const P = window.PROPERTY;
const CTX = window.CONTEXT || { roads: [], streams: [], waterbodies: [] };
const W = P.extent_ft.width, D = P.extent_ft.height;
const COLS = P.cols, ROWS = P.rows;
const EMIN = P.elev.min;
const CELL_W = W / (COLS - 1), CELL_D = D / (ROWS - 1);
const CELL_ACRES = (CELL_W * CELL_D) / 43560;
const el = id => document.getElementById(id);

/* ============================================================ scene */
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xd9e6f2);
scene.fog = new THREE.Fog(0xd9e6f2, W * 1.6, W * 4.5);
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 5, 60000);
camera.position.set(W * 0.10, 1900, D * 0.95);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
el('app').appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.47;
controls.minDistance = 200; controls.maxDistance = 22000;
controls.enablePan = true; controls.screenSpacePanning = false;
controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
// The scroll wheel dollies toward whatever is under the cursor instead of toward
// the pivot. Without this you can only ever zoom into the middle of the parcel,
// which is exactly wrong when the thing you want to look at is a corner of it.
controls.zoomToCursor = true;
const MIDY = (P.elev.min + P.elev.max) / 2;
controls.target.set(0, MIDY, 0);

const sun = new THREE.DirectionalLight(0xfff2dd, 2.5);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 100; sun.shadow.camera.far = 14000;
sun.shadow.camera.left = -W * 0.8; sun.shadow.camera.right = W * 0.8;
sun.shadow.camera.top = D * 0.8; sun.shadow.camera.bottom = -D * 0.8;
scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(0xbcd8f0, 0x5a6a4a, 1.05));
let sunAz = 292, sunEl = 34;
function placeSun() {
  const a = THREE.MathUtils.degToRad(sunAz), e = THREE.MathUtils.degToRad(sunEl);
  sun.position.set(Math.cos(a) * Math.cos(e) * 6000, Math.sin(e) * 6000, Math.sin(a) * Math.cos(e) * 6000);
}
placeSun();

/* ========================================================== terrain */
function heightAt(u, v) {
  const x = THREE.MathUtils.clamp(u, 0, 1) * (COLS - 1);
  const y = THREE.MathUtils.clamp(v, 0, 1) * (ROWS - 1);
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, COLS - 1), y1 = Math.min(y0 + 1, ROWS - 1);
  const fx = x - x0, fy = y - y0, h = P.h;
  const a = h[y0 * COLS + x0], b = h[y0 * COLS + x1];
  const c = h[y1 * COLS + x0], d = h[y1 * COLS + x1];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}
const worldToUV = (x, z) => [x / W + 0.5, z / D + 0.5];
const uvToWorld = (u, v) => [(u - 0.5) * W, (v - 0.5) * D];
const groundAt = (x, z) => { const [u, v] = worldToUV(x, z); return heightAt(u, v); };
const bw = P.bbox[0], bs = P.bbox[1], be = P.bbox[2], bn = P.bbox[3];
const lonlatToWorld = (lon, lat) => uvToWorld((lon - bw) / (be - bw), (bn - lat) / (bn - bs));
function worldToLonLat(x, z) {
  const uv = worldToUV(x, z);
  return [bw + uv[0] * (be - bw), bn - uv[1] * (bn - bs)];
}

const geo = new THREE.PlaneGeometry(W, D, COLS - 1, ROWS - 1);
geo.rotateX(-Math.PI / 2);
{
  const pos = geo.attributes.position, colors = [];
  const lo = new THREE.Color(0x6f8f57), hi = new THREE.Color(0xa8ad72), rock = new THREE.Color(0x8d8b7a);
  for (let i = 0; i < pos.count; i++) {
    const h = P.h[Math.floor(i / COLS) * COLS + (i % COLS)];
    pos.setY(i, h);
    const c = lo.clone().lerp(hi, THREE.MathUtils.clamp((h - EMIN) / Math.max(1, P.elev.relief) * 1.15, 0, 1));
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal, ca = geo.attributes.color;
  for (let i = 0; i < pos.count; i++) {
    const steep = 1 - nrm.getY(i);
    if (steep > 0.12) {
      const c = new THREE.Color(ca.getX(i), ca.getY(i), ca.getZ(i));
      c.lerp(rock, Math.min(1, (steep - 0.12) * 3.2));
      ca.setXYZ(i, c.r, c.g, c.b);
    }
  }
}
const terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
  vertexColors: true, flatShading: true, roughness: 0.96 }));
terrain.receiveShadow = true; scene.add(terrain);
{
  const sk = new THREE.Mesh(new THREE.BoxGeometry(W, 400, D),
    new THREE.MeshStandardMaterial({ color: 0x6b6152, roughness: 1, flatShading: true }));
  sk.position.y = EMIN - 200; scene.add(sk);
}

/* ============================================================ trees */
const treeGroup = new THREE.Group(); scene.add(treeGroup);
let treeData = [];
/* ------------------------------------------------------------ trees */
// Two jobs in one slider. Below 100% it thins the surveyed trees, because the
// canopy model has a survey date and timber gets cut. Above 100% it plants new
// ones on open ground inside the property line, because the same dataset misses
// growth, and because some parcels simply read as too bare next to current
// aerial imagery. All the way up is a fully wooded property.
//
// New trees are invented and are marked as such. They only ever go INSIDE the
// line - filling in the neighbour's field would be a lie about someone else's
// land, and it would show up in the render.
const FILL_SPACING = 34;            // ft between planted trees, roughly a closed canopy
let treeFill = 1.0;                 // 0..2  (1.0 = exactly what the survey says)
let FILLPTS = null;                 // candidate positions, computed once per boundary
let HSORT = null;                   // the property's real tree heights, sorted

function heightPool() {
  if (HSORT) return HSORT;
  HSORT = P.th.length ? P.th.slice().sort((a, b) => a - b) : [55];
  return HSORT;
}

// Where could a tree go that has not got one already? Grid the property, drop
// anything outside the line, then drop anything already occupied. The occupancy
// test is a hash bucket lookup rather than a scan, or this is O(n*m) and the
// slider stalls for seconds on a big parcel.
function buildFillPoints() {
  const R = RINGW.length ? RINGW : ringWorld();
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of R) {
    if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
    if (p[1] < minZ) minZ = p[1]; if (p[1] > maxZ) maxZ = p[1];
  }
  const CELL = FILL_SPACING;
  const occupied = new Set();
  const key = (x, z) => (Math.floor(x / CELL) + 4096) * 16384 + (Math.floor(z / CELL) + 4096);
  for (let i = 0; i < P.tu.length; i++) {
    const wc = uvToWorld(P.tu[i], P.tv[i]);
    occupied.add(key(wc[0], wc[1]));
  }
  const pts = [];
  let n = 0;
  for (let z = minZ; z <= maxZ; z += FILL_SPACING) {
    for (let x = minX; x <= maxX; x += FILL_SPACING) {
      // Jitter off the lattice, deterministically. A perfect grid of trees is
      // the single most obvious tell that a forest was generated.
      const s1 = Math.sin(n * 12.9898) * 43758.5453;
      const s2 = Math.sin(n * 78.233) * 24634.6345;
      n++;
      const jx = x + ((s1 - Math.floor(s1)) - 0.5) * FILL_SPACING * 0.85;
      const jz = z + ((s2 - Math.floor(s2)) - 0.5) * FILL_SPACING * 0.85;
      if (occupied.has(key(jx, jz))) continue;
      if (!inRing(jx, jz)) continue;
      const dEdge = distToRing(jx, jz);
      if (dEdge < 18) continue;
      // Thin out over the last 130 ft so the planted forest fades into the
      // boundary instead of stopping at it in a dead straight line. Trees do
      // not know where the property line is, and a render that says otherwise
      // reads as fake immediately.
      if (dEdge < 130) {
        const s3 = Math.sin(n * 5.771) * 43758.5453;
        if ((s3 - Math.floor(s3)) > dEdge / 130) continue;
      }
      pts.push([jx, jz]);
    }
  }
  // Deterministic shuffle, so pushing the slider up ADDS trees to the ones
  // already there instead of rearranging the whole forest under the client.
  for (let i = pts.length - 1; i > 0; i--) {
    const r = Math.sin(i * 91.7) * 43758.5453;
    const j = Math.floor((r - Math.floor(r)) * (i + 1));
    const t = pts[i]; pts[i] = pts[j]; pts[j] = t;
  }
  FILLPTS = pts;
  return pts;
}

function buildTrees() {
  treeGroup.clear(); treeData = [];

  const thin = Math.min(1, treeFill);
  const step = thin >= 1 ? 1 : Math.max(1, Math.round(1 / thin));
  const real = [];
  for (let i = 0; i < P.tu.length; i += step) real.push(i);

  // Everything past 100% is planted. 200% is every open spot inside the line.
  let fill = [];
  if (treeFill > 1.001) {
    if (!FILLPTS) buildFillPoints();
    const want = Math.round(FILLPTS.length * Math.min(1, treeFill - 1));
    fill = FILLPTS.slice(0, want);
  }

  const n = real.length + fill.length;
  const trunkG = new THREE.CylinderGeometry(1.1, 1.6, 1, 5); trunkG.translate(0, .5, 0);
  const canG = new THREE.ConeGeometry(1, 1, 6); canG.translate(0, .5, 0);
  const trunks = new THREE.InstancedMesh(trunkG,
    new THREE.MeshStandardMaterial({ color: 0x5a4634, roughness: 1, flatShading: true }), n);
  const canopy = new THREE.InstancedMesh(canG,
    new THREE.MeshStandardMaterial({ color: 0x3f6b3a, roughness: 1, flatShading: true }), n);
  canopy.castShadow = true;
  // Bounds come from the SOURCE geometry, so without this the renderer culls the
  // whole forest the moment the origin leaves frame. Costs hours to find.
  trunks.frustumCulled = false; canopy.frustumCulled = false;

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(),
        pos = new THREE.Vector3(), tint = new THREE.Color();
  const pool = heightPool();

  function put(j, x, z, h, seed, planted) {
    const g = groundAt(x, z);
    treeData.push({ x: x, z: z, hidden: false, planted: planted });
    const tH = h * .34, cH = h * .72, rad = h * .24;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (seed * 2.3999) % 6.283);
    pos.set(x, g, z); s.set(1, tH, 1); m.compose(pos, q, s); trunks.setMatrixAt(j, m);
    pos.set(x, g + tH * .8, z); s.set(rad, cH, rad); m.compose(pos, q, s); canopy.setMatrixAt(j, m);
    tint.setHSL(.28 + ((seed * 37) % 11) * .004, .34 + ((seed * 17) % 7) * .012,
                .24 + ((seed * 29) % 9) * .011);
    canopy.setColorAt(j, tint);
  }

  for (let j = 0; j < real.length; j++) {
    const i = real[j];
    const wc = uvToWorld(P.tu[i], P.tv[i]);
    put(j, wc[0], wc[1], P.th[i] * (0.85 + ((i * 13) % 7) * 0.045), i, false);
  }
  for (let k = 0; k < fill.length; k++) {
    // Planted trees take their height from the distribution of the REAL trees on
    // this property, so a filled-in field matches the timber next to it instead
    // of looking like a different species was trucked in.
    const r = Math.sin((k + 1) * 33.13) * 43758.5453;
    const h = pool[Math.floor((r - Math.floor(r)) * pool.length)] || 55;
    put(real.length + k, fill[k][0], fill[k][1], h * (0.8 + ((k * 11) % 9) * 0.05),
        k + 7919, true);
  }

  canopy.instanceColor.needsUpdate = true;
  treeGroup.add(trunks, canopy);
  treeGroup.userData = { trunks: trunks, canopy: canopy };

  // Anything already sited keeps its clearing. Otherwise nudging the slider
  // drops a forest on top of the lodge.
  for (const p of placed) {
    const spec = LIB[p.key];
    if (spec && spec.clear) hideTreesNear(p.x, p.z, spec.clear);
    if (spec && spec.kind === 'field') hideTreesNear(p.x, p.z, spec.r * 1.05);
  }
}
function hideTreesNear(x, z, r) {
  const trunks = treeGroup.userData.trunks, canopy = treeGroup.userData.canopy;
  const zero = new THREE.Matrix4().makeScale(0, 0, 0); let hit = 0;
  for (let i = 0; i < treeData.length; i++) {
    const t = treeData[i];
    if (!t.hidden && Math.hypot(t.x - x, t.z - z) < r) {
      t.hidden = true; hit++; trunks.setMatrixAt(i, zero); canopy.setMatrixAt(i, zero);
    }
  }
  if (hit) { trunks.instanceMatrix.needsUpdate = true; canopy.instanceMatrix.needsUpdate = true; }
  return hit;
}

/* =============================================== roads & real water */
// Roads and creeks come from TIGER/Line and USGS 3DHP, pulled a little beyond the
// parcel on purpose. A road that stops dead at the property line looks wrong, and
// the image model will faithfully render it stopping dead.
function ribbon(ptsLL, width, lift, color, group) {
  const pts = [];
  for (const c of ptsLL) {
    const w2 = lonlatToWorld(c[0], c[1]);
    const p = new THREE.Vector3(w2[0], groundAt(w2[0], w2[1]) + lift, w2[1]);
    if (!pts.length || p.distanceTo(pts[pts.length - 1]) > 1) pts.push(p);
  }
  if (pts.length < 2) return null;
  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.25);
  const mesh = new THREE.Mesh(
    new THREE.TubeGeometry(curve, Math.max(16, pts.length * 6), width / 2, 4, false),
    new THREE.MeshStandardMaterial({ color: color, roughness: 1, flatShading: true }));
  mesh.receiveShadow = true; group.add(mesh);
  return mesh;
}
const contextGroup = new THREE.Group(); scene.add(contextGroup);
let nRoads = 0, nStreams = 0;
for (const r of (CTX.roads || [])) if (ribbon(r.pts, r.width || 20, 5, 0x9b968c, contextGroup)) nRoads++;
for (const s of (CTX.streams || [])) if (ribbon(s.pts, 16, -2, 0x3b6f96, contextGroup)) nStreams++;
for (const wb of (CTX.waterbodies || [])) {
  const pts = wb.pts.map(c => { const w2 = lonlatToWorld(c[0], c[1]); return new THREE.Vector2(w2[0], w2[1]); });
  if (pts.length < 4) continue;
  const g2 = new THREE.ShapeGeometry(new THREE.Shape(pts)); g2.rotateX(-Math.PI / 2);
  let mid = 0; pts.forEach(p => mid += groundAt(p.x, p.y)); mid /= pts.length;
  const m2 = new THREE.Mesh(g2, new THREE.MeshStandardMaterial({
    color: 0x2f6899, roughness: .2, metalness: .3, transparent: true, opacity: .9 }));
  m2.position.y = mid + 2; contextGroup.add(m2);
}

/* ========================================================= boundary */
let ring = P.ring.map(p => p.slice());
let boundaryObj = null;
const handleGroup = new THREE.Group(); scene.add(handleGroup);
let editing = false, isPlaceholder = P.placeholder;
// Every change to the property line is undoable. It is the one thing on screen
// that the client cares about being right, and a boundary you are afraid to
// touch does not get corrected.
const UNDO = [];
const ORIGINAL = { ring: P.ring.map(p => p.slice()), placeholder: P.placeholder };
function pushUndo() {
  UNDO.push({ ring: ring.map(p => p.slice()), placeholder: isPlaceholder });
  if (UNDO.length > 60) UNDO.shift();
  syncBoundaryUI();
}
function undoBoundary() {
  const prev = UNDO.pop();
  if (!prev) return;
  ring = prev.ring; isPlaceholder = prev.placeholder;
  drawBoundary();
  toast(UNDO.length ? 'Undone' : 'Undone — back to where you started');
}
function resetBoundary() {
  if (!UNDO.length) { toast('The property line has not been changed'); return; }
  pushUndo();
  ring = ORIGINAL.ring.map(p => p.slice());
  isPlaceholder = ORIGINAL.placeholder;
  drawBoundary();
  toast('Property line reset to the one it came with');
}
function syncBoundaryUI() {
  const u = el('undobnd'); if (u) u.disabled = !UNDO.length;
  const c = el('s-corners'); if (c) c.textContent = ring.length;
}
function ringAcres(r) {
  let lat0 = 0; r.forEach(p => lat0 += p[1]); lat0 /= r.length;
  const k = Math.cos(THREE.MathUtils.degToRad(lat0));
  let a = 0;
  for (let i = 0; i < r.length; i++) {
    const p1 = r[i], p2 = r[(i + 1) % r.length];
    a += (p1[0] * 364000 * k) * (p2[1] * 364000) - (p2[0] * 364000 * k) * (p1[1] * 364000);
  }
  return Math.abs(a) / 2 / 43560;
}
// Everything the app proposes has to land INSIDE the line. A lodge sited on the
// neighbour's ground is worse than no lodge - it is a picture of land the client
// is not buying. The inset is in feet and is measured to the nearest edge, so a
// 100 ft building does not hang over the boundary by half its footprint.
let RINGW = [];
function ringWorld() {
  RINGW = ring.map(p => lonlatToWorld(p[0], p[1]));
  return RINGW;
}
// A per-cell inside/outside mask. The flood fill checks it thousands of times
// per auto-site, so it has to be an array read, not a polygon test.
let INMASK = null;
function buildMask() {
  INMASK = new Uint8Array(COLS * ROWS);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const w2 = uvToWorld(c / (COLS - 1), r / (ROWS - 1));
    INMASK[r * COLS + c] = inRing(w2[0], w2[1]) ? 1 : 0;
  }
}
function inRing(x, z) {
  const R = RINGW.length ? RINGW : ringWorld();
  let inside = false;
  for (let i = 0, j = R.length - 1; i < R.length; j = i++) {
    const xi = R[i][0], zi = R[i][1], xj = R[j][0], zj = R[j][1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function distToRing(x, z) {
  const R = RINGW.length ? RINGW : ringWorld();
  let best = Infinity;
  for (let i = 0, j = R.length - 1; i < R.length; j = i++) {
    const ax = R[j][0], az = R[j][1], bx = R[i][0], bz = R[i][1];
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    let t = L2 ? ((x - ax) * dx + (z - az) * dz) / L2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
    if (d < best) best = d;
  }
  return best;
}
function fits(x, z, inset) { return inRing(x, z) && distToRing(x, z) >= (inset || 0); }
// Walk back toward the middle of the parcel until it fits. Used when a
// programme offset would otherwise push a barn over the line.
function pullInside(x, z, inset) {
  if (fits(x, z, inset)) return [x, z];
  const c = ringCentreXZ();
  for (let t = 0.12; t <= 1.0001; t += 0.12) {
    const px = x + (c[0] - x) * t, pz = z + (c[1] - z) * t;
    if (fits(px, pz, inset)) return [px, pz];
  }
  return fits(c[0], c[1], inset) ? c : null;
}
function ringCentreXZ() {
  const R = RINGW.length ? RINGW : ringWorld();
  let sx = 0, sz = 0;
  for (const p of R) { sx += p[0]; sz += p[1]; }
  return [sx / R.length, sz / R.length];
}

function drawBoundary() {
  ringWorld();
  INMASK = null; FILLPTS = null;
  if (boundaryObj) scene.remove(boundaryObj);
  boundaryObj = new THREE.Group();
  const col = isPlaceholder ? 0xe0a53c : 0xd8382f;
  const dense = [];
  for (let i = 0; i < ring.length; i++) {
    const a = lonlatToWorld(ring[i][0], ring[i][1]);
    const b = lonlatToWorld(ring[(i + 1) % ring.length][0], ring[(i + 1) % ring.length][1]);
    const seg = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 40));
    for (let s = 0; s < seg; s++) {
      const t = s / seg, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
      dense.push(new THREE.Vector3(x, groundAt(x, z), z));
    }
  }
  dense.push(dense[0].clone());
  // The property line is the single most important thing on screen, so its
  // height and thickness scale with the parcel instead of being fixed - a 46 ft
  // curtain is invisible on a half-section and enormous on five acres.
  const SPAN = Math.max(W, D);
  const WALL = THREE.MathUtils.clamp(SPAN / 26, 70, 260);
  const TUBE = THREE.MathUtils.clamp(SPAN / 300, 9, 34);
  const vp = [], vi = [];
  for (let i = 0; i < dense.length; i++) {
    const p = dense[i];
    vp.push(p.x, p.y + 2, p.z, p.x, p.y + WALL, p.z);
    if (i < dense.length - 1) { const b = i * 2; vi.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  }
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(vp, 3));
  wg.setIndex(vi); wg.computeVertexNormals();
  boundaryObj.add(new THREE.Mesh(wg, new THREE.MeshBasicMaterial({
    color: col, transparent: true, opacity: .34, side: THREE.DoubleSide, depthWrite: false })));
  const curve = new THREE.CatmullRomCurve3(dense, true, 'catmullrom', .01);
  boundaryObj.add(new THREE.Mesh(
    new THREE.TubeGeometry(curve, dense.length, TUBE, 6, true),
    new THREE.MeshBasicMaterial({ color: col })));
  // A second bright rail along the top of the curtain, so the line still reads
  // when the ground behind it is the same colour as the line.
  const top = dense.map(p => new THREE.Vector3(p.x, p.y + WALL, p.z));
  boundaryObj.add(new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(top, true, 'catmullrom', .01),
      top.length, TUBE * .55, 6, true),
    new THREE.MeshBasicMaterial({ color: col })));
  scene.add(boundaryObj);
  drawHandles();
  el('s-area').textContent = ringAcres(ring).toFixed(1) + ' ac';
  el('s-arealabel').textContent = isPlaceholder ? 'Area (approx)' : 'Area';
  const st = el('bstatus');
  st.className = isPlaceholder ? 'warn' : 'ok';
  const pc = P.parcel;
  st.innerHTML = isPlaceholder
    ? '<b>Placeholder property line.</b> Sized to the listed acreage and centred on the listing pin — the shape is a guess. Switch on <b>Edit boundary</b> and drag the white corners onto the real line, or drop a KML on the window.'
    : pc
      ? '<b>Property line from the county.</b> ' + pc.source + ' — ' +
        (pc.parcels || []).length + ' parcel' + ((pc.parcels || []).length === 1 ? '' : 's') +
        ' (' + (pc.parcels || []).join(', ') + '), ' + pc.acres + ' ac.' +
        (pc.note ? ' <b>' + pc.note + '</b>' : ' Drag a corner if you know better.')
      : '<b>Real property line loaded</b> — ' + ring.length + ' points.';
}
function drawHandles() {
  handleGroup.clear();
  syncBoundaryUI();
  if (!editing) return;
  // Fixed 26 ft spheres are a two-pixel target on a half-section. Size them off
  // the parcel so they stay grabbable whatever the property is.
  const SPAN = Math.max(W, D);
  const R = THREE.MathUtils.clamp(SPAN / 90, 26, 90);
  const g = new THREE.SphereGeometry(R, 14, 11);
  const gm = new THREE.SphereGeometry(R * 0.62, 12, 9);
  ring.forEach((p, i) => {
    const w2 = lonlatToWorld(p[0], p[1]);
    const s = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff }));
    s.position.set(w2[0], groundAt(w2[0], w2[1]) + R * 2.4, w2[1]);
    s.userData.vi = i; handleGroup.add(s);
    // A dot on every edge. PRESS one and it becomes a real corner that you are
    // already dragging - one motion, no double-click. The previous version made
    // this a double-click on a 17 ft sphere and nobody ever hit it.
    const q = ring[(i + 1) % ring.length];
    const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const w3 = lonlatToWorld(mid[0], mid[1]);
    const s2 = new THREE.Mesh(gm, new THREE.MeshBasicMaterial({
      color: 0xffe07a, transparent: true, opacity: .92 }));
    s2.position.set(w3[0], groundAt(w3[0], w3[1]) + R * 2.2, w3[1]);
    s2.userData.mid = i; handleGroup.add(s2);
  });
}

/* ==================================================== element library */
const LIB = {
  main_house:     { label: 'Main house', w: 72, d: 46, h: 27, color: 0x9aa0a5, clear: 140,
                    anchor: 'none', wantsView: 1 },
  lodge:          { label: 'Lodge / barndominium', w: 80, d: 40, h: 26, color: 0x9aa0a5, clear: 130,
                    anchor: 'none', wantsView: 1 },
  equipment_barn: { label: 'Equipment barn', w: 100, d: 60, h: 24, color: 0x8f959a, clear: 140 },
  horse_barn:     { label: 'Horse barn', w: 120, d: 40, h: 22, color: 0x8f959a, clear: 140 },
  covered_arena:  { label: 'Covered arena', w: 200, d: 100, h: 30, color: 0xa2a8ad, clear: 220 },
  guest_cabin:    { label: 'Guest cabin', w: 32, d: 24, h: 18, color: 0x9aa0a5, clear: 70 },
  pavilion:       { label: 'Pavilion', w: 40, d: 30, h: 16, color: 0xa2a8ad, clear: 80 },
  skinning_shed:  { label: 'Skinning shed', w: 24, d: 20, h: 14, color: 0x8f959a, clear: 60 },
  deer_stand:     { label: 'Deer stand', w: 7, d: 7, h: 16, color: 0x7b7f84, clear: 30 },
  dock:           { label: 'Dock', w: 24, d: 8, h: 3, color: 0xa08a63, clear: 20 },
  fire_pit:       { label: 'Fire pit', w: 30, d: 30, h: 2, color: 0x8a8378, disc: 1, clear: 60 },
  pond:           { label: 'Pond', kind: 'flood', clear: 0 },
  paddock:        { label: 'Paddock', kind: 'field', r: 230, color: 0x8fae74, clear: 250 },
  food_plot:      { label: 'Food plot', kind: 'field', r: 150, color: 0x7fa055, clear: 165 },
  putting_green:  { label: 'Putting green', kind: 'field', r: 60, color: 0x6f9e58, clear: 80 },
  trail:          { label: 'Trail', kind: 'path', color: 0xa89878, width: 8 },
  driveway:       { label: 'Driveway', kind: 'path', color: 0xb9a888, width: 14 },

  // Added for the intake checklist. Footprints are real feet; `near` is the
  // preferred distance band from `anchor`, which is what lets an arbitrary list
  // arrange itself sensibly instead of piling up around the house.
  garage_shop:    { label: 'Garage / shop', w: 60, d: 40, h: 18, color: 0x8f959a, clear: 100, near: [110, 320] },
  workshop:       { label: 'Workshop', w: 40, d: 30, h: 16, color: 0x8f959a, clear: 80, near: [120, 340] },
  hay_barn:       { label: 'Hay barn', w: 80, d: 40, h: 26, color: 0x8f959a, clear: 120, near: [250, 900] },
  bunkhouse:      { label: 'Bunkhouse', w: 44, d: 26, h: 17, color: 0x9aa0a5, clear: 80, near: [150, 500] },
  greenhouse:     { label: 'Greenhouse', w: 40, d: 20, h: 13, color: 0xaeb6bb, clear: 60, near: [90, 300] },
  chicken_coop:   { label: 'Chicken coop', w: 20, d: 12, h: 10, color: 0x8f959a, clear: 40, near: [90, 320] },
  riding_arena:   { label: 'Riding arena (open)', kind: 'field', r: 130, color: 0xb9a888, clear: 145, near: [180, 700] },
  pool:           { label: 'Pool', kind: 'field', r: 32, color: 0x3f86b8, clear: 70, near: [80, 220] },
  tennis_court:   { label: 'Tennis court', w: 120, d: 60, h: 2, color: 0x6b8f6b, clear: 90, near: [130, 500] },
  pickleball:     { label: 'Pickleball court', w: 64, d: 30, h: 2, color: 0x6b8f6b, clear: 60, near: [110, 400] },
  shooting_range: { label: 'Shooting range', kind: 'field', r: 110, color: 0xa89878, clear: 130,
                    near: [700, 2600] },
  boat_ramp:      { label: 'Boat ramp', w: 20, d: 30, h: 2, color: 0xa08a63, clear: 25,
                    anchor: 'water', near: [30, 140] },
  gate_entry:     { label: 'Entry gate', w: 26, d: 8, h: 12, color: 0x7b7f84, clear: 40,
                    anchor: 'road', near: [20, 220] },
  observation_tower: { label: 'Observation tower', w: 12, d: 12, h: 34, color: 0x7b7f84, clear: 40,
                    near: [500, 2600], wantsView: 1 },
  orchard:        { label: 'Orchard', kind: 'field', r: 150, color: 0x7d9c5c, clear: 165, near: [200, 800] },
  garden:         { label: 'Kitchen garden', kind: 'field', r: 60, color: 0x86a95f, clear: 75, near: [80, 260] },
};
// Repeat counts scale with acreage - one paddock on 20 acres, several on 400.
LIB.paddock.repeat = 2; LIB.paddock.near = [200, 900];
LIB.food_plot.repeat = 2; LIB.food_plot.near = [600, 2600]; LIB.food_plot.anchor = 'house';
LIB.deer_stand.near = [40, 260]; LIB.deer_stand.anchor = 'plot';
LIB.guest_cabin.repeat = 1; LIB.guest_cabin.near = [180, 700]; LIB.guest_cabin.wantsView = 1;
LIB.equipment_barn.near = [200, 700];
LIB.horse_barn.near = [200, 800];
LIB.covered_arena.near = [250, 900];
LIB.skinning_shed.near = [120, 500];
LIB.pavilion.near = [90, 400]; LIB.pavilion.wantsView = 1;
LIB.fire_pit.near = [70, 280]; LIB.fire_pit.wantsView = 1;
LIB.putting_green.near = [90, 350];
LIB.dock.anchor = 'water'; LIB.dock.near = [20, 130];

// Anything the client named that is not in the library above arrives as a
// custom block with a real footprint, worked out at intake. A grey volume of
// the right size in the right place is all the image model needs; it does not
// need us to have modelled a chapel.
if (P.custom) for (const k in P.custom) {
  const c = P.custom[k];
  LIB[k] = Object.assign({ color: 0x9aa0a5, clear: Math.max(50, (c.w || 40) * 1.4) }, c);
}
// A "kit" drops a whole concept at once, offsets in real feet from where you click.
// It is a starting arrangement to nudge, not an answer.
const KITS = {
  gentlemans_farm: { label: "Gentleman's farm", blurb: 'Lodge over water, working barns, paddocks, food plots and a stand.',
    items: [['lodge',0,0],['equipment_barn',-620,260],['horse_barn',-260,620],['paddock',-360,880],
            ['pond',420,-160],['dock',300,-120],['food_plot',900,300],['deer_stand',960,340],['fire_pit',150,-90]] },
  equestrian_village: { label: 'Equestrian village', blurb: 'Centre barn, covered arena, paddock ring and guest cabins.',
    items: [['horse_barn',0,0],['covered_arena',280,180],['paddock',-340,300],['paddock',380,-260],
            ['guest_cabin',-180,-320],['guest_cabin',-60,-430]] },
  hunting_preserve: { label: 'Hunting preserve', blurb: 'Camp, skinning shed, plots on the cover edges, stands beside them.',
    items: [['lodge',0,0],['skinning_shed',-220,140],['food_plot',700,-420],['deer_stand',760,-380],
            ['food_plot',-620,560],['deer_stand',-560,600],['pond',380,320]] },
  pond_placement: { label: 'Pond placement', blurb: 'Water first. The point you click is the dam; it fills upstream.',
    items: [['pond',0,0],['dock',-140,60]] },
  putting_green: { label: 'Backyard putting green', blurb: 'Green, a pavilion and a fire pit.',
    items: [['putting_green',0,0],['pavilion',150,110],['fire_pit',230,-60]] },
};
const CONCEPTS = {
  gentlemans_farm: ['lodge','equipment_barn','horse_barn','paddock','pond','dock','driveway','trail','food_plot','deer_stand','fire_pit'],
  equestrian_village: ['horse_barn','covered_arena','paddock','guest_cabin','driveway','trail','pond'],
  hunting_preserve: ['lodge','skinning_shed','food_plot','deer_stand','pond','trail','driveway'],
  pond_placement: ['pond','dock','trail'],
  putting_green: ['putting_green','pavilion','fire_pit'],
};

/* ======================================================== placement */
const placed = [], placedGroup = new THREE.Group(); scene.add(placedGroup);
let activeKey = 'lodge', activeKit = null, pathBuf = { key: null, pts: [] };
let pondDepth = 12;

function roofMesh(w, d, h, color) {
  const g = new THREE.Group();
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color: color, roughness: .85, flatShading: true }));
  b.position.y = h / 2; b.castShadow = true; b.receiveShadow = true; g.add(b);
  const r = new THREE.Mesh(new THREE.CylinderGeometry(.001, d * .72, w, 3),
    new THREE.MeshStandardMaterial({ color: 0x4d5257, roughness: .7, flatShading: true }));
  r.rotation.z = Math.PI / 2; r.rotation.y = Math.PI / 2;
  r.scale.set(1, 1, .42); r.position.y = h + d * .15; r.castShadow = true; g.add(r);
  return g;
}

// A real flood fill. From the clicked cell, take every connected cell below the
// water level. That is why the water fits the valley instead of floating on it as
// a disc - and it is the same arithmetic that catches a pond crossing a boundary.
const MAX_ACRES = 18;
let MAX_CELLS = 4000;

// A pond is a DAM plus the water it holds back - natural closed bowls barely
// exist on a hillside, which is why an unconstrained flood fill either finds
// nothing or drowns the county. So: the point you click is the dam. Fill
// upstream from there, never below the dam base, never above the crest.
// One scratch buffer for every flood fill, stamped with a generation counter, so
// a search that runs thousands of fills does not allocate thousands of arrays.
// This is the difference between the auto-site button taking 0.4 s and 2 minutes.
const SEEN = new Int32Array(COLS * ROWS);
const QC = new Int32Array(COLS * ROWS), QR = new Int32Array(COLS * ROWS);
let STAMP = 0;
function impound(x, z, depth) {
  const uv = worldToUV(x, z);
  const c0 = Math.round(uv[0] * (COLS - 1)), r0 = Math.round(uv[1] * (ROWS - 1));
  const base = P.h[r0 * COLS + c0], level = base + depth, lo = base - 0.5;
  const s = ++STAMP, out = [];
  QC[0] = c0; QR[0] = r0; SEEN[r0 * COLS + c0] = s;
  let head = 0, tail = 1, edge = false, off = 0;
  while (head < tail && out.length < MAX_CELLS) {
    const c = QC[head], r = QR[head]; head++;
    const h = P.h[r * COLS + c];
    if (h > level || h < lo) continue;
    out.push([c, r]);
    if (!INMASK) buildMask();
    if (!INMASK[r * COLS + c]) off++;
    if (c === 0 || r === 0 || c === COLS - 1 || r === ROWS - 1) edge = true;
    if (c + 1 < COLS && SEEN[r * COLS + c + 1] !== s) { SEEN[r * COLS + c + 1] = s; QC[tail] = c + 1; QR[tail] = r; tail++; }
    if (c > 0 && SEEN[r * COLS + c - 1] !== s) { SEEN[r * COLS + c - 1] = s; QC[tail] = c - 1; QR[tail] = r; tail++; }
    if (r + 1 < ROWS && SEEN[(r + 1) * COLS + c] !== s) { SEEN[(r + 1) * COLS + c] = s; QC[tail] = c; QR[tail] = r + 1; tail++; }
    if (r > 0 && SEEN[(r - 1) * COLS + c] !== s) { SEEN[(r - 1) * COLS + c] = s; QC[tail] = c; QR[tail] = r - 1; tail++; }
  }
  return { cells: out, level: level, base: base, acres: out.length * CELL_ACRES,
           edge: edge, overflowed: out.length >= MAX_CELLS,
           offFrac: out.length ? off / out.length : 0 };
}

// Cheap test for "could this ever hold water": the ground has to rise on most
// sides. Running this before the flood fill throws away nine candidates in ten
// for the cost of eight array reads.
function convergence(x, z) {
  const uv = worldToUV(x, z);
  const c0 = Math.round(uv[0] * (COLS - 1)), r0 = Math.round(uv[1] * (ROWS - 1));
  if (c0 < 4 || r0 < 4 || c0 >= COLS - 4 || r0 >= ROWS - 4) return -1;
  const h0 = P.h[r0 * COLS + c0];
  const D8 = [[4,0],[-4,0],[0,4],[0,-4],[3,3],[3,-3],[-3,3],[-3,-3]];
  let up = 0;
  for (const d of D8) if (P.h[(r0 + d[1]) * COLS + c0 + d[0]] > h0 + 1) up++;
  return up;
}

// Step the dam down until the pool is a sensible size. Returning null is a real
// answer: some ground simply will not hold water.
// `confine` steps the dam down until the pool stops spilling onto the
// neighbours. That is not decoration - a dam that floods the next parcel is a
// real problem on real land, and showing one is worse than showing none.
function findBasin(x, z, wanted, confine) {
  MAX_CELLS = Math.ceil(MAX_ACRES / CELL_ACRES);
  for (let d = wanted; d >= 3; d -= 1.5) {
    const f = impound(x, z, d);
    if (f.overflowed || f.acres > MAX_ACRES || f.acres <= 0.05) continue;
    if (confine && f.offFrac > 0.12) continue;
    f.dam = d; return f;
  }
  return null;
}

// For a kit drop, hunt the best nearby impoundment instead of trusting an offset.
function bestBasinNear(x, z, wanted, radius) {
  let best = null;
  for (let a = 0; a < 16; a++) {
    for (const rr of [0, radius * .3, radius * .6, radius]) {
      const px = x + Math.cos(a / 16 * 6.283) * rr, pz = z + Math.sin(a / 16 * 6.283) * rr;
      if (!fits(px, pz, 60)) continue;
      if (convergence(px, pz) < 3) continue;
      const f = findBasin(px, pz, wanted, true);
      if (f && f.acres > 0.6 && !f.edge && (!best || f.acres > best.f.acres)) best = { f: f, x: px, z: pz };
      if (rr === 0) break;
    }
  }
  return best;
}

function waterMesh(cells, level) {
  const pos = [], idx = [];
  cells.forEach((cr, i) => {
    const w2 = uvToWorld(cr[0] / (COLS - 1), cr[1] / (ROWS - 1));
    const x = w2[0], z = w2[1], hw = CELL_W / 2 + .5, hd = CELL_D / 2 + .5, b = i * 4;
    pos.push(x - hw, level, z - hd, x + hw, level, z - hd, x + hw, level, z + hd, x - hw, level, z + hd);
    idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({
    color: 0x2f6899, roughness: .15, metalness: .4, transparent: true, opacity: .93,
    side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
}

function addElement(key, x, z, quiet, opts) {
  const spec = LIB[key], g = groundAt(x, z);
  let obj, note = '';
  if (spec.kind === 'flood') {
    // The auto-siter has already solved for a dam that keeps the water on the
    // client's land. Re-solving here at the slider's depth would quietly undo
    // that and flood the neighbour again.
    const f = findBasin(x, z, (opts && opts.depth) || pondDepth, opts && opts.confine);
    if (!f || f.acres < 0.03) {
      if (!quiet) toast('Nothing to impound here. Click in a draw or valley — the point you click is the dam.');
      return null;
    }
    obj = waterMesh(f.cells, f.level);
    note = f.acres.toFixed(1) + ' ac · ' + Math.round(f.dam) + ' ft dam';
    if (f.offFrac > 0.02) note += ' · ' + Math.round(f.offFrac * 100) + '% off-property';
    if (!quiet) {
      if (f.edge) toast(f.acres.toFixed(1) + ' ac — but the pool runs off the mapped area. Move the dam downstream or lower it.');
      else if (f.offFrac > 0.12) toast(f.acres.toFixed(1) + ' ac, but ' + Math.round(f.offFrac * 100) + '% of it floods past the property line. Move the dam upstream or lower it.');
      else if (f.dam < pondDepth - 0.4) toast('Settled at a ' + Math.round(f.dam) + ' ft dam — taller than that and it spills.');
    }
    for (const cr of f.cells) {
      const w2 = uvToWorld(cr[0] / (COLS - 1), cr[1] / (ROWS - 1));
      hideTreesNear(w2[0], w2[1], Math.max(CELL_W, CELL_D) * .8);
    }
  } else if (spec.kind === 'field') {
    const sh = new THREE.Shape(); const n = 16, sd = placed.length * 5 + 1;
    for (let i = 0; i <= n; i++) {
      const a = i / n * Math.PI * 2, rr = spec.r * (.78 + .22 * Math.sin(a * 3 + sd));
      const px = Math.cos(a) * rr, py = Math.sin(a) * rr * .8;
      if (i) sh.lineTo(px, py); else sh.moveTo(px, py);
    }
    const gf = new THREE.ShapeGeometry(sh); gf.rotateX(-Math.PI / 2);
    const p = gf.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, groundAt(x + p.getX(i), z + p.getZ(i)) - g + 3);
    gf.computeVertexNormals();
    obj = new THREE.Mesh(gf, new THREE.MeshStandardMaterial({ color: spec.color, roughness: 1, flatShading: true }));
    obj.position.set(x, g, z); obj.receiveShadow = true;
    note = (Math.PI * spec.r * spec.r * .8 / 43560).toFixed(1) + ' ac';
  } else if (spec.disc) {
    obj = new THREE.Mesh(new THREE.CylinderGeometry(spec.w / 2, spec.w / 2, 3, 12),
      new THREE.MeshStandardMaterial({ color: spec.color, flatShading: true }));
    obj.position.set(x, g + 1.5, z);
  } else {
    obj = roofMesh(spec.w, spec.d, spec.h, spec.color);
    obj.position.set(x, g, z);
    note = spec.w + '×' + spec.d + ' ft';
  }
  placedGroup.add(obj);
  if (spec.clear) hideTreesNear(x, z, spec.clear);
  placed.push({ key: key, label: spec.label, x: x, z: z, obj: obj, note: note });
  if (!quiet) refreshList();
  return true;
}

function addPathNode(key, x, z) {
  if (pathBuf.key !== key) pathBuf = { key: key, pts: [] };
  pathBuf.pts.push([x, z]);
  if (pathBuf.pts.length < 2) { toast('Path started. Double-click the next point.'); return; }
  const spec = LIB[key];
  const pts = pathBuf.pts.map(p => new THREE.Vector3(p[0], groundAt(p[0], p[1]) + 4, p[1]));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', .3);
  const mesh = new THREE.Mesh(
    new THREE.TubeGeometry(curve, Math.max(24, pts.length * 22), spec.width / 2, 4, false),
    new THREE.MeshStandardMaterial({ color: spec.color, roughness: 1, flatShading: true }));
  mesh.receiveShadow = true;
  if (pathBuf.mesh) placedGroup.remove(pathBuf.mesh);
  pathBuf.mesh = mesh; placedGroup.add(mesh);
  let len = 0; const cp = curve.getPoints(120);
  cp.forEach((p, i) => { if (i) len += p.distanceTo(cp[i - 1]); hideTreesNear(p.x, p.z, spec.width * 2.2); });
  const ex = placed.find(p => p.pathRef === pathBuf);
  if (ex) { ex.obj = mesh; ex.note = Math.round(len) + ' ft'; }
  else placed.push({ key: key, label: spec.label, x: x, z: z, obj: mesh, pathRef: pathBuf, note: Math.round(len) + ' ft' });
  refreshList();
}

function dropKit(kitKey, x, z) {
  const kit = KITS[kitKey]; let n = 0, out = 0;
  for (const it of kit.items) {
    const spec = LIB[it[0]] || {};
    const inset = Math.max(60, (spec.clear || spec.r || 80) * 0.9);
    let dam = null;
    let p = pullInside(x + it[1], z + it[2], inset);
    if (!p) { out++; continue; }
    let px = p[0], pz = p[1];
    if (it[0] === 'pond') {
      const b = bestBasinNear(px, pz, pondDepth, 1300);
      if (!b) continue;
      px = b.x; pz = b.z; dam = b.f.dam;
    }
    if (addElement(it[0], px, pz, true, dam ? { depth: dam, confine: true } : null)) n++;
  }
  if (out) toast(out + ' element' + (out === 1 ? '' : 's') + ' would have landed off the property and were skipped. Try dropping the kit nearer the middle.');
  refreshList();
  toast(kit.label + ' placed — ' + n + ' elements. Nudge anything you like.');
}


/* ====================================================== auto-siting */
// "Let it decide." Scales the programme to the acreage, puts the lodge on high
// ground with a view, impounds water in the best draw it can find, and runs a
// drive from the nearest real public road. It is a starting arrangement to
// argue with, not an answer - which is why every piece stays draggable.
function gridSlope(c, r) {
  const g = (cc, rr) => P.h[THREE.MathUtils.clamp(rr,0,ROWS-1) * COLS + THREE.MathUtils.clamp(cc,0,COLS-1)];
  const dx = (g(c+1,r) - g(c-1,r)) / (2 * CELL_W), dz = (g(c,r+1) - g(c,r-1)) / (2 * CELL_D);
  return Math.hypot(dx, dz);
}
function scoreLodge(x, z, pond) {
  const uv = worldToUV(x, z);
  const c = Math.round(uv[0]*(COLS-1)), r = Math.round(uv[1]*(ROWS-1));
  const h = P.h[r*COLS+c], slope = gridSlope(c, r);
  if (slope > 0.16) return -999;                     // genuinely unbuildable
  let s = 100;
  s += (h - P.elev.min) / Math.max(1, P.elev.relief) * 55;      // prefer high ground
  s -= slope * 260;                                              // prefer flat
  if (pond) {
    const d = Math.hypot(x - pond.x, z - pond.z);
    const rise = h - pond.f.level;
    if (d > 250 && d < 900 && rise > 15 && rise < 90) s += 45;   // above and near the water
    else if (d < 180) s -= 40;                                   // not on the bank
  }
  if (!inRing(x, z)) return -999;                                  // never off the property
  const edge = distToRing(x, z);
  if (edge < 130) return -999;                                    // footprint would cross it
  if (edge < 320) s -= (320 - edge) / 5;                          // and stay off the line
  return s;
}
// A* along the grid, charging heavily for climbing. Real farm drives follow
// ridges and contours for exactly this reason.
function routeDrive(fromX, fromZ, toX, toZ) {
  const uvA = worldToUV(fromX, fromZ), uvB = worldToUV(toX, toZ);
  const a = [Math.round(uvA[0]*(COLS-1)), Math.round(uvA[1]*(ROWS-1))];
  const b = [Math.round(uvB[0]*(COLS-1)), Math.round(uvB[1]*(ROWS-1))];
  const key = (c,r) => r*COLS+c;
  const gS = new Float32Array(COLS*ROWS).fill(Infinity);
  const prev = new Int32Array(COLS*ROWS).fill(-1);
  // A binary heap, not a sorted array. Re-sorting the open set on every pop turns
  // A* quadratic, which is why the auto-site button used to hang for minutes on a
  // drive that had to cross the whole parcel.
  const hf = [], hc = [], hr = [];
  const push = (f, c, r) => {
    let i = hf.length; hf.push(f); hc.push(c); hr.push(r);
    while (i > 0) { const p = (i - 1) >> 1; if (hf[p] <= hf[i]) break;
      let t = hf[p]; hf[p] = hf[i]; hf[i] = t;
      t = hc[p]; hc[p] = hc[i]; hc[i] = t;
      t = hr[p]; hr[p] = hr[i]; hr[i] = t; i = p; }
  };
  const pop = () => {
    const out = [hf[0], hc[0], hr[0]], n = hf.length - 1;
    hf[0] = hf[n]; hc[0] = hc[n]; hr[0] = hr[n]; hf.pop(); hc.pop(); hr.pop();
    let i = 0;
    for (;;) { const l = 2*i+1, rr2 = l+1; let m = i;
      if (l < hf.length && hf[l] < hf[m]) m = l;
      if (rr2 < hf.length && hf[rr2] < hf[m]) m = rr2;
      if (m === i) break;
      let t = hf[m]; hf[m] = hf[i]; hf[i] = t;
      t = hc[m]; hc[m] = hc[i]; hc[i] = t;
      t = hr[m]; hr[m] = hr[i]; hr[i] = t; i = m; }
    return out;
  };
  push(0, a[0], a[1]);
  gS[key(a[0],a[1])] = 0;
  // The heuristic never over-estimates (one cell of travel always costs at least
  // one cell of straight-line distance), so a node is final the first time it
  // comes off the heap. Without closing them, stale duplicates get re-expanded
  // and the search burns its whole budget without ever reaching the target.
  const closed = new Uint8Array(COLS * ROWS);
  const H = (c,r) => Math.hypot(c-b[0], r-b[1]) * CELL_W;
  let found = false, guard = 0;
  while (hf.length && guard++ < 400000) {
    const cur = pop(), c = cur[1], r = cur[2];
    if (closed[key(c,r)]) continue;
    closed[key(c,r)] = 1;
    if (c === b[0] && r === b[1]) { found = true; break; }
    for (const d of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]) {
      const nc = c+d[0], nr = r+d[1];
      if (nc<1||nr<1||nc>=COLS-1||nr>=ROWS-1) continue;
      if (closed[key(nc,nr)]) continue;
      const run = Math.hypot(d[0]*CELL_W, d[1]*CELL_D);
      const rise = Math.abs(P.h[key(nc,nr)] - P.h[key(c,r)]);
      const grade = rise / run;
      const cost = run * (1 + grade * 34) + (grade > 0.10 ? 1400 : 0);
      const ng = gS[key(c,r)] + cost;
      if (ng < gS[key(nc,nr)]) {
        gS[key(nc,nr)] = ng; prev[key(nc,nr)] = key(c,r);
        push(ng + H(nc,nr), nc, nr);
      }
    }
  }
  window.__routeDbg = { found: found, guard: guard, open: hf.length, a: a, b: b,
                        ha: P.h[key(a[0],a[1])], hb: P.h[key(b[0],b[1])] };
  if (!found) return null;
  const pts = []; let k = key(b[0],b[1]);
  while (k !== -1) { const c = k % COLS, r = (k - c) / COLS;
    pts.push(uvToWorld(c/(COLS-1), r/(ROWS-1))); k = prev[k]; }
  pts.reverse();
  const out = [];                            // thin it so the ribbon is smooth
  for (let i = 0; i < pts.length; i += Math.max(1, Math.floor(pts.length / 26))) out.push(pts[i]);
  out.push(pts[pts.length-1]);
  return out;
}
function nearestRoadPoint(x, z) {
  let best = null;
  for (const rd of (CTX.roads || [])) {
    for (const c of rd.pts) {
      const w2 = lonlatToWorld(c[0], c[1]);
      if (Math.abs(w2[0]) > W/2 - 60 || Math.abs(w2[1]) > D/2 - 60) continue;
      const d = Math.hypot(w2[0]-x, w2[1]-z);
      if (!best || d < best.d) best = { x: w2[0], z: w2[1], d: d, name: rd.name };
    }
  }
  return best;
}
function autoSite(concept) {
  placedGroup.clear(); placed.length = 0; pathBuf = { key: null, pts: [] };
  buildTrees();
  const acres = ringAcres(ring);
  const scale = THREE.MathUtils.clamp(acres / 200, 0.35, 3);
  const log = [];

  // 1. water first, because everything else orients to it
  let pond = null;
  // Only ground inside the property line is a candidate for anything. The
  // 90 ft inset keeps a building's footprint off the line rather than just its
  // centre point.
  const cand = [];
  for (let r = 3; r < ROWS - 3; r += 5) for (let c = 3; c < COLS - 3; c += 5) {
    const w2 = uvToWorld(c/(COLS-1), r/(ROWS-1));
    if (!fits(w2[0], w2[1], 90)) continue;
    cand.push(w2);
  }
  if (!cand.length) { toast('The property line does not enclose any mapped ground — check it before auto-siting.'); return; }
  let bestP = null;
  const conv = cand.map(w2 => ({ w: w2, c: convergence(w2[0], w2[1]) }))
                   .filter(o => o.c >= 5).sort((a2, b2) => b2.c - a2.c).slice(0, 90);
  for (const o of conv) {
    const f = findBasin(o.w[0], o.w[1], 14, true);
    if (f && !f.edge && f.acres > 0.8 && f.acres < 12 && (!bestP || f.acres > bestP.f.acres))
      bestP = { f: f, x: o.w[0], z: o.w[1] };
  }
  if (bestP && concept !== 'putting_green') {
    pond = bestP;
    addElement('pond', pond.x, pond.z, true, { depth: bestP.f.dam, confine: true });
    log.push('pond ' + bestP.f.acres.toFixed(1) + ' ac behind a ' + Math.round(bestP.f.dam) + ' ft dam');
  }

  // 2. the lodge, scored over the whole parcel
  let bestL = null;
  for (const w2 of cand) {
    const s = scoreLodge(w2[0], w2[1], pond);
    if (s > -900 && (!bestL || s > bestL.s)) bestL = { s: s, x: w2[0], z: w2[1] };
  }
  if (!bestL) { toast('Could not find buildable ground — try editing the boundary'); return; }
  const L = bestL;
  addElement('lodge', L.x, L.z, true);
  log.push('lodge at ' + Math.round(groundAt(L.x, L.z)) + ' ft');
  if (pond) {
    const dp = pullInside(pond.x + (L.x > pond.x ? 120 : -120), pond.z, 40);
    if (dp) addElement('dock', dp[0], dp[1], true);
  }

  // 3. the drive, from the nearest real public road
  const road = nearestRoadPoint(L.x, L.z);
  if (road) {
    const path = routeDrive(road.x, road.z, L.x, L.z);
    if (path && path.length > 2) {
      pathBuf = { key: 'driveway', pts: [] };
      for (const p of path) pathBuf.pts.push([p[0], p[1]]);
      const spec = LIB.driveway;
      const v = pathBuf.pts.map(p => new THREE.Vector3(p[0], groundAt(p[0], p[1]) + 4, p[1]));
      const curve = new THREE.CatmullRomCurve3(v, false, 'catmullrom', .3);
      const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, v.length * 20, spec.width/2, 4, false),
        new THREE.MeshStandardMaterial({ color: spec.color, roughness: 1, flatShading: true }));
      mesh.receiveShadow = true; placedGroup.add(mesh);
      let len = 0; const cp = curve.getPoints(160);
      cp.forEach((p, i) => { if (i) len += p.distanceTo(cp[i-1]); hideTreesNear(p.x, p.z, spec.width * 2.4); });
      placed.push({ key: 'driveway', label: 'Driveway', x: L.x, z: L.z, obj: mesh,
                    pathRef: pathBuf, note: Math.round(len) + ' ft from ' + (road.name || 'the road') });
      log.push('drive ' + Math.round(len) + ' ft from ' + (road.name || 'the road'));
    }
  }

  // 4. the rest of the programme, scaled to the parcel
  const put = (k, dx, dz) => {
    const spec = LIB[k] || {};
    const inset = Math.max(70, (spec.clear || spec.r || 90) * 0.9);
    const p = pullInside(L.x + dx, L.z + dz, inset);
    if (p && scoreLodge(p[0], p[1], null) > -900) addElement(k, p[0], p[1], true);
  };
  const PROG = {
    gentlemans_farm: [['equipment_barn',-640,300],['horse_barn',-300,660],
      ['paddock',-420,930],['paddock',180,980],['food_plot',900,-420],['deer_stand',950,-380],
      ['food_plot',-880,-520],['deer_stand',-830,-480],['fire_pit',170,-110]],
    equestrian_village: [['horse_barn',-260,220],['covered_arena',120,420],['paddock',-520,520],
      ['paddock',420,-360],['guest_cabin',-200,-380],['guest_cabin',-80,-500],['paddock',620,300]],
    hunting_preserve: [['skinning_shed',-230,150],['food_plot',820,-460],['deer_stand',870,-420],
      ['food_plot',-760,600],['deer_stand',-700,640],['food_plot',260,-880],['deer_stand',310,-840]],
    pond_placement: [['fire_pit',180,-120]],
    putting_green: [['putting_green',140,90],['pavilion',280,180],['fire_pit',360,-40]],
  };
  const items = PROG[concept] || PROG.gentlemans_farm;
  const take = Math.max(2, Math.round(items.length * scale));
  items.slice(0, take).forEach(it => put(it[0], it[1] * scale, it[2] * scale));

  refreshList();
  toast('Auto-sited on ' + acres.toFixed(0) + ' ac: ' + log.join(', ') + '. Drag anything to adjust.');
}

/* ------------------------------------------- build the client's own list */
// The concept buttons place a stock arrangement. This places THE LIST - exactly
// the structures the client named at intake, nothing else, nothing missing.
//
// It is a scoring pass, not a table of offsets. Every element carries a
// preferred distance band from what it belongs near ('house', 'water', 'road',
// or nothing), and the siter walks the parcel looking for the spot with the best
// combined score: gentle enough ground, inside the line with room for the
// footprint, the right distance from its anchor, and clear of everything already
// down. That is what makes an arbitrary list work instead of only the five
// arrangements someone thought of in advance.
function anchorFor(spec) { return spec.anchor || 'house'; }

function scoreSpot(x, z, key, ctx) {
  const spec = LIB[key];
  const foot = spec.kind === 'field' ? spec.r : Math.max(spec.w || 40, spec.d || 40) / 2;
  const inset = Math.max(60, foot * 1.15);
  if (!fits(x, z, inset)) return -1e9;

  let s = 0;
  const slope = gridSlope(
    Math.round(worldToUV(x, z)[0] * (COLS - 1)),
    Math.round(worldToUV(x, z)[1] * (ROWS - 1)));
  // Fields tolerate a slope a building does not.
  const slopeCap = spec.kind === 'field' ? 0.20 : 0.11;
  if (slope > slopeCap) return -1e9;
  s -= slope * 400;

  // Nothing on top of anything else.
  for (const p of placed) {
    const ps = LIB[p.key] || {};
    if (ps.kind === 'path') continue;
    const pf = ps.kind === 'field' ? ps.r : Math.max(ps.w || 40, ps.d || 40) / 2;
    const gap = Math.hypot(x - p.x, z - p.z) - foot - pf;
    if (gap < 45) return -1e9;
    if (gap < 160) s -= (160 - gap) * 0.5;
  }

  const band = spec.near || [150, 900];
  const anch = anchorFor(spec);
  let ax = null, az = null;
  if (anch === 'house' && ctx.house) { ax = ctx.house.x; az = ctx.house.z; }
  else if (anch === 'water' && ctx.water) { ax = ctx.water.x; az = ctx.water.z; }
  else if (anch === 'road' && ctx.road) { ax = ctx.road.x; az = ctx.road.z; }
  else if (anch === 'plot' && ctx.plot) { ax = ctx.plot.x; az = ctx.plot.z; }
  if (ax !== null) {
    const d = Math.hypot(x - ax, z - az);
    const mid = (band[0] + band[1]) / 2;
    if (d < band[0]) s -= (band[0] - d) * 1.2;
    else if (d > band[1]) s -= (d - band[1]) * 0.55;
    else s += 90 - Math.abs(d - mid) / 8;
  }

  // A view is worth something to anything people sit in.
  if (spec.wantsView) {
    const h = groundAt(x, z);
    let above = 0;
    for (const dd of [[420, 0], [-420, 0], [0, 420], [0, -420]])
      if (h > groundAt(x + dd[0], z + dd[1]) + 8) above++;
    s += above * 16;
    if (ctx.water) {
      const d = Math.hypot(x - ctx.water.x, z - ctx.water.z);
      if (d > 220 && d < 950 && h > ctx.water.level + 12) s += 40;
    }
  }
  return s;
}

function autoSiteWish(keys, quiet) {
  placedGroup.clear(); placed.length = 0; pathBuf = { key: null, pts: [] };
  buildTrees();

  const want = keys.filter(k => LIB[k]);
  const missing = keys.filter(k => !LIB[k]);
  const acres = ringAcres(ring);
  const ctx = {};
  const log = [];

  // A denser candidate grid than the concept siter uses, because an arbitrary
  // list can need a dozen distinct good spots rather than four.
  const cand = [];
  for (let r = 2; r < ROWS - 2; r += 4) for (let c = 2; c < COLS - 2; c += 4) {
    const w2 = uvToWorld(c / (COLS - 1), r / (ROWS - 1));
    if (fits(w2[0], w2[1], 70)) cand.push(w2);
  }
  if (!cand.length) { toast('The property line does not enclose any mapped ground.'); return; }

  // 1. Water first. Everything with a view orients to it, and it is the one
  //    element the terrain can refuse outright.
  if (want.includes('pond')) {
    const conv = cand.map(w => ({ w: w, c: convergence(w[0], w[1]) }))
                     .filter(o => o.c >= 5).sort((a, b) => b.c - a.c).slice(0, 110);
    let best = null;
    for (const o of conv) {
      const f = findBasin(o.w[0], o.w[1], 14, true);
      if (f && !f.edge && f.acres > 0.6 && f.acres < 13 && (!best || f.acres > best.f.acres))
        best = { f: f, x: o.w[0], z: o.w[1] };
    }
    if (best) {
      addElement('pond', best.x, best.z, true, { depth: best.f.dam, confine: true });
      ctx.water = { x: best.x, z: best.z, level: best.f.level };
      log.push('pond ' + best.f.acres.toFixed(1) + ' ac');
    } else {
      log.push('no ground here will hold a pond');
    }
  }

  // 2. The main building, whichever one that is on this list.
  const HOUSE_ORDER = ['main_house', 'lodge', 'guest_cabin', 'bunkhouse', 'pavilion'];
  const houseKey = HOUSE_ORDER.find(k => want.includes(k)) ||
                   want.find(k => LIB[k] && !LIB[k].kind);
  if (houseKey) {
    let best = null;
    for (const w of cand) {
      const s = scoreLodge(w[0], w[1], ctx.water ? { f: { level: ctx.water.level }, x: ctx.water.x, z: ctx.water.z } : null);
      if (s > -900 && (!best || s > best.s)) best = { s: s, x: w[0], z: w[1] };
    }
    if (best) {
      addElement(houseKey, best.x, best.z, true);
      ctx.house = { x: best.x, z: best.z };
      log.push(LIB[houseKey].label.toLowerCase() + ' at ' + Math.round(groundAt(best.x, best.z)) + ' ft');
    }
  }
  if (!ctx.house) ctx.house = { x: ringCentreXZ()[0], z: ringCentreXZ()[1] };

  // 3. The drive, from a real public road to the main building.
  if (want.includes('driveway') || houseKey) {
    const road = nearestRoadPoint(ctx.house.x, ctx.house.z);
    if (road) {
      ctx.road = { x: road.x, z: road.z };
      const path = routeDrive(road.x, road.z, ctx.house.x, ctx.house.z);
      if (path && path.length > 2) {
        const len = layPath('driveway', path, road.name);
        log.push('drive ' + Math.round(len) + ' ft from ' + (road.name || 'the road'));
      }
    }
  }

  // 4. Everything else, biggest first - a covered arena needs the one big flat
  //    bench and a fire pit will fit anywhere left over.
  const rest = want.filter(k => k !== houseKey && k !== 'pond' && k !== 'driveway' && k !== 'trail');
  rest.sort((a, b) => {
    const fa = LIB[a].kind === 'field' ? LIB[a].r * 2 : Math.max(LIB[a].w || 0, LIB[a].d || 0);
    const fb = LIB[b].kind === 'field' ? LIB[b].r * 2 : Math.max(LIB[b].w || 0, LIB[b].d || 0);
    return fb - fa;
  });
  const scale = THREE.MathUtils.clamp(acres / 160, 0.5, 2.6);
  for (const k of rest) {
    const spec = LIB[k];
    if (spec.kind === 'path') continue;
    // Anything you would naturally have more than one of scales with the parcel.
    const copies = spec.repeat ? Math.max(1, Math.round(spec.repeat * scale)) : 1;
    for (let n = 0; n < copies; n++) {
      let best = null;
      for (const w of cand) {
        const s = scoreSpot(w[0], w[1], k, ctx);
        if (s > -1e8 && (!best || s > best.s)) best = { s: s, x: w[0], z: w[1] };
      }
      if (!best) { if (n === 0) log.push('no room left for ' + spec.label.toLowerCase()); break; }
      addElement(k, best.x, best.z, true);
      // A stand belongs beside the plot it watches, so the plot becomes its anchor.
      if (k === 'food_plot') ctx.plot = { x: best.x, z: best.z };
    }
  }

  // 5. A trail loop, if they asked for one, tying the far corners back to the house.
  if (want.includes('trail')) {
    const far = placed.filter(p => p.key === 'food_plot' || p.key === 'deer_stand' ||
                                   p.key === 'pond' || p.key === 'guest_cabin');
    let n = 0;
    for (const t of far.slice(0, 3)) {
      const path = routeDrive(ctx.house.x, ctx.house.z, t.x, t.z);
      if (path && path.length > 2) { layPath('trail', path, null); n++; }
    }
    if (n) log.push(n + ' trail' + (n === 1 ? '' : 's'));
  }

  refreshList();
  const msg = 'Built your list on ' + acres.toFixed(0) + ' ac: ' + log.join(', ') +
    '. Drag anything to move it.' +
    (missing.length ? '  (Not in the library: ' + missing.join(', ') + ')' : '');
  if (!quiet) toast(msg);
  return { placed: placed.length, missing: missing };
}

// Shared by the drive and the trails, because they differ only in width.
function layPath(key, path, roadName) {
  const spec = LIB[key];
  const v = path.map(p => new THREE.Vector3(p[0], groundAt(p[0], p[1]) + 4, p[1]));
  const curve = new THREE.CatmullRomCurve3(v, false, 'catmullrom', .3);
  const mesh = new THREE.Mesh(
    new THREE.TubeGeometry(curve, v.length * 20, spec.width / 2, 4, false),
    new THREE.MeshStandardMaterial({ color: spec.color, roughness: 1, flatShading: true }));
  mesh.receiveShadow = true; placedGroup.add(mesh);
  let len = 0; const cp = curve.getPoints(160);
  cp.forEach((p, i) => { if (i) len += p.distanceTo(cp[i - 1]); hideTreesNear(p.x, p.z, spec.width * 2.4); });
  placed.push({ key: key, label: spec.label, x: path[Math.floor(path.length / 2)][0],
                z: path[Math.floor(path.length / 2)][1], obj: mesh,
                note: Math.round(len) + ' ft' + (roadName ? ' from ' + roadName : '') });
  return len;
}

/* ========================================================== picking */
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pickGround(ev) {
  ndc.x = ev.clientX / innerWidth * 2 - 1; ndc.y = -(ev.clientY / innerHeight) * 2 + 1;
  ray.setFromCamera(ndc, camera);
  const h = ray.intersectObject(terrain, false);
  return h.length ? h[0].point : null;
}
renderer.domElement.addEventListener('dblclick', ev => {
  if (editing) {
    ndc.x = ev.clientX / innerWidth * 2 - 1; ndc.y = -(ev.clientY / innerHeight) * 2 + 1;
    ray.setFromCamera(ndc, camera);
    const hh = ray.intersectObjects(handleGroup.children, false);
    if (hh.length) {
      const ud = hh[0].object.userData;
      if (ud.vi !== undefined) {
        if (ring.length > 3) { ring.splice(ud.vi, 1); drawBoundary(); toast('Corner removed — Undo puts it back'); }
        else toast('A boundary needs at least three corners');
      }
      return;
    }
  }
  const p = pickGround(ev); if (!p) return;
  if (activeKit) { dropKit(activeKit, p.x, p.z); return; }
  const spec = LIB[activeKey];
  if (spec.kind === 'path') addPathNode(activeKey, p.x, p.z);
  else addElement(activeKey, p.x, p.z);
});
let dragging = null;
renderer.domElement.addEventListener('pointerdown', ev => {
  if (!editing || picking) return;
  ndc.x = ev.clientX / innerWidth * 2 - 1; ndc.y = -(ev.clientY / innerHeight) * 2 + 1;
  ray.setFromCamera(ndc, camera);
  const h = ray.intersectObjects(handleGroup.children, false);
  if (!h.length) return;
  const ud = h[0].object.userData;
  pushUndo();
  if (ud.mid !== undefined) {
    // Pressing a dot turns it into a real corner, and you are already dragging
    // that corner. Grabbing a dot used to do nothing at all, because it had no
    // vertex index and the drag wrote to ring[undefined].
    const i = ud.mid, q = ring[(i + 1) % ring.length];
    ring.splice(i + 1, 0, [(ring[i][0] + q[0]) / 2, (ring[i][1] + q[1]) / 2]);
    drawBoundary();
    dragging = handleGroup.children.find(o => o.userData.vi === i + 1) || null;
    if (dragging) { controls.enabled = false; toast('New corner — drag it where the line really runs'); }
    return;
  }
  dragging = h[0].object; controls.enabled = false;
});
addEventListener('pointermove', ev => {
  if (!dragging || dragging.userData.vi === undefined) return;
  const p = pickGround(ev); if (!p) return;
  ring[dragging.userData.vi] = worldToLonLat(p.x, p.z);
  dragging.position.set(p.x, dragging.position.y, p.z);
  el('s-area').textContent = ringAcres(ring).toFixed(1) + ' ac';
});
addEventListener('pointerup', () => {
  if (dragging) { dragging = null; controls.enabled = true; drawBoundary(); }
});

/* ------------------------------------------------------- the view point */
// Orbit controls swing around one pivot. By default that pivot is the middle of
// the property, which is right for a first look and useless the moment you want
// to study the pond or a far corner.
//
// So the pivot is a thing you set. Press the button, the cursor turns into a
// crosshair, click the spot you care about, and the whole view slides over so
// that spot is the centre - same angle, same height, so nothing jumps. From
// there dragging circles it and the wheel zooms into it.
//
// Earlier this was a WASD fly mode. It was more powerful and much worse: it
// asked people to learn a control scheme to answer the question "what does it
// look like from over there".
let picking = false;
let glide = null;          // an in-flight camera move
const HOME = { x: 0, z: 0 };
let pivotSet = false;

function setPicking(on) {
  picking = on;
  document.body.classList.toggle('picking', on);
  el('pickbar').style.display = on ? 'block' : 'none';
  el('pickbtn').classList.toggle('on', on);
}

// Slide rather than teleport. A 0.7 s move is the difference between "the view
// moved" and "something broke".
function glideTo(tx, ty, tz, pull) {
  const from = { c: camera.position.clone(), t: controls.target.clone() };
  const dt = new THREE.Vector3(tx, ty, tz).sub(from.t);
  const to = { c: from.c.clone().add(dt), t: new THREE.Vector3(tx, ty, tz) };
  if (pull) {
    // Ease a little closer as well, so it reads as "you went there", but never
    // so close that the parcel disappears.
    const dir = to.c.clone().sub(to.t);
    const d = dir.length();
    dir.setLength(Math.max(controls.minDistance * 2.2, d * pull));
    to.c.copy(to.t).add(dir);
  }
  glide = { from: from, to: to, t: 0, start: null };
}

// Progress comes from the clock, not from accumulated frame time. On a big
// parcel in software rendering the frame rate drops far enough that a
// per-frame counter turns a 0.7 s move into a five second crawl.
function stepGlide(now) {
  if (!glide) return;
  if (glide.start == null) glide.start = now;
  glide.t = Math.min(1, (now - glide.start) / 700);
  const e = glide.t < 0.5 ? 2 * glide.t * glide.t : 1 - Math.pow(-2 * glide.t + 2, 2) / 2;
  camera.position.lerpVectors(glide.from.c, glide.to.c, e);
  controls.target.lerpVectors(glide.from.t, glide.to.t, e);
  controls.update();
  if (glide.t >= 1) glide = null;
}

function setViewPoint(p, quiet) {
  glideTo(p.x, groundAt(p.x, p.z) + 30, p.z, 0.82);
  pivotSet = true;
  el('resetview').style.display = '';
  if (quiet) return;
  // The explainer earns its place once. After that it is in the way, so the
  // same message arrives as a toast.
  if (!setViewPoint._told) { setViewPoint._told = true; openModal('pivotmodal'); }
  else toast('View point moved — drag to circle it, scroll to zoom into it');
}

function resetViewPoint() {
  // flyTo() snaps. Let it compute the default framing, steal the answer, put the
  // camera back, and glide there instead - a snap here feels like a crash.
  const keep = { c: camera.position.clone(), t: controls.target.clone() };
  flyTo(180, 34, .86);
  const dest = { c: camera.position.clone(), t: controls.target.clone() };
  camera.position.copy(keep.c); controls.target.copy(keep.t); controls.update();
  glide = { from: keep, to: dest, t: 0, start: null };
  pivotSet = false;
  el('resetview').style.display = 'none';
  toast('Back to the middle of the property');
}

el('pickbtn').onclick = () => setPicking(!picking);
el('resetview').onclick = resetViewPoint;
addEventListener('keydown', e => {
  if (e.key === 'Escape' && picking) setPicking(false);
});

renderer.domElement.addEventListener('click', ev => {
  if (picking) {
    const p = pickGround(ev);
    if (!p) { toast('That is off the map — click on the ground'); return; }
    setPicking(false);
    setViewPoint(p);
    return;
  }
  // Shortcut for anyone who finds it: same thing without arming the button.
  if (ev.shiftKey) {
    const p = pickGround(ev);
    if (p) setViewPoint(p);
  }
});

/* =============================================================== UI */
function toast(msg) {
  const t = el('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2900);
}
function buildPalette() {
  const kw = el('kits'); kw.innerHTML = '';
  for (const k in KITS) {
    const kit = KITS[k];
    const c = document.createElement('div'); c.className = 'kit';
    c.innerHTML = '<div class="kt">' + kit.label + '</div><div class="kb">' + kit.blurb +
      '</div><button data-kit="' + k + '">PLACE THE WHOLE KIT</button>';
    c.querySelector('button').onclick = () => {
      activeKit = activeKit === k ? null : k;
      document.querySelectorAll('[data-kit]').forEach(b => b.classList.toggle('on', b.dataset.kit === activeKit));
      document.querySelectorAll('.chip').forEach(x => x.classList.remove('on'));
      toast(activeKit ? 'Double-click where you want the ' + kit.label.toLowerCase() : 'Kit cancelled');
    };
    kw.appendChild(c);
  }
  const cw = el('concepts'); cw.innerHTML = '';
  for (const ck in CONCEPTS) {
    const sec = document.createElement('div'); sec.className = 'concept';
    sec.innerHTML = '<h4>' + KITS[ck].label + '</h4>';
    const row = document.createElement('div'); row.className = 'chips';
    for (const k of CONCEPTS[ck]) {
      const b = document.createElement('button');
      b.className = 'chip'; b.textContent = LIB[k].label; b.dataset.k = k;
      b.onclick = () => {
        activeKey = k; activeKit = null; pathBuf = { key: null, pts: [] };
        document.querySelectorAll('[data-kit]').forEach(x => x.classList.remove('on'));
        document.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x.dataset.k === k));
        el('pondrow').style.display = k === 'pond' ? 'flex' : 'none';
        toast('Double-click the ground to place: ' + LIB[k].label);
      };
      row.appendChild(b);
    }
    sec.appendChild(row); cw.appendChild(sec);
  }
}
buildPalette();

function refreshList() {
  const box = el('placedlist'); el('pcount').textContent = placed.length;
  if (!placed.length) { box.innerHTML = '<div class="empty">Nothing placed yet.</div>'; return; }
  box.innerHTML = '';
  placed.forEach((p, i) => {
    const d = document.createElement('div'); d.className = 'prow';
    d.innerHTML = '<span>' + p.label + (p.note ? ' <i>' + p.note + '</i>' : '') + '</span><button>✕</button>';
    d.querySelector('button').onclick = () => { placedGroup.remove(p.obj); placed.splice(i, 1); refreshList(); };
    box.appendChild(d);
  });
}
refreshList();

/* ------------------------------------------------- the client's own list */
// If the intake captured a list of structures, that list is the first thing on
// screen and one button builds it. The stock concepts stay underneath for
// people who did not name anything.
(function wishUI() {
  const box = el('wishbox');
  const wish = (P.wish || []).filter(k => LIB[k]);
  const unknown = (P.wish || []).filter(k => !LIB[k]);
  if (!wish.length) { box.style.display = 'none'; return; }
  el('wishitems').innerHTML = wish.map(k =>
    '<span class="wchip">' + LIB[k].label + '</span>').join('') +
    (unknown.length ? '<span class="wchip miss">not in the library: ' + unknown.join(', ') + '</span>' : '');
  el('wishbtn').onclick = () => autoSiteWish(P.wish || []);
})();

/* ---------------------------------------------------- hover labels */
const labelLayer = el('labels');
let labelsOn = true;
function updateLabels() {
  if (!labelsOn) { if (labelLayer.children.length) labelLayer.innerHTML = ''; return; }
  while (labelLayer.children.length < placed.length) {
    const s = document.createElement('div'); s.className = 'lbl'; labelLayer.appendChild(s);
  }
  while (labelLayer.children.length > placed.length) labelLayer.lastChild.remove();
  const v = new THREE.Vector3();
  placed.forEach((p, i) => {
    const node = labelLayer.children[i];
    v.set(p.x, groundAt(p.x, p.z) + 80, p.z).project(camera);
    if (v.z > 1 || v.x < -1.05 || v.x > 1.05 || v.y < -1.05 || v.y > 1.05) { node.style.display = 'none'; return; }
    node.style.display = 'block';
    node.textContent = p.label + (p.note ? '  ·  ' + p.note : '');
    node.style.left = ((v.x + 1) / 2 * innerWidth) + 'px';
    node.style.top = ((-v.y + 1) / 2 * innerHeight) + 'px';
  });
}

/* ------------------------------------------------------- scale bar */
// Feet per pixel at the depth the camera is actually looking at, so the bar means
// something at any height or zoom instead of being decorative.
function updateScale() {
  const dist = camera.position.distanceTo(controls.target);
  const vh = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * dist;
  const ftPerPx = vh / innerHeight;
  const nice = [25,50,100,150,200,300,400,500,660,1000,1320,2000,2640,4000,5280,10560];
  const target = ftPerPx * 190;
  let ft = nice[nice.length - 1];
  for (const n of nice) if (n >= target) { ft = n; break; }
  el('scalebar').style.width = (ft / ftPerPx) + 'px';
  el('scaletext').textContent = ft >= 5280 ? (ft / 5280).toFixed(ft % 5280 ? 1 : 0) + ' mi' : ft.toLocaleString() + ' ft';
}

/* ---------------------------------------------------------- capture */
function heading() {
  const d = new THREE.Vector3(); camera.getWorldDirection(d);
  const deg = (THREE.MathUtils.radToDeg(Math.atan2(d.x, -d.z)) + 360) % 360;
  return ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'][Math.round(deg / 22.5) % 16];
}
const LOOKS = {
  lodge: 'Lodge - board-and-batten or vertical metal siding in deep charcoal or weathered barn red, standing-seam dark metal roof, deep covered porch on the view side, stone chimney, warm interior light in two or three windows',
  equipment_barn: 'Equipment barn - matching metal siding, larger footprint, gravel apron, open bay doors',
  horse_barn: 'Horse barn - long low metal or timber barn, centre aisle, cupola vents',
  covered_arena: 'Covered arena - large clear-span metal building, open sides',
  guest_cabin: 'Guest cabin - small timber cabin, metal roof, covered porch',
  pavilion: 'Open pavilion - timber posts, metal roof, no walls',
  skinning_shed: 'Skinning shed - small utilitarian metal outbuilding',
  deer_stand: 'Elevated box stand - weathered timber, small, on four legs',
  pond: 'Pond - still dark green-brown water with sky reflection, shoreline following the valley floor exactly as shown, low unmanicured grass bank',
  dock: 'Dock - simple timber dock, no railing',
  driveway: 'Driveway - compacted crushed granite, warm buff-grey, softly curving, mown shoulders',
  trail: 'Trail - mown or dirt two-track through timber',
  paddock: 'Paddocks - grazed grass, board fencing, gates',
  food_plot: 'Food plots - distinct rectilinear green clearings inside the timber, crop texture not lawn',
  putting_green: 'Putting green - tight mown bentgrass, subtle contour, sand bunker',
  fire_pit: 'Fire pit - stone ring, gravel surround, a few chairs',
};
function visibleKeys() {
  const f = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const set = new Set(), v = new THREE.Vector3();
  for (const p of placed) { v.set(p.x, groundAt(p.x, p.z), p.z); if (f.containsPoint(v)) set.add(p.key); }
  return Array.from(set);
}
// The detailed option spells out where every numbered thing sits in the frame
// and where it sits on the ground. It is verbose on purpose: a model that has
// been told "3 is horizontally centred, lower middle, 640 ft south-west of the
// house and 37 ft below it" does not slide the barn up the hill to balance the
// composition.
function placementBlock() {
  if (!LASTPLAN.length) return '';
  const rows = LASTPLAN.map(o => {
    const spec = LIB[o.key] || {};
    const size = spec.kind === 'field' ? Math.round(spec.r * 2) + ' ft across'
               : spec.w ? spec.w + ' x ' + spec.d + ' ft, about ' + spec.h + ' ft tall'
               : (o.note || '');
    const where = 'IN FRAME: ' + framePos(o.nx, o.ny) + ' (' +
      Math.round(o.nx * 100) + '% across, ' + Math.round(o.ny * 100) + '% down)';
    const ground = o.dist
      ? 'ON THE GROUND: ' + o.dist + ' ft ' + o.compass + ' of the main building, ' +
        (o.drop > 8 ? Math.abs(o.drop) + ' ft below it' :
         o.drop < -8 ? Math.abs(o.drop) + ' ft above it' : 'at much the same level') +
        ', ' + o.elev + ' ft elevation'
      : 'ON THE GROUND: the main building, at ' + o.elev + ' ft elevation';
    return o.n + '. ' + o.label.toUpperCase() + (size ? ' - ' + size : '') +
           '\n   ' + where + '\n   ' + ground;
  });
  return 'EXACT PLACEMENT - the numbers match the labels in Image 1. Every one of these\n' +
         'must appear at the position described. Do not move, merge, omit or add to this list.\n' +
         rows.join('\n') + '\n\n';
}

function buildPrompt() {
  const lines = visibleKeys().map(k => LOOKS[k]).filter(Boolean).map(s => '- ' + s);
  if (!lines.length) lines.push('- (no built elements in frame; render the land as it is)');
  const agl = Math.round(camera.position.y - groundAt(camera.position.x, camera.position.z));
  const d = new THREE.Vector3(); camera.getWorldDirection(d);
  const pitch = Math.round(THREE.MathUtils.radToDeg(Math.asin(-d.y)));
  const mode = el('shotmode') ? el('shotmode').value : 'arrows';
  const labelled = mode !== 'clean';
  const arrows = mode === 'arrows';
  const detailed = el('promptmode') && el('promptmode').value === 'detailed';

  // Where in the world this is, from the data rather than from memory. Region
  // and canopy density change the vegetation, the light and the architecture the
  // model reaches for, and it is the cheapest accuracy you can buy in a prompt.
  const pl = P.place || {};
  const where = pl.state ? ((pl.county ? pl.county + ', ' : '') + pl.state) : 'the rural United States';
  // Describe the trees that are ON SCREEN, not the ones the survey found. If
  // the fill slider has been moved, the picture and the prompt have to agree -
  // an image model handed "32% wooded" alongside a picture of a closed canopy
  // splits the difference and gets both wrong.
  const surveyed = P.canopy_pct;
  const canopy = surveyed == null ? null
    : treeFill <= 1 ? surveyed * treeFill
    : surveyed + (95 - surveyed) * Math.min(1, treeFill - 1);
  const cover = canopy == null ? 'mixed woodland and open ground'
    : canopy > 78 ? 'heavily wooded, effectively closed canopy across the whole property'
    : canopy > 55 ? 'densely wooded, mostly closed canopy with a few openings'
    : canopy > 28 ? 'roughly ' + Math.round(canopy) + '% wooded — timber blocks separated by open pasture'
    : canopy > 10 ? 'mostly open pasture with scattered timber and hedgerows'
    : 'open ground with only a thin fringe of trees';
  const relief = P.elev.relief > 200 ? 'steep, strongly folded ground'
    : P.elev.relief > 80 ? 'rolling ground with defined ridges and draws'
    : 'gently rolling, nearly flat ground';
  const region = (pl.state_code === 'SC' || pl.state_code === 'NC' || pl.state_code === 'GA' ||
                  pl.state_code === 'VA' || pl.state_code === 'AL')
    ? 'Southeastern Piedmont' : (pl.state || 'rural American');

  const extra = [];
  if (nRoads) extra.push('- Existing public roads run through and past the property. Keep them exactly where they are, including where they leave the frame.');
  if (nStreams) extra.push('- Existing creeks and drainages are shown in blue. Keep their courses exactly.');
  if (canopy != null && Math.abs(canopy - surveyed) > 4) {
    extra.push('- The tree cover shown is ' + Math.round(canopy) + '%, adjusted by hand from the ' +
      Math.round(surveyed) + '% the canopy survey recorded. Match the picture, not the survey.');
  }
  if (labelled) extra.push('- Image 1 has NUMBERED NAME LABELS over each structure telling you what it is' +
    (arrows ? ', each joined by a thin white line to a white dot ON the structure it names' : '') +
    '. Use them to decide what each grey volume should become. DO NOT render the labels, the numbers, the text, the dark pills' +
    (arrows ? ', the leader lines or the white dots' : '') +
    ' - the finished image must contain no text or markup of any kind.');

  return 'Image 1 is a 3D massing study of a real property, built from real LiDAR terrain,\n' +
'real tree-canopy data, real public road centrelines and real mapped watercourses.\n' +
'LOCATION: ' + where + '. The land is ' + relief + ', ' + cover + '.\n' +
'The camera looks ' + heading() + ' from ' + agl + ' ft above ground at a ' + pitch + ' degree tilt.\n' +
'Grey volumes are proposed buildings at true scale. Blue surfaces are water.\n' +
'Tan ribbons are roads and trails.\n\n' +
'Produce a photorealistic aerial drone rendering of this property AS BUILT, from the exact\n' +
'camera position and angle of Image 1.\n\n' +
'ABSOLUTE CONSTRAINTS - these override every aesthetic consideration:\n' +
'- Keep the terrain, ridge lines, tree lines, creek corridors, roads and property shape of\n' +
'  Image 1 EXACTLY as they are. Do not reshape a hill. Do not move a road. Do not add a\n' +
'  mountain, lake or horizon feature that is not in Image 1.\n' +
'- Replace each grey volume with a finished building at the SAME position, footprint and\n' +
'  height. Do not move, resize, add or delete any volume.\n' +
'- Water must occupy exactly the shape shown. It follows the valley floor. Do not round it\n' +
'  into a lens, do not shrink it, and do not move it uphill.\n' +
(extra.length ? extra.join('\n') + '\n' : '') +
'- Do not render any text, label, number, logo or signage anywhere in the image.\n\n' +
(detailed ? placementBlock() : '') +
'ELEMENTS VISIBLE IN THIS VIEW:\n' + lines.join('\n') + '\n\n' +
'CHARACTER: ' + region + ' rural, understated, a working property - not a resort.\n' +
'Vegetation must match ' + where + ': native species, correct for that latitude and climate.\n' +
'LIGHT: late afternoon, sun low from the west, long soft shadows, slight golden warmth,\n' +
'light haze on the far treeline. Season: early autumn, hardwoods just beginning to turn.\n' +
'QUALITY: photographic, full-frame camera with a 35 mm lens from a drone. Natural colour.\n' +
'No HDR halos, no oversaturation, no lens flare, no vignette, no painterly style, no CGI\n' +
'plastic sheen.\n\nAspect ratio 16:9. Resolution 2K.';
}
function openModal(id) { document.querySelectorAll('.modal').forEach(m => m.classList.remove('open')); el(id).classList.add('open'); }
function closeModals() { document.querySelectorAll('.modal').forEach(m => m.classList.remove('open')); }

/* ---------------------------------------------- capture + labelled PNG */
// The capture is the product. An image model has no coordinate system, so the
// only reliable way to tell it where a barn goes is to show it - and then to
// name the grey box so it knows a barn is a barn and not a lodge.
//
// Three images come out of one capture: clean, numbered names, and numbered
// names with leader lines to the thing each one names. The prompt comes in two
// depths, and the detailed one is keyed to the same numbers, so "3" in the
// picture and "3." in the text are the same building.
let shotClean = null, shotLabels = null, shotArrows = null;
let LASTPLAN = [];

// Work out where every visible element lands in the frame, once, and let both
// the label drawing and the prompt read from it. Two passes that each compute
// their own positions is how the words and the text drift apart.
function labelPlan(imgW, imgH) {
  const v = new THREE.Vector3();
  const out = [];
  const house = placed.find(p => p.key === 'main_house' || p.key === 'lodge');
  placed.forEach(p => {
    const spec = LIB[p.key] || {};
    if (spec.kind === 'path') return;                 // a drive has no one point
    v.set(p.x, groundAt(p.x, p.z) + 60, p.z).project(camera);
    if (v.z > 1 || v.x < -1 || v.x > 1 || v.y < -1 || v.y > 1) return;
    const nx = (v.x + 1) / 2, ny = (-v.y + 1) / 2;
    const o = {
      key: p.key, label: p.label, note: p.note || '',
      ax: nx * imgW, ay: ny * imgH, nx: nx, ny: ny,
      elev: Math.round(groundAt(p.x, p.z)),
      x: p.x, z: p.z,
    };
    if (house && p !== house) {
      const dx = p.x - house.x, dz = p.z - house.z;
      o.dist = Math.round(Math.hypot(dx, dz));
      const deg = (THREE.MathUtils.radToDeg(Math.atan2(dx, -dz)) + 360) % 360;
      o.compass = ['north','north-east','east','south-east','south','south-west','west','north-west'
                  ][Math.round(deg / 45) % 8];
      o.drop = Math.round(groundAt(house.x, house.z) - o.elev);
    }
    out.push(o);
  });
  // Number them the way a person reads a picture: left to right, top to bottom.
  out.sort((a, b) => (a.ny - b.ny) * 1.6 + (a.nx - b.nx));
  out.forEach((o, i) => o.n = i + 1);
  return out;
}

// Where in the frame, in words. An image model does far better with "just left
// of centre, two thirds down" than with a pixel coordinate.
function framePos(nx, ny) {
  const h = nx < 0.2 ? 'far left' : nx < 0.4 ? 'left of centre'
          : nx < 0.6 ? 'horizontally centred' : nx < 0.8 ? 'right of centre' : 'far right';
  const v = ny < 0.25 ? 'near the top' : ny < 0.45 ? 'upper middle'
          : ny < 0.6 ? 'vertically centred' : ny < 0.8 ? 'lower middle' : 'near the bottom';
  return h + ', ' + v;
}

function drawLabelledPNG(baseURL, arrows) {
  return new Promise(res => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);

      // Small. The old size was image height / 46, which put 30 px type on a
      // 1400 px frame and buried the property under its own captions.
      const fs = Math.max(10, Math.round(img.height / 72));
      const pad = Math.round(fs * 0.55), h = Math.round(fs * 1.75);
      g.font = '600 ' + fs + 'px system-ui, -apple-system, Segoe UI, sans-serif';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';

      const plan = labelPlan(img.width, img.height);
      LASTPLAN = plan;
      const boxes = [];
      const hits = (b) => boxes.some(o => !(b.x + b.w < o.x - 4 || b.x > o.x + o.w + 4 ||
                                            b.y + b.h < o.y - 3 || b.y > o.y + o.h + 3));

      // Candidate offsets around the anchor, nearest first. A leader line only
      // has to be long enough to clear its neighbours.
      // The nearest ring starts well clear of the anchor on purpose. Sit a label
      // right on top of the thing it names and the leader line disappears under
      // the pill, which is how the arrow mode ended up looking identical to the
      // plain one.
      const RING = [];
      for (const r of [3.0, 4.2, 5.6, 7.2, 9.5, 12]) {
        for (const a of [-90, -62, -118, -38, -142, -20, -160, 0, 180, 45, 135, 90]) {
          RING.push([Math.cos(a * Math.PI / 180) * fs * r * 1.5, Math.sin(a * Math.PI / 180) * fs * r]);
        }
      }

      plan.forEach(o => {
        const text = o.n + ' · ' + o.label.toUpperCase();
        const w = g.measureText(text).width + pad * 2;
        let box = null;
        for (const d of RING) {
          const b = { x: o.ax + d[0] - w / 2, y: o.ay + d[1] - h / 2, w: w, h: h };
          if (b.x < 4 || b.y < 4 || b.x + b.w > img.width - 4 || b.y + b.h > img.height - 4) continue;
          if (hits(b)) continue;
          box = b; break;
        }
        if (!box) {
          box = { x: Math.min(Math.max(4, o.ax - w / 2), img.width - w - 4),
                  y: Math.min(Math.max(4, o.ay - h * 2), img.height - h - 4), w: w, h: h };
        }
        boxes.push(box);
        o.box = box;
      });

      // Leader lines first, so the pills sit on top of their own tails.
      if (arrows) {
        plan.forEach(o => {
          const b = o.box;
          const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
          // Meet the pill at its edge rather than its centre.
          const dx = o.ax - cx, dy = o.ay - cy, L = Math.hypot(dx, dy) || 1;
          const ex = cx + dx / L * Math.min(b.w / 2 + 2, L), ey = cy + dy / L * Math.min(b.h / 2 + 2, L);
          g.strokeStyle = 'rgba(255,255,255,.95)';
          g.lineWidth = Math.max(1.5, fs / 7);
          g.beginPath(); g.moveTo(ex, ey); g.lineTo(o.ax, o.ay); g.stroke();
          g.strokeStyle = 'rgba(12,16,20,.55)';
          g.lineWidth = Math.max(0.7, fs / 16);
          g.beginPath(); g.moveTo(ex, ey); g.lineTo(o.ax, o.ay); g.stroke();
          // A ring on the thing itself, which is the actual "this one" marker.
          g.beginPath(); g.arc(o.ax, o.ay, Math.max(3, fs * 0.34), 0, 6.283);
          g.fillStyle = 'rgba(255,255,255,.95)'; g.fill();
          g.lineWidth = Math.max(1, fs / 10); g.strokeStyle = 'rgba(12,16,20,.8)'; g.stroke();
        });
      }

      plan.forEach(o => {
        const b = o.box;
        const text = o.n + ' · ' + o.label.toUpperCase();
        g.fillStyle = 'rgba(12,16,20,.88)';
        if (g.roundRect) { g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, b.h / 2); g.fill(); }
        else g.fillRect(b.x, b.y, b.w, b.h);
        g.fillStyle = '#ffffff';
        g.fillText(text, b.x + pad, b.y + b.h / 2 + 0.5);
      });

      res(c.toDataURL('image/png'));
    };
    img.onerror = () => res(baseURL);
    img.src = baseURL;
  });
}

function currentShot() {
  const m = el('shotmode') ? el('shotmode').value : 'arrows';
  return m === 'clean' ? shotClean : m === 'labels' ? (shotLabels || shotClean)
                                                    : (shotArrows || shotClean);
}

function syncShotButtons() {
  const m = el('shotmode') ? el('shotmode').value : 'arrows';
  const src = currentShot();
  if (src) el('shotimg').src = src;
  const slug = (P.name || 'property').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  if (src) {
    el('dlmain').href = src;
    el('dlmain').download = slug + '-massing-' + m + '.png';
  }
  if (shotClean) { el('dlclean').href = shotClean; el('dlclean').download = slug + '-massing-clean.png'; }
  el('dlclean').style.display = m === 'clean' ? 'none' : '';
  el('promptbox').value = buildPrompt();
}

async function capture() {
  labelLayer.style.display = 'none';
  handleGroup.visible = false;
  renderer.render(scene, camera);
  shotClean = renderer.domElement.toDataURL('image/png');
  if (placed.length) {
    shotArrows = await drawLabelledPNG(shotClean, true);
    shotLabels = await drawLabelledPNG(shotClean, false);
  } else {
    shotArrows = shotLabels = shotClean;
    LASTPLAN = [];
  }
  labelLayer.style.display = '';
  handleGroup.visible = editing;
  syncShotButtons();
  openModal('shotmodal');
}

document.querySelectorAll('[data-close]').forEach(b => b.onclick = closeModals);
document.querySelectorAll('[data-open]').forEach(b => b.onclick = () => {
  el('menu').classList.remove('open');
  if (b.dataset.open === 'shot') capture();
  else openModal(b.dataset.open);
});
el('menubtn').onclick = e => { e.stopPropagation(); el('menu').classList.toggle('open'); };
addEventListener('click', e => { if (!el('menu').contains(e.target)) el('menu').classList.remove('open'); });
el('copyprompt').onclick = () => {
  const t = el('promptbox'); t.select(); document.execCommand('copy');
  el('copyprompt').textContent = 'COPIED ✓'; setTimeout(() => el('copyprompt').textContent = 'COPY PROMPT', 1400);
};
el('undobnd').onclick = undoBoundary;
el('resetbnd').onclick = resetBoundary;
el('shotmode').onchange = syncShotButtons;
el('promptmode').onchange = syncShotButtons;

/* --------------------------------------------------- boundary loading */
function loadRing(text, label) {
  const pairs = [];
  const re = /(-?\d+\.\d+)[,\s]+(-?\d+\.\d+)(?:[,\s]+-?[\d.]+)?/g;
  let m;
  while ((m = re.exec(text))) {
    const lo = parseFloat(m[1]), la = parseFloat(m[2]);
    if (lo > bw - .03 && lo < be + .03 && la > bs - .03 && la < bn + .03) pairs.push([lo, la]);
  }
  if (pairs.length < 4) { toast('No boundary polygon found in ' + label); return; }
  pushUndo();
  ring = pairs; isPlaceholder = false; drawBoundary();
  toast('Property line replaced — ' + pairs.length + ' points from ' + label);
  closeModals();
}
el('kmlfile').onchange = async e => { const f = e.target.files[0]; if (f) loadRing(await f.text(), f.name); };
el('pastebtn').onclick = () => loadRing(el('pastebox').value, 'pasted text');
addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('dropping'); });
addEventListener('dragleave', () => document.body.classList.remove('dropping'));
addEventListener('drop', async e => {
  e.preventDefault(); document.body.classList.remove('dropping');
  const f = e.dataTransfer.files[0]; if (f) loadRing(await f.text(), f.name);
});

/* ------------------------------------------------------- misc controls */
el('sunaz').oninput = e => { sunAz = +e.target.value; placeSun(); };
el('sunel').oninput = e => { sunEl = +e.target.value; placeSun(); };
el('ponddepth').oninput = e => { pondDepth = +e.target.value; el('ponddepthv').textContent = pondDepth + ' ft'; };
el('treetog').onchange = e => treeGroup.visible = e.target.checked;
el('ctxtog').onchange = e => contextGroup.visible = e.target.checked;
el('labeltog').onchange = e => { labelsOn = e.target.checked; updateLabels(); };
el('edittog').onchange = e => {
  editing = e.target.checked;
  el('editkit').style.display = editing ? '' : 'none';
  el('boundarybox').classList.toggle('editing', editing);
  drawHandles();
  toast(editing
    ? 'Drag a white ball to move a corner. Press a yellow dot to make a new one.'
    : 'Property line locked');
};
el('resettrees').onclick = () => { buildTrees(); toast('Trees restored'); };
el('treedens').oninput = e => {
  treeFill = +e.target.value / 100;
  el('treedensv').textContent = treeFill <= 1
    ? 'survey ' + Math.round(treeFill * 100) + '%'
    : (treeFill >= 1.995 ? 'FULL' : 'plant +' + Math.round((treeFill - 1) * 100) + '%');
};
el('treedens').onchange = () => {
  buildTrees();
  const planted = treeData.filter(t => t.planted).length;
  toast(planted
    ? treeData.length.toLocaleString() + ' trees — ' + planted.toLocaleString() +
      ' of them planted by you inside the property line'
    : treeData.length.toLocaleString() + ' trees, all from the canopy survey');
  el('s-trees').textContent = treeData.length.toLocaleString() + (planted ? ' (+' + planted.toLocaleString() + ')' : '');
};
document.querySelectorAll('[data-auto]').forEach(b => b.onclick = () => {
  toast('Working out a layout…');
  setTimeout(() => { try { autoSite(b.dataset.auto); } catch (e) { toast('Auto-site failed: ' + e.message); console.error(e); } }, 40);
});
el('clearall').onclick = () => {
  placedGroup.clear(); placed.length = 0; pathBuf = { key: null, pts: [] };
  buildTrees(); refreshList(); toast('Cleared');
};
const FIT = (Math.max(W, D) / 2) / Math.tan(THREE.MathUtils.degToRad(22.5)) * 1.15;
// Every preset is the same framing at a different compass bearing, aimed at the
// centre of the PROPERTY LINE rather than the centre of the downloaded tile -
// the two are rarely the same, which is what used to push the parcel into a
// corner and fill half the frame with sky.
const ringCentre = ringCentreXZ;
function flyTo(bearingDeg, pitchDeg, fill) {
  const c = ringCentre(), ty = groundAt(c[0], c[1]) + 40;
  const dist = FIT * (fill || .82);
  const p = THREE.MathUtils.degToRad(pitchDeg), b2 = THREE.MathUtils.degToRad(bearingDeg);
  camera.position.set(c[0] + Math.sin(b2) * dist * Math.cos(p),
                      ty + dist * Math.sin(p),
                      c[1] + Math.cos(b2) * dist * Math.cos(p));
  controls.target.set(c[0], ty, c[1]);
  controls.update();
}
for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => {
  const v = b.dataset.view;
  if (v === 'entrance') flyTo(180, 34, .86);
  if (v === 'north') flyTo(0, 34, .86);
  if (v === 'west') flyTo(270, 34, .86);
  if (v === 'top') flyTo(180, 88, 1.0);
};

/* ============================================================== loop */
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
buildTrees();
drawBoundary();
el('s-relief').textContent = P.elev.relief + ' ft';
el('s-elev').textContent = P.elev.min + '–' + P.elev.max + ' ft';
el('s-trees').textContent = P.tu.length.toLocaleString();
el('s-roads').textContent = nRoads + ' seg';
el('s-water').textContent = nStreams + ' seg';
el('attrline').textContent = (P.attr || '') + ' Roads: US Census TIGER/Line. Water: USGS 3DHP.';
if (P.place && P.place.state) {
  el('s-place').textContent = (P.place.county ? P.place.county.replace(' County','') + ', ' : '') + (P.place.state_code || P.place.state);
}
if (P.canopy_pct != null) el('s-canopy').textContent = P.canopy_pct + '%';
if (P.place && P.place.state) {
  el('p-where').textContent = (P.place.county ? P.place.county + ', ' : '') + P.place.state;
}
flyTo(180, 34, .86);
el('loading').style.display = 'none';
// Handles for the console and for an agent driving the page headlessly.
window.PRS = { P: P, CTX: CTX, scene: scene, camera: camera, controls: controls,
  placed: placed, THREE: THREE, autoSite: autoSite, autoSiteWish: autoSiteWish,
  setViewPoint: setViewPoint, resetViewPoint: resetViewPoint, setPicking: setPicking,
  ringCentreXZ: ringCentreXZ, glideActive: () => glide ? glide.t.toFixed(2) : null,
  handleGroup: handleGroup, handleCount: () => handleGroup.children.length,
  lastPlan: () => LASTPLAN,
  drawBoundary: drawBoundary, pushUndo: pushUndo, get ring() { return ring; },
  LIB: LIB, buildTrees: buildTrees,
  findBasin: findBasin, impound: impound,
  convergence: convergence, scoreLodge: scoreLodge, routeDrive: routeDrive,
  nearestRoadPoint: nearestRoadPoint, addElement: addElement, capture: capture,
  buildPrompt: buildPrompt, uvToWorld: uvToWorld, worldToUV: worldToUV,
  dims: { W: W, D: D, COLS: COLS, ROWS: ROWS } };
(function animate(t) {
  requestAnimationFrame(animate);
  stepGlide(t || 0);
  controls.update();
  updateLabels(); updateScale();
  const agl = Math.round(camera.position.y - groundAt(camera.position.x, camera.position.z));
  el('hud').textContent = heading() + '  ·  ' + agl + ' ft AGL  ·  ' + placed.length + ' placed';
  renderer.render(scene, camera);
})();
