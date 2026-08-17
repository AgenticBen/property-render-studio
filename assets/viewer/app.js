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
  if (!editing) return;
  const g = new THREE.SphereGeometry(26, 12, 10);
  const gm = new THREE.SphereGeometry(17, 10, 8);
  ring.forEach((p, i) => {
    const w2 = lonlatToWorld(p[0], p[1]);
    const s = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff }));
    s.position.set(w2[0], groundAt(w2[0], w2[1]) + 60, w2[1]);
    s.userData.vi = i; handleGroup.add(s);
    // Midpoint on every edge. Double-click one and it becomes a real corner -
    // the usual way to add detail where a boundary bends.
    const q = ring[(i + 1) % ring.length];
    const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const w3 = lonlatToWorld(mid[0], mid[1]);
    const s2 = new THREE.Mesh(gm, new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: .45 }));
    s2.position.set(w3[0], groundAt(w3[0], w3[1]) + 55, w3[1]);
    s2.userData.mid = i; handleGroup.add(s2);
  });
}

/* ==================================================== element library */
const LIB = {
  lodge:          { label: 'Lodge / barndominium', w: 80, d: 40, h: 26, color: 0x9aa0a5, clear: 130 },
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
};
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
      if (ud.mid !== undefined) {
        const i = ud.mid, q = ring[(i + 1) % ring.length];
        ring.splice(i + 1, 0, [(ring[i][0] + q[0]) / 2, (ring[i][1] + q[1]) / 2]);
        drawBoundary(); toast('Corner added — drag it where you want it');
      } else if (ring.length > 3) {
        ring.splice(ud.vi, 1); drawBoundary(); toast('Corner removed');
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
  if (!editing) return;
  ndc.x = ev.clientX / innerWidth * 2 - 1; ndc.y = -(ev.clientY / innerHeight) * 2 + 1;
  ray.setFromCamera(ndc, camera);
  const h = ray.intersectObjects(handleGroup.children, false);
  if (h.length) { dragging = h[0].object; controls.enabled = false; }
});
addEventListener('pointermove', ev => {
  if (!dragging) return;
  const p = pickGround(ev); if (!p) return;
  ring[dragging.userData.vi] = worldToLonLat(p.x, p.z);
  dragging.position.set(p.x, groundAt(p.x, p.z) + 60, p.z);
});
addEventListener('pointerup', () => {
  if (dragging) { dragging = null; controls.enabled = true; drawBoundary(); }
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
function buildPrompt() {
  const lines = visibleKeys().map(k => LOOKS[k]).filter(Boolean).map(s => '- ' + s);
  if (!lines.length) lines.push('- (no built elements in frame; render the land as it is)');
  const agl = Math.round(camera.position.y - groundAt(camera.position.x, camera.position.z));
  const d = new THREE.Vector3(); camera.getWorldDirection(d);
  const pitch = Math.round(THREE.MathUtils.radToDeg(Math.asin(-d.y)));
  const labelled = el('shotmode') && el('shotmode').value === 'labelled';

  // Where in the world this is, from the data rather than from memory. Region
  // and canopy density change the vegetation, the light and the architecture the
  // model reaches for, and it is the cheapest accuracy you can buy in a prompt.
  const pl = P.place || {};
  const where = pl.state ? ((pl.county ? pl.county + ', ' : '') + pl.state) : 'the rural United States';
  const canopy = P.canopy_pct;
  const cover = canopy == null ? 'mixed woodland and open ground'
    : canopy > 60 ? 'densely wooded, mostly closed canopy'
    : canopy > 30 ? 'roughly ' + Math.round(canopy) + '% wooded — timber blocks separated by open pasture'
    : 'mostly open pasture with scattered timber and hedgerows';
  const relief = P.elev.relief > 200 ? 'steep, strongly folded ground'
    : P.elev.relief > 80 ? 'rolling ground with defined ridges and draws'
    : 'gently rolling, nearly flat ground';
  const region = (pl.state_code === 'SC' || pl.state_code === 'NC' || pl.state_code === 'GA' ||
                  pl.state_code === 'VA' || pl.state_code === 'AL')
    ? 'Southeastern Piedmont' : (pl.state || 'rural American');

  const extra = [];
  if (nRoads) extra.push('- Existing public roads run through and past the property. Keep them exactly where they are, including where they leave the frame.');
  if (nStreams) extra.push('- Existing creeks and drainages are shown in blue. Keep their courses exactly.');
  if (labelled) extra.push('- Image 1 has NAME LABELS drawn over each structure telling you what it is. Use them to decide what each grey volume should become. DO NOT render the labels, the text, or the dark pill shapes behind them - the finished image must contain no text of any kind.');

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
'ELEMENTS VISIBLE IN THIS VIEW:\n' + lines.join('\n') + '\n\n' +
'CHARACTER: ' + region + ' rural, understated, a working property - not a resort.\n' +
'Vegetation must match ' + where + ': native species, correct for that latitude and climate.\n' +
'LIGHT: late afternoon, sun low from the west, long soft shadows, slight golden warmth,\n' +
'light haze on the far treeline. Season: early autumn, hardwoods just beginning to turn.\n' +
'QUALITY: photographic, full-frame camera with a 35 mm lens from a drone. Natural colour.\n' +
'No HDR halos, no oversaturation, no lens flare, no vignette, no painterly style, no CGI\n' +
'plastic sheen.\n\nAspect ratio 16:9. Resolution 2K.';
}
const MEM = {};
function keyGet(p) { const k = 'key_' + p; try { return localStorage.getItem(k) || MEM[k]; } catch (e) { return MEM[k]; } }
function keySet(p, v) { const k = 'key_' + p; MEM[k] = v; try { localStorage.setItem(k, v); } catch (e) {} }

function openModal(id) { document.querySelectorAll('.modal').forEach(m => m.classList.remove('open')); el(id).classList.add('open'); }
function closeModals() { document.querySelectorAll('.modal').forEach(m => m.classList.remove('open')); }

/* ------------------------------------------------------------ gallery */
// Renders come back as base64 in the API response and live only in memory until
// they are saved. IndexedDB is the right home - localStorage caps around 5 MB,
// which is roughly one 2K PNG.
let DB = null;
function db() {
  return new Promise((res, rej) => {
    if (DB) return res(DB);
    const rq = indexedDB.open('prs_gallery', 1);
    rq.onupgradeneeded = e => e.target.result.createObjectStore('renders', { keyPath: 'id', autoIncrement: true });
    rq.onsuccess = e => { DB = e.target.result; res(DB); };
    rq.onerror = () => rej(new Error('no IndexedDB'));
  });
}
async function galSave(rec) {
  try { const d = await db();
    await new Promise(r => { const t = d.transaction('renders', 'readwrite');
      t.objectStore('renders').add(rec); t.oncomplete = r; });
    toast('Saved to the gallery');
  } catch (e) { toast('Could not save: ' + e.message); }
}
async function galAll() {
  try { const d = await db();
    return await new Promise(r => { const t = d.transaction('renders', 'readonly');
      const q = t.objectStore('renders').getAll(); q.onsuccess = () => r(q.result || []); });
  } catch (e) { return []; }
}
async function galDel(id) {
  const d = await db();
  await new Promise(r => { const t = d.transaction('renders', 'readwrite');
    t.objectStore('renders').delete(id); t.oncomplete = r; });
}
async function showGallery() {
  const box = el('gallist'); const items = await galAll();
  el('galcount').textContent = items.length;
  if (!items.length) { box.innerHTML = '<div class="empty">No renders saved yet. Make one from the screenshot screen and press Save to gallery.</div>'; return; }
  box.innerHTML = '';
  items.reverse().forEach(it => {
    const d = document.createElement('div'); d.className = 'galitem';
    d.innerHTML = '<img src="' + it.img + '"><div class="gm"><b>' + (it.title || 'Render') +
      '</b><span>' + (it.when || '') + ' · ' + (it.model || '') + '</span></div>' +
      '<div class="ga"><a download="render.png">DOWNLOAD</a><button>DELETE</button></div>';
    d.querySelector('a').href = it.img;
    d.querySelector('button').onclick = async () => { await galDel(it.id); showGallery(); };
    box.appendChild(d);
  });
}

/* ------------------------------------------------------- render call */
function dataURLtoBlob(u) {
  const b = atob(u.split(',')[1]), arr = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) arr[i] = b.charCodeAt(i);
  return new Blob([arr], { type: 'image/png' });
}
async function renderWithAI() {
  const prov = el('provider').value, key = keyGet(prov);
  if (!key) { openModal('keymodal'); return; }
  const btn = el('renderbtn'); btn.disabled = true; btn.textContent = 'RENDERING…';
  const src = el('shotmode').value === 'labelled' ? (shotLabelled || shotClean) : shotClean;
  const prompt = el('promptbox').value;
  let model = '';
  try {
    let out;
    if (prov === 'openai') {
      model = el('oaimodel').value;
      const fd = new FormData();
      fd.append('model', model);
      fd.append('image[]', dataURLtoBlob(src), 'massing.png');
      fd.append('prompt', prompt);
      fd.append('size', '1536x1024');
      fd.append('quality', 'high');
      fd.append('n', '1');
      // gpt-image-2 always runs inputs at high fidelity and rejects the flag.
      if (model !== 'gpt-image-2') fd.append('input_fidelity', 'high');
      const r = await fetch('https://api.openai.com/v1/images/edits', {
        method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: fd });
      const j = await r.json();
      if (!r.ok) throw new Error((j.error && j.error.message) || ('HTTP ' + r.status));
      out = 'data:image/png;base64,' + j.data[0].b64_json;
    } else {
      model = el('gemmodel').value;
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' +
        model + ':generateContent?key=' + key, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [
          { text: prompt }, { inline_data: { mime_type: 'image/png', data: src.split(',')[1] } }] }] }) });
      const j = await r.json();
      if (!r.ok) throw new Error((j.error && j.error.message) || ('HTTP ' + r.status));
      const parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
      const pt = parts.find(p => p.inline_data || p.inlineData) || {};
      const data = (pt.inline_data || pt.inlineData || {}).data;
      if (!data) throw new Error('No image came back — the model may have refused the prompt');
      out = 'data:image/png;base64,' + data;
    }
    el('shotimg').src = out;
    el('dl').style.display = '';
    el('dl').href = out;
    el('dl').download = (P.name || 'property').replace(/\s+/g, '-').toLowerCase() + '-render.png';
    el('savegal').style.display = '';
    el('savegal').onclick = () => galSave({ img: out, title: P.name + ' — ' + heading() + ' view',
      when: new Date().toLocaleString(), model: model });
    toast('Render returned. Press Save to gallery to keep it.');
  } catch (e) {
    toast('Render failed: ' + e.message);
  }
  btn.disabled = false; btn.textContent = '✨ RENDER';
}

