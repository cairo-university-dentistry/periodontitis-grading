import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// ---------- data ----------
const GRADES = {
  A: { color: '#30AD76', pillText: '#fff', title: 'Slow progression',
       ratio: '8% / 40 = 0.2  (< 0.25)', five: 'None', plaque: 'Heavy biofilm, low destruction',
       smoke: 'Non-smoker', hb: 'Normal, no diabetes' },
  B: { color: '#EDB830', pillText: '#303059', title: 'Moderate progression',
       ratio: '24% / 40 = 0.6  (0.25 – 1.0)', five: '< 2 mm', plaque: 'Damage matches the plaque',
       smoke: '< 10 cigarettes / day', hb: '< 7.0% (with diabetes)' },
  C: { color: '#DA384B', pillText: '#fff', title: 'Rapid progression',
       ratio: '48% / 40 = 1.2  (> 1.0)', five: '≥ 2 mm', plaque: 'Destruction exceeds the plaque',
       smoke: '≥ 10 cigarettes / day', hb: '≥ 7.0% (with diabetes)' },
};
const ORDER = ['A', 'B', 'C'];
const CX = { A: -1.75, B: 0, C: 1.75 };          // the three blocks along the maquette (model units)
const LIFT = 0.5;                                  // the maquette is raised so its middle sits near y = 0
const TOOTH_Y = 0.15 + LIFT;                       // middle of a cut tooth block
const PART = [['Enamel', 'Enamel'], ['Dentin', 'Dentin'], ['Pulp', 'Pulp'], ['Cementum', 'Cementum'],
  ['PDL', 'Periodontal ligament (PDL)'], ['Bone', 'Alveolar bone'], ['Gingiva', 'Gingiva'], ['Calculus', 'Calculus'],
  ['T 8%', 'Bone loss 8%'], ['T 24%', 'Bone loss 24%'], ['T 48%', 'Bone loss 48%'], ['T Normal', 'Normal bone level'],
  ['Cylinder', 'Normal bone level (2 mm below CEJ)'], ['Cig', 'Smoking'], ['Drop', 'HbA1c (diabetes)']];

// ---------- renderer ----------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.setClearColor(0x000000, 0);   // the page's soft gradient shows through
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
scene.add(new THREE.HemisphereLight('#fff8ee', '#e3cfb6', 1.35));
const sun = new THREE.DirectionalLight('#fff1de', 2.2); sun.position.set(-4, 7, 8); scene.add(sun);
const fill = new THREE.DirectionalLight('#f3f0ff', 0.6); fill.position.set(6, 1, 5); scene.add(fill);
const rim = new THREE.DirectionalLight('#ffe6d9', 1.0); rim.position.set(0, 4, -8); scene.add(rim);
const controls = new OrbitControls(camera, canvas);
controls.enablePan = false; controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.minPolarAngle = 0.55; controls.maxPolarAngle = 1.75;

// ---------- the maquette ----------
const pickables = [];
const halos = {};          // g -> glow over the crown
let maquette = null;
const shadowTex = (() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const cx = cv.getContext('2d');
  const gr = cx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(90,60,40,0.42)'); gr.addColorStop(0.6, 'rgba(90,60,40,0.14)'); gr.addColorStop(1, 'rgba(90,60,40,0)');
  cx.fillStyle = gr; cx.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(cv);
})();
const shadow = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 4.2), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
shadow.rotation.x = -Math.PI / 2; shadow.position.set(0, -2.95 + LIFT - 0.01, 0); scene.add(shadow);

