/* Marlowby Atlas — an experimental way to look at one month's box.
 *
 * Instead of a grid of product photos, the six Savannah makers are six
 * shopfronts on a block you can move through. The camera has three stops:
 * a plan view of the whole block, a three-quarter view of one shopfront, and
 * street level at dusk looking down the block at the skyline.
 *
 * Built on the same three.js r128 the rest of the site already loads. Nothing
 * is fetched from anywhere, and without WebGL the page falls back to the
 * written list that is already in the HTML.
 */
(function () {
  'use strict';

  var el = document.querySelector('[data-atlas]');
  if (!el) return;
  var canvas = el.querySelector('canvas');
  var reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  var ui = {
    label: el.querySelector('[data-atlas-label]'),
    title: el.querySelector('[data-atlas-title]'),
    sub: el.querySelector('[data-atlas-sub]'),
    tip: el.querySelector('[data-atlas-tip]'),
    tipLabel: el.querySelector('[data-tip-label]'),
    tipName: el.querySelector('[data-tip-name]'),
    tipState: el.querySelector('[data-tip-state]'),
    back: el.querySelector('[data-atlas-back]'),
    prev: el.querySelector('[data-atlas-prev]'),
    next: el.querySelector('[data-atlas-next]'),
    hint: el.querySelector('[data-atlas-hint]'),
    live: el.querySelector('[data-atlas-live]'),
  };

  function fail() { el.setAttribute('data-atlas-failed', ''); }
  if (typeof THREE === 'undefined') return fail();

  // ---- the block -----------------------------------------------------------
  // One entry per maker, in the order they stand along the street.
  var MAKERS = [
    { shop: 'Tybee Sugarworks',     item: 'Benne pralines',     trade: 'Confectioner',  wall: 0x8A5540, sign: 0xC9752F, floors: 2 },
    { shop: 'Broughton Candle Co.', item: 'Saltmarsh candle',   trade: 'Chandler',      wall: 0xB9A086, sign: 0x5A7A6B, floors: 3 },
    { shop: 'Ogeechee Pepper Co.',  item: 'Pepper sauce',       trade: 'Small kitchen', wall: 0x7E4A38, sign: 0xA33B28, floors: 2 },
    { shop: 'Red Mill Stoneground', item: 'Stone-ground grits', trade: 'Stone mill',    wall: 0xA38C6E, sign: 0x7A5B33, floors: 3 },
    { shop: 'Harbor Light Weavers', item: 'Sweetgrass coaster', trade: 'Basket weaver', wall: 0x8F6B4E, sign: 0x8C7A4A, floors: 2 },
    { shop: 'Drawn for Marlowby',   item: 'Walking map',        trade: 'Cartographer',  wall: 0xAF9B7C, sign: 0x3F6FD1, floors: 3 },
  ];

  var SPAN = 8.2;
  var BLOCK = SPAN * (MAKERS.length - 1);

  // ---- renderer ------------------------------------------------------------
  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
  } catch (e) { return fail(); }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;

  var scene = new THREE.Scene();
  scene.background = new THREE.Color(0x241A16);
  scene.fog = new THREE.Fog(0x6B4A48, 120, 420);
  var camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);

  function mat(hex, rough, metal) {
    return new THREE.MeshStandardMaterial({
      color: hex,
      roughness: rough === undefined ? 0.88 : rough,
      metalness: metal || 0,
    });
  }
  // A lit window is emissive, so it reads from every camera distance without
  // costing a light each.
  function lit(warm, strength) {
    return new THREE.MeshStandardMaterial({
      color: 0x140F0C, roughness: 0.2, metalness: 0.05,
      emissive: new THREE.Color(warm),
      emissiveIntensity: strength,
    });
  }

  var M = {
    road: mat(0x2A211D, 0.97),
    kerb: mat(0x3E322A, 0.92),
    walk: mat(0x55453A, 0.94),
    trim: mat(0x33241E, 0.72),
    leaf: mat(0x27311F, 0.97),
    trunk: mat(0x4A3B2E, 0.95),
    glass: lit(0xFFA848, 2.6),
    glassHi: lit(0xFFC97E, 3.4),
    far: mat(0x2A2130, 1.0),
  };

  function box(w, h, d, m, x, y, z, parent) {
    var o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    o.position.set(x, y, z);
    o.castShadow = true;
    o.receiveShadow = true;
    (parent || scene).add(o);
    return o;
  }

  // ---- ground and street ---------------------------------------------------
  var ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 260), M.road);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  box(BLOCK + 60, 0.28, 8.0, M.walk, 0, 0.14, -8.0);
  box(BLOCK + 60, 0.34, 0.55, M.kerb, 0, 0.17, -4.0);
  box(BLOCK + 60, 0.28, 7.0, M.walk, 0, 0.14, 8.5);
  box(BLOCK + 60, 0.34, 0.55, M.kerb, 0, 0.17, 5.0);

  // ---- shopfronts ----------------------------------------------------------
  var shops = [];
  var pickable = [];

  MAKERS.forEach(function (mk, i) {
    var g = new THREE.Group();
    var x = -BLOCK / 2 + i * SPAN;
    g.position.set(x, 0, -13.0);
    scene.add(g);

    var w = 7.0;
    var h = 5.6 + mk.floors * 2.3;
    var d = 6.0;

    var body = box(w, h, d, mat(mk.wall, 0.9), 0, h / 2, 0, g);

    // Ground floor: one wide warm window, which is what makes a street at dusk
    // feel occupied rather than modelled.
    box(w * 0.74, 2.9, 0.18, M.glass, 0, 2.05, d / 2 + 0.02, g);
    box(w * 0.78, 0.22, 0.34, M.trim, 0, 3.62, d / 2 + 0.06, g);   // transom
    box(w * 0.78, 0.22, 0.34, M.trim, 0, 0.52, d / 2 + 0.06, g);   // stall riser
    box(0.26, 3.3, 0.3, M.trim, -w * 0.39, 1.95, d / 2 + 0.06, g);
    box(0.26, 3.3, 0.3, M.trim, w * 0.39, 1.95, d / 2 + 0.06, g);

    // Upper floors: a row of smaller windows, some lit, some not.
    for (var f = 0; f < mk.floors; f++) {
      for (var c = 0; c < 3; c++) {
        var on = ((i * 7 + f * 3 + c) % 4) !== 0;
        box(1.15, 1.7, 0.16,
          on ? (c === 1 ? M.glassHi : M.glass) : mat(0x241B16, 0.4),
          (c - 1) * 2.1, 5.3 + f * 2.3, d / 2 + 0.02, g);
      }
    }

    // Awning over the shop window, in the maker's own colour. This is the one
    // place each shop is allowed to differ loudly.
    var awn = new THREE.Mesh(new THREE.BoxGeometry(w * 0.84, 0.16, 2.0), mat(mk.sign, 0.82));
    awn.position.set(0, 4.3, d / 2 + 1.0);
    awn.rotation.x = -0.20;
    awn.castShadow = true;
    g.add(awn);

    // Hanging sign board, lit from the shop window below.
    var sign = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 0.14), mat(mk.sign, 0.7));
    sign.position.set(w * 0.22, 5.5, d / 2 + 0.5);
    sign.castShadow = true;
    g.add(sign);
    box(0.08, 0.7, 0.08, M.trim, w * 0.22, 6.2, d / 2 + 0.5, g);

    // The pavement ring that lights up on hover, like a selection marker.
    var ring = new THREE.Mesh(
      new THREE.RingGeometry(1.5, 1.95, 44),
      new THREE.MeshBasicMaterial({
        color: 0xF7B731, transparent: true, opacity: 0, side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, 0.3, d / 2 + 2.6);
    g.add(ring);

    // One invisible slab per shop is what the cursor actually hits. Picking
    // against the real geometry would mean the awning and the sign behaved as
    // separate targets.
    var hit = new THREE.Mesh(
      new THREE.BoxGeometry(w + 1.0, h, d + 6.0),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hit.position.set(0, h / 2, 2.0);
    hit.userData.index = i;
    g.add(hit);
    pickable.push(hit);

    shops.push({ data: mk, group: g, x: x, height: h, ring: ring, awning: awn });
  });

  // ---- the square across the street ---------------------------------------
  // Savannah is laid out around its squares, so the block faces one.
  function oak(x, z, s) {
    var g = new THREE.Group();
    g.position.set(x, 0, z);
    box(0.7 * s, 4.2 * s, 0.7 * s, M.trunk, 0, 2.1 * s, 0, g);
    [[0, 5.6, 0, 3.3], [-1.5, 5.0, 0.9, 2.3], [1.7, 5.2, -0.7, 2.1], [0.5, 6.6, 1.2, 1.8]]
      .forEach(function (c) {
        var m = new THREE.Mesh(new THREE.SphereGeometry(c[3] * s, 14, 10), M.leaf);
        m.position.set(c[0] * s, c[1] * s, c[2] * s);
        m.castShadow = true;
        g.add(m);
      });
    scene.add(g);
  }
  oak(-BLOCK / 2 + 4, 15, 1.0);
  oak(-2, 18, 1.15);
  oak(BLOCK / 2 - 6, 15.5, 0.95);
  box(16, 0.4, 16, M.walk, 0, 0.2, 17, scene);

  // Street lamps, which also motivate the pools of light on the pavement.
  function lamp(x) {
    var g = new THREE.Group();
    g.position.set(x, 0, -5.2);
    box(0.22, 5.0, 0.22, M.trim, 0, 2.5, 0, g);
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 10), lit(0xFFC978, 5.0));
    head.position.y = 5.2;
    g.add(head);
    var p = new THREE.PointLight(0xFFB055, 2.6, 26, 2);
    p.position.set(0, 5.1, 0);
    g.add(p);
    scene.add(g);
  }
  for (var L = 0; L < 4; L++) lamp(-BLOCK / 2 + 5 + L * (BLOCK / 3.2));

  // ---- the dusk sky --------------------------------------------------------
  // A gradient painted on a canvas and wrapped on the inside of a big sphere.
  // A flat background colour cannot give the horizon its warmth, and the warm
  // horizon is the whole hour.
  (function sky() {
    var c = document.createElement('canvas');
    c.width = 4; c.height = 512;
    var g = c.getContext('2d').createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0.00, '#17132B');   // zenith, almost night
    g.addColorStop(0.28, '#2B2142');
    g.addColorStop(0.42, '#5E3B55');
    g.addColorStop(0.482, '#B4694A');
    g.addColorStop(0.500, '#E8A055');  // the horizon itself
    g.addColorStop(0.530, '#C4783F');
    g.addColorStop(0.640, '#5A3A2C');  // below the horizon, into haze
    g.addColorStop(1.00, '#2A1D18');
    var ctx = c.getContext('2d');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 512);
    var tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.LinearFilter;
    var dome = new THREE.Mesh(
      new THREE.SphereGeometry(300, 32, 20),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false })
    );
    scene.add(dome);
  })();

  // ---- the skyline behind the block ---------------------------------------
  // Flat, fogged and far away: it sets the hour without competing with the
  // shopfronts.
  (function skyline() {
    for (var i = 0; i < 90; i++) {
      var a = (-150 + i * 2.6) * Math.PI / 180;      // an arc, not a row
      var rad = 150 + (i % 5) * 16;
      var w = 7 + (i * 37 % 13);
      var h = 16 + (i * 53 % 54);
      var x = Math.sin(a) * rad;
      var z = -Math.cos(a) * rad;
      var b = box(w, h, 9, M.far, x, h / 2, z);
      b.castShadow = false;
      b.receiveShadow = false;
      b.rotation.y = -a;
      for (var k = 0; k < 3; k++) {
        if ((i + k) % 3) continue;
        var lw = box(1.2, 1.5, 0.3, lit(0xFFD6A0, 3.0),
          x, h * 0.4 + k * 5.0, z);
        lw.rotation.y = -a;
        lw.translateZ(5.0);
      }
    }
  })();

  // ---- dusk lighting -------------------------------------------------------
  scene.add(new THREE.HemisphereLight(0x5A4658, 0x1A1210, 0.34));
  var sun = new THREE.DirectionalLight(0xFF9A4E, 1.35);
  sun.position.set(-46, 26, 34);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -70; sun.shadow.camera.right = 70;
  sun.shadow.camera.top = 50; sun.shadow.camera.bottom = -30;
  sun.shadow.camera.far = 170;
  sun.shadow.bias = -0.0006;
  scene.add(sun);
  var bounce = new THREE.DirectionalLight(0x4E6B9E, 0.22);
  bounce.position.set(30, 14, -40);
  scene.add(bounce);

  // ---- camera stops --------------------------------------------------------
  // Each stop is a position and a look-at. Everything else is interpolation.
  function planStop() {
    return { pos: new THREE.Vector3(0, 48, 44), look: new THREE.Vector3(0, 3, -12), fov: 42 };
  }
  function zoneStop(i) {
    var s = shops[i];
    return {
      pos: new THREE.Vector3(s.x + 10.5, 12.5, 21.0),
      look: new THREE.Vector3(s.x, 5.4, -12),
      fov: 36,
    };
  }
  function streetStop() {
    return { pos: new THREE.Vector3(-BLOCK / 2 - 6, 2.5, 3.0), look: new THREE.Vector3(BLOCK / 2 - 4, 9.5, -20), fov: 58 };
  }

  var cur = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 42 };
  var target = planStop();
  cur.pos.copy(target.pos); cur.look.copy(target.look); cur.fov = target.fov;

  var mode = 'plan';
  var zone = 0;

  function copy(t) { target = t; }

  function setText(label, title, sub) {
    ui.label.textContent = label;
    ui.title.textContent = title;
    ui.sub.textContent = sub;
    el.setAttribute('data-mode', mode);
    if (ui.live) ui.live.textContent = title + '. ' + sub;
  }

  function showPlan() {
    mode = 'plan'; copy(planStop());
    setText('Box No. 01 · Savannah', 'Six makers, one block',
      'Hover a shopfront, or press a number. ' + String(MAKERS.length).padStart(2, '0') + ' stops.');
  }
  function showZone(i) {
    zone = (i + MAKERS.length) % MAKERS.length;
    mode = 'zone'; copy(zoneStop(zone));
    var m = MAKERS[zone];
    setText('Maker ' + String(zone + 1).padStart(2, '0') + ' / ' + String(MAKERS.length).padStart(2, '0'),
      m.shop, m.item + ' · ' + m.trade);
  }
  function showStreet() {
    mode = 'street'; copy(streetStop());
    setText('Dusk · Broughton Street', 'Where the box comes from',
      'Every maker on this block is paid up front.');
  }

  // ---- interaction ---------------------------------------------------------
  var ray = new THREE.Raycaster();
  var pointer = new THREE.Vector2();
  var hovered = -1;
  var hasPointer = false;

  function onMove(e) {
    var r = canvas.getBoundingClientRect();
    pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
    hasPointer = true;
    ui.tip.style.transform = 'translate(' + (e.clientX - r.left) + 'px,' + (e.clientY - r.top) + 'px)';
  }
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', function () { hasPointer = false; });

  canvas.addEventListener('click', function () {
    if (hovered >= 0) showZone(hovered);
    else if (mode === 'zone') showStreet();
  });

  ui.back.addEventListener('click', function () {
    if (mode === 'plan') return;
    showPlan();
  });
  ui.prev.addEventListener('click', function () { showZone(zone - 1); });
  ui.next.addEventListener('click', function () { showZone(zone + 1); });

  addEventListener('keydown', function (e) {
    if (e.key === 'Escape') return showPlan();
    if (e.key === 'ArrowRight') return showZone(zone + 1);
    if (e.key === 'ArrowLeft') return showZone(zone - 1);
    if (e.key === 's' || e.key === 'S') return showStreet();
    var n = parseInt(e.key, 10);
    if (n >= 1 && n <= MAKERS.length) showZone(n - 1);
  });

  // ---- loop ----------------------------------------------------------------
  function resize() {
    var w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(el);
  resize();

  var lookAt = new THREE.Vector3();
  var last = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;

    // Critically-damped-ish ease toward the stop. Framerate independent, so a
    // 120Hz display does not arrive twice as fast.
    var k = reduced ? 1 : 1 - Math.pow(0.0015, dt);
    cur.pos.lerp(target.pos, k);
    cur.look.lerp(target.look, k);
    cur.fov += (target.fov - cur.fov) * k;

    camera.position.copy(cur.pos);
    camera.fov = cur.fov;
    camera.updateProjectionMatrix();
    lookAt.copy(cur.look);
    camera.lookAt(lookAt);

    // Hover picking, only when the cursor is over the canvas.
    var hit = -1;
    if (hasPointer) {
      ray.setFromCamera(pointer, camera);
      var is = ray.intersectObjects(pickable, false);
      if (is.length) hit = is[0].object.userData.index;
    }
    if (hit !== hovered) {
      hovered = hit;
      canvas.style.cursor = hit >= 0 ? 'pointer' : '';
      if (hit >= 0) {
        var m = MAKERS[hit];
        ui.tipLabel.textContent = m.trade + ' · stop ' + String(hit + 1).padStart(2, '0');
        ui.tipName.textContent = m.shop;
        ui.tipState.textContent = m.item;
        ui.tip.hidden = false;
      } else {
        ui.tip.hidden = true;
      }
    }
    shops.forEach(function (s, i) {
      var want = i === hovered ? 0.85 : (mode === 'zone' && i === zone ? 0.4 : 0);
      s.ring.material.opacity += (want - s.ring.material.opacity) * Math.min(1, dt * 9);
      var lift = i === hovered ? 0.22 : 0;
      s.awning.position.y += ((4.3 + lift) - s.awning.position.y) * Math.min(1, dt * 9);
    });

    renderer.render(scene, camera);
  }

  showPlan();
  el.setAttribute('data-ready', '');
  requestAnimationFrame(frame);
})();