/* ---------------------------------------------- capture + labelled PNG */
// Two images come out of one capture. The clean one is the massing study. The
// labelled one has each element's name burned into the pixels, because an image
// model reads text in the reference image and uses it to decide what a grey box
// is meant to become - a barn and a lodge are the same volume otherwise. The
// prompt then has to explicitly order the words removed from the output, which
// is why buildPrompt() adds that clause only in labelled mode.
let shotClean = null, shotLabelled = null;

function drawLabelledPNG(baseURL) {
  return new Promise(res => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const sx = img.width / innerWidth, sy = img.height / innerHeight;
      const fs = Math.max(15, Math.round(img.height / 46));
      g.font = '700 ' + fs + 'px system-ui, -apple-system, Segoe UI, sans-serif';
      g.textBaseline = 'middle';
      const v = new THREE.Vector3();
      const seen = [];
      placed.forEach(p => {
        v.set(p.x, groundAt(p.x, p.z) + 80, p.z).project(camera);
        if (v.z > 1 || v.x < -1 || v.x > 1 || v.y < -1 || v.y > 1) return;
        let x = (v.x + 1) / 2 * innerWidth * sx;
        let y = (-v.y + 1) / 2 * innerHeight * sy;
        // Nudge apart anything that would land on top of a label already drawn.
        for (let i = 0; i < 40; i++) {
          if (!seen.some(s => Math.abs(s.x - x) < 200 && Math.abs(s.y - y) < fs * 1.9)) break;
          y -= fs * 2;
        }
        seen.push({ x: x, y: y });
        const text = p.label.toUpperCase();
        const w = g.measureText(text).width;
        const px = 10, h = fs * 1.7;
        let bx = x - w / 2 - px, by = y - h / 2;
        bx = Math.max(4, Math.min(bx, img.width - w - px * 2 - 4));
        by = Math.max(4, Math.min(by, img.height - h - 4));
        g.fillStyle = 'rgba(12,16,20,.86)';
        if (g.roundRect) { g.beginPath(); g.roundRect(bx, by, w + px * 2, h, h / 2); g.fill(); }
        else g.fillRect(bx, by, w + px * 2, h);
        g.fillStyle = '#ffffff';
        g.fillText(text, bx + px, by + h / 2);
      });
      res(c.toDataURL('image/png'));
    };
    img.onerror = () => res(baseURL);
    img.src = baseURL;
  });
}