// The model file is glTF JSON with its buffer inside as base64. We decode it ourselves and hand the loader a GLB in memory,
// and Draco runs on its plain-JS decoder: no data: URL fetch and no WebAssembly, so it also works inside strict page sandboxes.
const draco = new DRACOLoader().setDecoderPath('libs/draco/').setDecoderConfig({ type: 'js' });
const loader = new GLTFLoader().setDRACOLoader(draco);
function toGLB(js) {
  const uri = js.buffers[0].uri, s = atob(uri.slice(uri.indexOf(',') + 1));
  const bin = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) bin[i] = s.charCodeAt(i);
  delete js.buffers[0].uri;
  let jb = new TextEncoder().encode(JSON.stringify(js)); const jpad = (4 - jb.length % 4) % 4, bpad = (4 - bin.length % 4) % 4;
  const jl = jb.length + jpad, bl = bin.length + bpad, total = 12 + 8 + jl + 8 + bl;
  const out = new Uint8Array(total), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jl, true); dv.setUint32(16, 0x4E4F534A, true); out.set(jb, 20); out.fill(0x20, 20 + jb.length, 20 + jl);
  const o = 20 + jl; dv.setUint32(o, bl, true); dv.setUint32(o + 4, 0x004E4942, true); out.set(bin, o + 8);
  return out.buffer;
}
const loadFail = e => { console.error(e); document.getElementById('loading').textContent = 'Could not load the 3D model. ' + (e && e.message ? e.message : ''); };
fetch('models/maquette.gltf.json').then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
  .then(js => loader.parse(toGLB(js), '', onModel, loadFail)).catch(loadFail);
function onModel(gltf) {
  maquette = gltf.scene; maquette.position.y = LIFT; scene.add(maquette);
  maquette.updateMatrixWorld(true);
  const crowns = { A: [], B: [], C: [] };
  maquette.traverse(o => {
    if (!o.isMesh) return;
    o.userData.part = partName(o.name); pickables.push(o);
    if (o.name.startsWith('Enamel')) {
      const c = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      const g = gradeAt(c.x); if (g) crowns[g].push(c);
    }
  });
  for (const g of ORDER) {
    const c = crowns[g][0] || new THREE.Vector3(CX[g], 1.4 + LIFT, 0.4);
    const halo = new THREE.Mesh(new THREE.SphereGeometry(0.34, 24, 16),
      new THREE.MeshBasicMaterial({ color: GRADES[g].color, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.position.copy(c); scene.add(halo); halos[g] = halo;
  }
  const l = document.getElementById('loading'); if (l) l.remove();
}function partName(n) { for (const [k, v] of PART) if (n.startsWith(k)) return v; return ''; }
function gradeAt(x) { for (const g of ORDER) if (Math.abs(x - CX[g]) < 0.85) return g; return null; }

// ---------- camera moves ----------
const HOME = { pos: new THREE.Vector3(), look: new THREE.Vector3(0, 0.05, 0) };
let anim = null, zoomed = null;
const look = new THREE.Vector3().copy(HOME.look);
function isMobile() { return window.innerWidth <= 800; }
function homePose() {
  // fit the maquette (about 6.6 wide, 7.2 tall with room for the title) in the view
  const vh = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const d = Math.max((isMobile() ? 7.6 : 6.8) / (2 * vh * camera.aspect), (8.0 + 6 * Math.max(0, 1.45 - camera.aspect)) / (2 * vh));
  HOME.look.set(0, isMobile() ? -0.7 : 0.1, 0);
  HOME.pos.set(-d * 0.18, HOME.look.y + d * 0.2, d);
}
function zoomPose(g) {
  const x = CX[g], m = isMobile();
  const vh = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const dist = m ? Math.max(2.9 / vh, 2.1 / (vh * camera.aspect)) : Math.max(5.4, 2.0 / vh);
  const lookAt = m ? new THREE.Vector3(x, TOOTH_Y - 0.5 * dist * vh, 0.3)
                   : new THREE.Vector3(x + 0.42 * dist * vh * camera.aspect, TOOTH_Y, 0.3);
  const pos = new THREE.Vector3(lookAt.x - 0.8, lookAt.y + 0.7, 0.3 + dist);
  return { pos, look: lookAt };
}
function moveTo(pose, dur, done) {
  controls.enabled = false;
  anim = { from: camera.position.clone(), fromLook: look.clone(), to: pose.pos, toLook: pose.look, t0: performance.now(), dur, done };
}
function settle(minK, maxK, azi) {
  const d = camera.position.distanceTo(look);
  controls.target.copy(look); controls.minDistance = d * minK; controls.maxDistance = d * maxK;
  controls.minAzimuthAngle = -Infinity; controls.maxAzimuthAngle = Infinity; controls.update();
  if (azi) { const a = controls.getAzimuthalAngle(); controls.minAzimuthAngle = a - azi; controls.maxAzimuthAngle = a + azi; }
  controls.enabled = true; controls.update();
}
const ease = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;

// ---------- UI ----------
const panel = document.getElementById('panel'), video = document.getElementById('pVideo');
function openGrade(g) {
  if (zoomed === g) return;
  const G = GRADES[g];
  zoomed = g; document.body.classList.add('zoomed'); panel.setAttribute('aria-hidden', 'false');
  const pill = document.getElementById('pPill'); pill.textContent = 'GRADE ' + g; pill.style.background = G.color; pill.style.color = G.pillText;
  document.getElementById('pTitle').textContent = G.title;
  for (const [id, k] of [['fRatio', 'ratio'], ['f5', 'five'], ['fPlaque', 'plaque'], ['fSmoke', 'smoke'], ['fHb', 'hb']]) document.getElementById(id).textContent = G[k];
  video.src = `videos/grade${g}.mp4`; video.poster = `videos/grade${g}.jpg`; video.load();
  moveTo(zoomPose(g), 1400, () => { settle(0.55, 1.4, 1.0); video.play().catch(() => {}); });
}
function closeGrade() {
  if (!zoomed) return;
  zoomed = null; video.pause();
  document.body.classList.remove('zoomed'); panel.setAttribute('aria-hidden', 'true');
  homePose(); moveTo(HOME, 1300, () => settle(0.6, 1.5, 0));
}
document.getElementById('back').addEventListener('click', closeGrade);
document.querySelectorAll('.tag').forEach(b => b.addEventListener('click', () => openGrade(b.dataset.g)));
window.addEventListener('keydown', e => { if (e.key === 'Escape') closeGrade(); });

// ---------- picking ----------
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
const tip = document.getElementById('tip');
function pick(ev) {
  const r = canvas.getBoundingClientRect();
  mouse.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const hit = ray.intersectObjects(pickables, false)[0];
  return hit ? { o: hit.object, g: gradeAt(hit.point.x) } : null;
}
let downAt = null;
canvas.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', e => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return;
  const h = pick(e); if (h && h.g && !zoomed) openGrade(h.g);
});
canvas.addEventListener('pointermove', e => {
  if (anim) { tip.style.opacity = 0; return; }
  const h = pick(e); let txt = '';
  if (h && !zoomed && h.g) txt = `Patient ${h.g} · tap to zoom`;
  else if (h && zoomed && h.g === zoomed && h.o.userData.part) txt = h.o.userData.part;
  canvas.style.cursor = h && h.g && !zoomed ? 'pointer' : 'grab';
  tip.textContent = txt; tip.style.opacity = txt ? 1 : 0; tip.style.left = e.clientX + 'px'; tip.style.top = e.clientY + 'px';
});

// ---------- patient cards follow their teeth ----------
const cards = {}; document.querySelectorAll('.tag').forEach(b => cards[b.dataset.g] = b);
const cardV = new THREE.Vector3();
function placeCards() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  for (const g of ORDER) {
    cardV.set(CX[g], -2.95 + LIFT - 0.12, 1.3).project(camera);
    cards[g].style.left = ((cardV.x * 0.5 + 0.5) * w) + 'px'; cards[g].style.top = ((-cardV.y * 0.5 + 0.5) * h) + 'px';
  }
}

