// Exploded 3D view of the Covatom Proton card on the build guide (/perangkat/proton/, /en/devices/proton/).
// Every part is drawn from simple shapes at its real size in millimetres, laid out as in the guide's
// enclosure section (card 56 × 88 × 10 mm, portrait, lanyard at the top). The slider and the two buttons
// move the parts apart along the card's depth; pointing at a part, or pressing its name in the list,
// shows what it is and what it does. Names and roles come from the page ([data-part] buttons), so the
// text is translated with the page and nothing here needs a language.
// Without WebGL or JavaScript the <img> inside .xview stays: a still of the exploded view, rendered from
// this file (open the page, set the slider to 1, screenshot .xview-stage, save as
// docs/perangkat/proton/exploded.webp).
import * as THREE from './vendor/three/three.module.min.js';
import { RoomEnvironment } from './vendor/three/RoomEnvironment.js';
import { RoundedBoxGeometry } from './vendor/three/RoundedBoxGeometry.js';
import { BRAND } from './brand.js';

const C = BRAND.colors, S = 0.045; // 1 mm in scene units
const W = 56, H = 88, T = 10, R = 6, WALL = 1.6, FLOOR = 1.4;
const mat = (color, o = {}) => new THREE.MeshPhysicalMaterial({
  color, roughness: o.rough ?? 0.5, metalness: o.metal ?? 0, clearcoat: o.coat ?? 0, transparent: !!o.opacity, opacity: o.opacity ?? 1,
});

function rr(w, h, r, x = 0, y = 0, hole = false) {
  const s = hole ? new THREE.Path() : new THREE.Shape(), a = w / 2 - r, b = h / 2 - r;
  s.moveTo(x - a, y - h / 2); s.lineTo(x + a, y - h / 2); s.absarc(x + a, y - b, r, -Math.PI / 2, 0);
  s.lineTo(x + w / 2, y + b); s.absarc(x + a, y + b, r, 0, Math.PI / 2);
  s.lineTo(x - a, y + h / 2); s.absarc(x - a, y + b, r, Math.PI / 2, Math.PI);
  s.lineTo(x - w / 2, y - b); s.absarc(x - a, y - b, r, Math.PI, Math.PI * 1.5);
  return s;
}
const circle = (x, y, r) => { const p = new THREE.Path(); p.absarc(x, y, r, 0, Math.PI * 2, true); return p; };
const extrude = (shape, depth) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 18 });
const box = (w, h, d, m, r = 0.4) => new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2)), m);
const cyl = (r, h, m, seg = 40) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m); o.rotation.x = Math.PI / 2; return o; };

// Positions in mm from the card's centre (x right, y up, z towards the front). The cavity starts 9 mm
// below the top edge, under the solid band that carries the lanyard slot.
const SLOT = { x: 0, y: 39.5, w: 16, h: 4 };
const CAV = { top: H / 2 - 9, bottom: -H / 2 + WALL };
const SOS = { x: 15.5, y: -29 }, LED = { x: 15.5, y: -6 };

// One half of the case: a floor with the openings, and walls around the cavity. The top band is solid.
function shell(front, color) {
  const g = new THREE.Group(), m = mat(color, { rough: 0.55, coat: 0.3 });
  const floor = rr(W, H, R); floor.holes.push(rr(SLOT.w, SLOT.h, 1.9, SLOT.x, SLOT.y, true));
  // the front half is turned over (rotation.y = PI below), so its openings are drawn mirrored
  if (front) floor.holes.push(circle(-SOS.x, SOS.y, 7.6), circle(-LED.x, LED.y, 1.6));
  const f = new THREE.Mesh(extrude(floor, FLOOR), m); g.add(f);
  const wall = rr(W, H, R), ch = CAV.top - CAV.bottom;
  wall.holes.push(rr(W - 2 * WALL, ch, R - WALL, 0, (CAV.top + CAV.bottom) / 2, true), rr(SLOT.w, SLOT.h, 1.9, SLOT.x, SLOT.y, true));
  const w = new THREE.Mesh(extrude(wall, T / 2 - FLOOR), m); w.position.z = FLOOR; g.add(w);
  if (front) {
    g.rotation.y = Math.PI; g.position.z = T / 2;
    // the SOS ring printed in Bond Blue around the key opening, and the name under the slot
    const ring = new THREE.Mesh(new THREE.RingGeometry(7.6, 9.2, 48), mat(C.leaf, { rough: 0.4 }));
    ring.position.set(-SOS.x, SOS.y, -0.02); ring.rotation.y = Math.PI; g.add(ring);
    const c = document.createElement('canvas'); c.width = 512; c.height = 96;
    const x = c.getContext('2d'); x.fillStyle = color === C.shell ? C.graphite : '#ffffff';
    x.font = '700 54px "Plus Jakarta Sans", system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(BRAND.devices.scard, 256, 50);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(34, 6.4), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
    label.position.set(0, 28, -0.02); label.rotation.y = Math.PI; g.add(label);
  } else g.position.z = -T / 2;
  return g;
}