function syncShotButtons() {
  const mode = el('shotmode') ? el('shotmode').value : 'clean';
  const src = mode === 'labelled' ? (shotLabelled || shotClean) : shotClean;
  if (src) el('shotimg').src = src;
  const slug = (P.name || 'property').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  if (shotClean) { el('dlclean').href = shotClean; el('dlclean').download = slug + '-massing.png'; }
  if (shotLabelled) { el('dllab').href = shotLabelled; el('dllab').download = slug + '-massing-labelled.png'; }
  const prov = el('provider') ? el('provider').value : 'gemini';
  const has = !!keyGet(prov);
  el('renderbtn').style.display = has ? '' : 'none';
  el('nokey').style.display = has ? 'none' : '';
  el('nokey').innerHTML = 'Add a ' + (prov === 'openai' ? 'OpenAI' : 'Gemini') +
    ' API key from <b>Menu → Image AI keys</b> and this screen will render the photoreal ' +
    'version for you. Without one, download a PNG and paste the prompt in yourself.';
  el('promptbox').value = buildPrompt();
}

async function capture() {
  labelLayer.style.display = 'none';
  handleGroup.visible = false;
  renderer.render(scene, camera);
  shotClean = renderer.domElement.toDataURL('image/png');
  shotLabelled = placed.length ? await drawLabelledPNG(shotClean) : shotClean;
  labelLayer.style.display = '';
  handleGroup.visible = editing;
  el('dl').style.display = 'none';
  el('savegal').style.display = 'none';
  syncShotButtons();
  openModal('shotmodal');
}

