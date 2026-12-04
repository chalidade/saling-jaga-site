// Exploded 3D view of the Covatom Ion tag and the Orbit band on their build guide (/perangkat/ion/,
// /en/devices/ion/). Same electronics in both: a round PCB (Ø30 mm) with an nRF52810, its crystal and PCB antenna, button, LED and
// optional buzzer on the front and a CR2032 holder on the back. The tag is a 36 × 46 × 10.5 mm pebble with a
// lanyard slot; the band is a Ø40 mm capsule that pops into a TPU sleeve on a 20 mm silicone strap. Sizes in mm
// match the OpenSCAD source in docs/perangkat/ion/. Names and roles come from the page ([data-part] buttons),
// as in proton.js, so nothing here needs a language. A part button with data-only="tag" or "band" shows only
// for that variant.
// Without WebGL or JavaScript the <img> inside .xview stays (docs/perangkat/ion/exploded.webp, the tag at
// slider 1: open the page, set the slider to 1, screenshot .xview-stage).
import * as THREE from './vendor/three/three.module.min.js';
import { RoomEnvironment } from './vendor/three/RoomEnvironment.js';
import { RoundedBoxGeometry } from './vendor/three/RoundedBoxGeometry.js';
import { BRAND } from './brand.js';

const C = BRAND.colors, S = 0.075; // 1 mm in scene units
const T = 10.5, WALL = 1.6, FLOOR = 1.4, CAV_R = 16.2, PCB_Y = -4;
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
function disc(x, y, r, hole = false) { const p = hole ? new THREE.Path() : new THREE.Shape(); p.absarc(x, y, r, 0, Math.PI * 2, hole); return p; }
const extrude = (shape, depth) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 40 });
const box = (w, h, d, m, r = 0.4) => new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2)), m);
const cyl = (r, h, m, seg = 48) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m); o.rotation.x = Math.PI / 2; return o; };

// The outline of each body, centred on the PCB for the band and with the lanyard tab on top for the tag.
const OUTLINE = {
  tag: (hole) => rr(36, 46, 15, 0, 0, hole),
  band: (hole) => disc(0, PCB_Y, 20, hole),
};
const SLOT = { y: 16.5, w: 12, h: 4 };

// One half of the body: a floor with the openings, and a wall around the round cavity.
function shell(variant, front, color) {
  const g = new THREE.Group(), m = mat(color, { rough: 0.55, coat: 0.3 });
  const floor = OUTLINE[variant](false);
  if (variant === 'tag') floor.holes.push(rr(SLOT.w, SLOT.h, 1.9, 0, SLOT.y, true));
  if (front) floor.holes.push(disc(0, PCB_Y, 3.6, true), disc(0, PCB_Y + 9, 0.9, true));
  g.add(new THREE.Mesh(extrude(floor, FLOOR), m));
  const wall = OUTLINE[variant](false);
  wall.holes.push(disc(0, PCB_Y, CAV_R, true));
  if (variant === 'tag') wall.holes.push(rr(SLOT.w, SLOT.h, 1.9, 0, SLOT.y, true));
  const w = new THREE.Mesh(extrude(wall, T / 2 - FLOOR), m); w.position.z = FLOOR; g.add(w);
  if (front) {
    g.rotation.y = Math.PI; g.position.z = T / 2;
    // a thin red ring around the key: the only red on the body
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.6, 4.6, 48), mat(C.sos, { rough: 0.4 }));
    ring.position.set(0, PCB_Y, -0.02); ring.rotation.y = Math.PI; g.add(ring);
    const c = document.createElement('canvas'); c.width = 512; c.height = 96;
    const x = c.getContext('2d'); x.fillStyle = color === C.shell ? C.graphite : '#ffffff';
    x.font = '700 54px "Plus Jakarta Sans", system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(variant === 'tag' ? BRAND.devices.stag : BRAND.devices.sband, 256, 50);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(22, 4.1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
    label.position.set(0, PCB_Y - 10.5, -0.02); label.rotation.y = Math.PI; g.add(label);
  } else g.position.z = -T / 2;
  return g;
}