function pcb(w, h, color) { return box(w, h, 1.2, mat(color, { rough: 0.6 }), 0.5); }
function can(w, h, d) { return box(w, h, d, mat(0xc9ced6, { metal: 1, rough: 0.35 }), 0.3); }

// Each part: where it sits assembled (mm) and how far it travels when the card comes apart (z, mm).
const PARTS = {
  back: { at: [0, 0, 0], out: -46, make: (f) => shell(false, f.body) },
  antenna: { at: [0, 30.5, -3.4], out: -30, make: () => { const g = new THREE.Group(); g.add(box(40, 8, 0.3, mat(0xc98a2e, { rough: 0.35, metal: 0.3 }), 0.1));
    const trace = box(34, 1.2, 0.35, mat(0xe8c27a, { metal: 0.8, rough: 0.3 }), 0.1); trace.position.y = 1.5; g.add(trace);
    const lead = cyl(0.5, 14, mat(0x222222)); lead.rotation.set(0, 0, 0); lead.position.set(14, -10, 0.6); g.add(lead); return g; } },
  battery: { at: [-7, -20, -0.5], out: -16, make: () => { const g = new THREE.Group(); g.add(box(30, 40, 6, mat(0xb8c2cf, { metal: 0.6, rough: 0.45 }), 1.2));
    const l = box(24, 30, 0.2, mat(0x1677ff, { rough: 0.6 }), 0.2); l.position.z = 3.05; g.add(l); return g; } },
  xiao: { at: [-14.1, 14, -1.6], out: 0, make: () => { const g = new THREE.Group(); g.add(pcb(21, 17.8, 0x1b2433));
    const c = can(11, 10, 1.6); c.position.set(1.5, 0, 1.3); g.add(c);
    const usb = box(7.4, 9, 3.2, mat(0xd7dbe0, { metal: 1, rough: 0.3 }), 1.2); usb.position.set(-9.6, 0, 1.9); g.add(usb); return g; } },
  usb: { at: [-26.5, 14, 0.3], out: 0, make: () => box(1.2, 10, 4.6, mat(0x10161f, { rough: 0.8 }), 0.5) },
  lora: { at: [9.5, 14, -1.6], out: 6, make: () => { const g = new THREE.Group(); g.add(pcb(21, 17.5, 0x0f3b2e));
    const c = can(13, 12, 1.8); c.position.set(-1.5, -1, 1.4); g.add(c);
    const ufl = cyl(1.1, 1.4, mat(0xd7dbe0, { metal: 1, rough: 0.3 })); ufl.position.set(7.5, 6, 1.3); g.add(ufl); return g; } },
  gnss: { at: [-14.1, 14, 3.2], out: 14, make: () => { const g = new THREE.Group(); g.add(pcb(18, 18, 0x1b2433));
    const patch = box(12, 12, 3, mat(0xd9c9a3, { rough: 0.7 }), 0.6); patch.position.z = 2; g.add(patch);
    g.traverse((m) => { if (m.isMesh) { m.material.transparent = true; m.material.opacity = 0.55; } }); return g; } },
  buzzer: { at: [15.5, -14, 0], out: 18, make: () => { const g = new THREE.Group(); g.add(cyl(4.5, 5.5, mat(0x161b22, { rough: 0.6 })));
    const h = cyl(1, 0.2, mat(0x000000)); h.position.z = 2.8; g.add(h); return g; } },
  led: { at: [LED.x, LED.y, 1.8], out: 22, make: () => { const g = new THREE.Group();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1.5, 20, 14), new THREE.MeshPhysicalMaterial({ color: 0x8fbaff, emissive: 0x1677ff, emissiveIntensity: 1.4, roughness: 0.2 }));
    dome.position.z = 1.5; g.add(dome); g.add(cyl(1.5, 3, new THREE.MeshPhysicalMaterial({ color: 0x8fbaff, emissive: 0x1677ff, emissiveIntensity: 1, roughness: 0.2 }))); return g; } },
  sos: { at: [SOS.x, SOS.y, 0.2], out: 26, make: () => { const g = new THREE.Group(); g.add(box(12, 12, 3.6, mat(0x20262e, { rough: 0.7 }), 0.4));
    const key = cyl(6.9, 4.2, mat(C.sos, { rough: 0.35, coat: 1 })); key.position.z = 3.6; g.add(key); return g; } },
  power: { at: [26, 20, 0], out: 10, make: () => { const g = new THREE.Group(); g.add(box(4, 8.6, 3.6, mat(0x3a4250, { metal: 0.7, rough: 0.4 }), 0.3));
    const k = box(1.8, 2, 1.6, mat(0x10161f), 0.3); k.position.x = 2.4; g.add(k); return g; } },
  front: { at: [0, 0, 0], out: 46, make: (f) => shell(true, f.body) },
  lanyard: { at: [0, 41.5, 0], out: 0, lift: 10, make: () => { const t = new THREE.Mesh(new THREE.TorusGeometry(5.2, 0.7, 14, 40), mat(0xc9ced6, { metal: 1, rough: 0.3 })); t.rotation.y = Math.PI / 2; return t; } },
};