document.querySelectorAll('[data-close]').forEach(b => b.onclick = closeModals);
document.querySelectorAll('[data-open]').forEach(b => b.onclick = () => {
  el('menu').classList.remove('open');
  if (b.dataset.open === 'shot') capture();
  else { openModal(b.dataset.open); if (b.dataset.open === 'galmodal') showGallery(); }
});
el('menubtn').onclick = e => { e.stopPropagation(); el('menu').classList.toggle('open'); };
addEventListener('click', e => { if (!el('menu').contains(e.target)) el('menu').classList.remove('open'); });
el('copyprompt').onclick = () => {
  const t = el('promptbox'); t.select(); document.execCommand('copy');
  el('copyprompt').textContent = 'COPIED'; setTimeout(() => el('copyprompt').textContent = 'COPY PROMPT', 1400);
};
el('shotmode').onchange = syncShotButtons;
el('provider').onchange = () => {
  el('oaimodel').style.display = el('provider').value === 'openai' ? '' : 'none';
  el('gemmodel').style.display = el('provider').value === 'openai' ? 'none' : '';
  syncShotButtons();
};
el('savekey').onclick = () => {
  const p = el('keyprov').value, v = el('keyinput').value.trim();
  if (v) { keySet(p, v); toast((p === 'openai' ? 'OpenAI' : 'Gemini') + ' key saved in this browser only'); closeModals(); syncShotButtons(); }
};
el('keyprov').onchange = () => { el('keyinput').value = keyGet(el('keyprov').value) || ''; };
el('renderbtn').onclick = renderWithAI;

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
el('edittog').onchange = e => { editing = e.target.checked; drawHandles();
  toast(editing ? 'Drag the white corner handles to move the property line' : 'Boundary locked'); };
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
flyTo(180, 34, .86);
el('loading').style.display = 'none';
// Handles for the console and for an agent driving the page headlessly.
window.PRS = { P: P, CTX: CTX, scene: scene, camera: camera, controls: controls,
  placed: placed, ring: ring, autoSite: autoSite, findBasin: findBasin, impound: impound,
  convergence: convergence, scoreLodge: scoreLodge, routeDrive: routeDrive,
  nearestRoadPoint: nearestRoadPoint, addElement: addElement, capture: capture,
  buildPrompt: buildPrompt, uvToWorld: uvToWorld, worldToUV: worldToUV,
  dims: { W: W, D: D, COLS: COLS, ROWS: ROWS } };
(function animate() {
  requestAnimationFrame(animate);
  controls.update();
  updateLabels(); updateScale();
  const agl = Math.round(camera.position.y - groundAt(camera.position.x, camera.position.z));
  el('hud').textContent = heading() + '  ·  ' + agl + ' ft AGL  ·  ' + placed.length + ' placed';
  renderer.render(scene, camera);
})();