// The band: a TPU sleeve the capsule pops into, and the two halves of a 20 mm strap.
function band() {
  const g = new THREE.Group(), m = mat(C.band, { rough: 0.85 });
  const sleeve = disc(0, PCB_Y, 22.8); sleeve.holes.push(disc(0, PCB_Y, 20.2, true));
  const s = new THREE.Mesh(extrude(sleeve, 9), m); s.position.z = -4.5; g.add(s);
  const lip = disc(0, PCB_Y, 22.8); lip.holes.push(disc(0, PCB_Y, 15, true));
  const l = new THREE.Mesh(extrude(lip, 1.2), m); l.position.z = -5.7; g.add(l);
  [1, -1].forEach((d) => {
    const strap = box(20, 56, 2.6, m, 1.2); strap.position.set(0, PCB_Y + d * 48, -4); g.add(strap);
    if (d < 0) for (let i = 0; i < 5; i++) { const h = cyl(1.1, 2.8, mat(0x0b1220)); h.position.set(0, PCB_Y - 38 - i * 7, -4); g.add(h); }
  });
  const buckle = box(24, 6, 3.2, mat(0xc9ced6, { metal: 1, rough: 0.3 }), 1); buckle.position.set(0, PCB_Y + 76, -4); g.add(buckle);
  return g;
}