// ---------- loop ----------
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  if (!zoomed && !anim) { homePose(); camera.position.copy(HOME.pos); look.copy(HOME.look); camera.lookAt(look); settle(0.6, 1.5, 0); }
}
window.addEventListener('resize', resize); resize();

const clock = new THREE.Clock();
function frame(now) {
  const t = clock.getElapsedTime();
  if (anim) {
    const k = Math.min(1, (now - anim.t0) / anim.dur), e = ease(k);
    camera.position.lerpVectors(anim.from, anim.to, e); look.lerpVectors(anim.fromLook, anim.toLook, e);
    camera.lookAt(look);
    if (k >= 1) { const d = anim.done; anim = null; d && d(); }
  } else if (controls.enabled) { controls.update(); look.copy(controls.target); }
  for (const g of ORDER) {
    const h = halos[g]; if (!h) continue;
    h.userData.k = THREE.MathUtils.lerp(h.userData.k ?? 1, zoomed ? 0 : 1, 0.08);
    h.material.opacity = (0.22 + 0.14 * Math.sin(t * 3 + ORDER.indexOf(g))) * h.userData.k;
    h.scale.setScalar(1 + 0.06 * Math.sin(t * 3 + ORDER.indexOf(g)));
    h.visible = h.userData.k > 0.02;
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