const root = document.querySelector('.xview');
if (root) {
  try { start(); } catch (e) { console.error(e); /* no WebGL: the still image stays */ }
}

function start() {
  const stage = root.querySelector('.xview-stage'), slider = root.querySelector('input[type=range]');
  const info = root.querySelector('.xview-info'), buttons = [].slice.call(root.querySelectorAll('[data-part]'));
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.25;
  const scene = new THREE.Scene(), pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const key = new THREE.DirectionalLight(0xffffff, 1.1); key.position.set(3, 5, 6); scene.add(key);
  const rim = new THREE.DirectionalLight(0xd6e6ff, 1.0); rim.position.set(-5, 2, -4); scene.add(rim);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xc9d2e3, 0.9));
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  const pivot = new THREE.Group(); pivot.scale.setScalar(S); scene.add(pivot);
  const finish = { body: C.shell };
  const groups = {};
  let t = Number(slider.value), target = t, rotY = -0.95, rotX = 0.32, drag = null, picked = null, hover = null, dirty = true;

  function build() {
    Object.values(groups).forEach((g) => pivot.remove(g));
    Object.entries(PARTS).forEach(([id, p]) => {
      const g = new THREE.Group(); g.add(p.make(finish)); g.userData.id = id; groups[id] = g; pivot.add(g);
      g.traverse((m) => { if (m.isMesh) m.userData.id = id; });
    });
    place(); dirty = true;
  }
  function place() {
    Object.entries(PARTS).forEach(([id, p]) => {
      const g = groups[id]; g.position.set(p.at[0], p.at[1] + (p.lift || 0) * t, p.at[2] + p.out * t);
    });
  }
  function light(id) {
    Object.entries(groups).forEach(([gid, g]) => g.traverse((m) => {
      if (!m.isMesh || !m.material.emissive) return;
      const u = m.userData, on = gid === id;
      if (u.e0 === undefined) { u.e0 = m.material.emissive.getHex(); u.i0 = m.material.emissiveIntensity; }
      m.material.emissive.setHex(on ? 0x1677ff : u.e0); m.material.emissiveIntensity = on ? 0.35 : u.i0;
    }));
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.part === id)));
    const b = buttons.find((x) => x.dataset.part === id);
    info.innerHTML = b ? `<b>${b.dataset.name}</b><span>${b.dataset.role}</span>` : info.dataset.hint;
    dirty = true;
  }

  build(); info.dataset.hint = info.innerHTML;
  const canvas = renderer.domElement; canvas.setAttribute('aria-hidden', 'true'); stage.appendChild(canvas);
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function pick(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(pivot.children, true).find((h) => h.object.userData.id);
    return hit ? hit.object.userData.id : null;
  }
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: 0 }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.moved += Math.abs(dx) + Math.abs(dy);
      rotY += dx * 0.01; rotX = Math.max(-1.2, Math.min(1.2, rotX + dy * 0.006)); drag.x = e.clientX; drag.y = e.clientY; dirty = true; return;
    }
    const id = pick(e); if (id !== hover) { hover = id; light(id || picked); }
  });
  canvas.addEventListener('pointerup', (e) => { if (drag && drag.moved < 6) { picked = pick(e); light(picked); } drag = null; });
  canvas.addEventListener('pointerleave', () => { hover = null; light(picked); });
  buttons.forEach((b) => b.addEventListener('click', () => { picked = b.dataset.part; light(picked); }));
  slider.addEventListener('input', () => { target = t = Number(slider.value); place(); dirty = true; });
  root.querySelectorAll('[data-explode]').forEach((b) => b.addEventListener('click', () => { target = Number(b.dataset.explode); }));
  root.querySelectorAll('[data-finish-pick]').forEach((b) => b.addEventListener('click', () => {
    finish.body = b.dataset.finishPick === 'arang' ? C.graphite : C.shell; build(); light(picked);
    root.querySelectorAll('[data-finish-pick]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }));
  addEventListener('resize', () => { dirty = true; });
  if (document.fonts) document.fonts.load('700 54px "Plus Jakarta Sans"').then(() => { build(); light(picked); });

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  (function frame() {
    if (Math.abs(target - t) > 0.002) {
      t = reduced.matches ? target : t + (target - t) * 0.12; slider.value = t; place(); dirty = true;
    }
    if (dirty) {
      const r = stage.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
      if (r.width) {
        renderer.setPixelRatio(dpr); renderer.setSize(r.width, r.height, false);
        camera.aspect = r.width / r.height;
        const dist = 10 / Math.min(1, camera.aspect * 1.1);
        camera.position.set(0, 0.6, dist); camera.lookAt(0, 0, 0); camera.updateProjectionMatrix();
        pivot.rotation.set(rotX, rotY, 0);
        renderer.render(scene, camera);
        root.classList.add('live'); dirty = false;
      }
    }
    requestAnimationFrame(frame);
  })();
  window.covatomProton = { set: (v) => { target = t = v; slider.value = v; place(); dirty = true; } };
}