// Each part: where it sits assembled (mm), how far it travels when the body comes apart (z, mm), and
// for which variant it is drawn (both when "only" is missing).
const PARTS = {
  band: { only: 'band', at: [0, 0, 0], out: -34, make: () => band() },
  back: { at: [0, 0, 0], out: -26, make: (f) => shell(f.variant, false, f.body) },
  battery: { at: [0, PCB_Y, -2.1], out: -17, make: () => { const g = new THREE.Group(); g.add(cyl(10, 3.2, mat(0xc4cbd4, { metal: 0.9, rough: 0.3 })));
    const t = new THREE.Mesh(new THREE.RingGeometry(6, 6.6, 40), mat(0x8a94a3, { metal: 0.6 })); t.position.z = -1.62; t.rotation.y = Math.PI; g.add(t); return g; } },
  holder: { at: [0, PCB_Y, -1.9], out: -9, make: () => { const g = new THREE.Group(), m = mat(0x1a1f27, { rough: 0.7 });
    const ring = disc(0, 0, 11); ring.holes.push(disc(0, 0, 10.2, true)); const r = new THREE.Mesh(extrude(ring, 3.6), m); r.position.z = -1.8; g.add(r);
    const clip = box(8, 18, 0.4, mat(0xd7dbe0, { metal: 1, rough: 0.3 }), 0.1); clip.position.set(0, 2, -1.9); g.add(clip); return g; } },
  pcb: { at: [0, PCB_Y, 0.6], out: 0, make: () => { const g = new THREE.Group(); g.add(new THREE.Mesh(extrude(disc(0, 0, 15), 1), mat(0x1b2433, { rough: 0.6 })));
    g.children[0].position.z = -0.5; return g; } },
  // the nRF52810 (QFN32, 5 × 5 mm), its 32 MHz crystal, and the antenna as a copper trace at the top edge
  module: { at: [0, PCB_Y, 1.1], out: 6, make: () => { const g = new THREE.Group();
    const chip = box(5, 5, 0.9, mat(0x161b22, { rough: 0.5 }), 0.1); chip.position.set(-6, 1, 0.45); g.add(chip);
    const xt = box(2, 1.6, 0.6, mat(0xc9ced6, { metal: 1, rough: 0.35 }), 0.1); xt.position.set(-6, -3.5, 0.3); g.add(xt);
    const ant = new THREE.Mesh(new THREE.RingGeometry(13, 14, 40, 1, Math.PI * 0.3, Math.PI * 0.4), mat(0xe8c27a, { metal: 0.8, rough: 0.3 }));
    ant.position.z = 0.02; g.add(ant); return g; } },
  button: { at: [0, PCB_Y, 1.9], out: 11, make: () => { const g = new THREE.Group(); g.add(box(6, 6, 1.6, mat(0x20262e, { rough: 0.7 }), 0.3));
    const k = cyl(1.75, 1, mat(0x0b0f14)); k.position.z = 1.2; g.add(k); return g; } },
  led: { at: [0, PCB_Y + 9, 1.4], out: 14, make: () => { const m = new THREE.MeshPhysicalMaterial({ color: 0x8fbaff, emissive: 0x1677ff, emissiveIntensity: 1.2, roughness: 0.2 });
    return box(1.6, 0.8, 0.6, m, 0.15); } },
  buzzer: { at: [8, PCB_Y - 4, 2.4], out: 9, make: () => { const g = new THREE.Group(); g.add(box(8.5, 8.5, 3, mat(0x161b22, { rough: 0.6 }), 0.4));
    const h = cyl(0.9, 0.2, mat(0x000000)); h.position.z = 1.55; g.add(h);
    g.traverse((m) => { if (m.isMesh) { m.material.transparent = true; m.material.opacity = 0.55; } }); return g; } },
  key: { at: [0, PCB_Y, 4.9], out: 22, make: () => { const g = new THREE.Group(); const k = cyl(3.3, 2.4, mat(C.sos, { rough: 0.35, coat: 1 })); g.add(k);
    const stem = cyl(1.4, 1.6, mat(C.sos, { rough: 0.5 })); stem.position.z = -1.9; g.add(stem); return g; } },
  front: { at: [0, 0, 0], out: 30, make: (f) => shell(f.variant, true, f.body) },
  loop: { only: 'tag', at: [0, 18.5, 0], out: 0, lift: 8, make: () => { const t = new THREE.Mesh(new THREE.TorusGeometry(5, 0.8, 14, 40), mat(0xc9ced6, { metal: 1, rough: 0.3 })); t.rotation.y = Math.PI / 2; return t; } },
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
  const finish = { body: C.shell, variant: 'tag' };
  const groups = {};
  let t = Number(slider.value), target = t, rotY = -0.95, rotX = 0.32, drag = null, picked = null, hover = null, dirty = true;

  function build() {
    Object.values(groups).forEach((g) => pivot.remove(g));
    Object.keys(groups).forEach((k) => delete groups[k]);
    Object.entries(PARTS).forEach(([id, p]) => {
      if (p.only && p.only !== finish.variant) return;
      const g = new THREE.Group(); g.add(p.make(finish)); g.userData.id = id; groups[id] = g; pivot.add(g);
      g.traverse((m) => { if (m.isMesh) m.userData.id = id; });
    });
    buttons.forEach((b) => { b.parentElement.hidden = !!b.dataset.only && b.dataset.only !== finish.variant; });
    place(); dirty = true;
  }
  function place() {
    Object.entries(groups).forEach(([id, g]) => {
      const p = PARTS[id]; g.position.set(p.at[0], p.at[1] + (p.lift || 0) * t, p.at[2] + p.out * t);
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
  root.querySelectorAll('[data-variant-pick]').forEach((b) => b.addEventListener('click', () => {
    finish.variant = b.dataset.variantPick; if (picked && !groups[picked]) picked = null;
    build(); if (picked && !groups[picked]) picked = null; light(picked);
    root.querySelectorAll('[data-variant-pick]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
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
        const dist = (finish.variant === 'band' ? 16 : 11) / Math.min(1, camera.aspect * 1.1);
        camera.position.set(0, 0.6, dist); camera.lookAt(0, 0, 0); camera.updateProjectionMatrix();
        pivot.rotation.set(rotX, rotY, 0);
        renderer.render(scene, camera);
        root.classList.add('live'); dirty = false;
      }
    }
    requestAnimationFrame(frame);
  })();
  window.covatomIon = { set: (v) => { target = t = v; slider.value = v; place(); dirty = true; } };
}
