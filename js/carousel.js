/* What's inside: the curved card belt.
 *
 * The server renders a plain <ul> of items, which is what you get with no
 * JavaScript and what screen readers read. This file upgrades that same list
 * in place into a carousel curved like the inside of a cylinder: cards near
 * the middle stand upright, cards towards the edges grow taller and lean, and
 * the whole belt drifts right to left for ever. It can be dragged, and it
 * coasts when let go.
 *
 * Nothing here is loaded from anywhere else: the geometry is arithmetic and
 * the pictures are our own renders (tools/render-items.py).
 */
(function () {
  'use strict';

  var reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Geometry, in design units against a 1440-wide stage. Scaling one number
  // (the unit) keeps every proportion identical at any width.
  var CARD_W = 170;      // width of an upright card in the middle
  var CARD_H = 280;      // height of an upright card in the middle
  var PITCH = 196;       // spacing between card centres before the push
  var HALF = 706;        // half the stage, used to normalise distance
  var WIDEN = 48;        // how much wider a card gets at the edge
  var TALLER = 92;       // how much taller an edge gets at the edge
  var PUSH = 0.083;      // outward shove, so edge cards keep their gap
  var DROOP = 12;        // how far the centre line sags towards the edges
  var RADIUS = 15;       // corner radius
  var SPEED = 50;        // units per second, right to left
  var DECAY = 0.95;      // momentum retained per second after a fling

  function roundedQuad(tl, tr, br, bl, r) {
    // A quad whose left and right edges differ in height, with rounded
    // corners. Each corner is a quadratic curve between two inset points.
    var pts = [tl, tr, br, bl];
    var d = '';
    for (var i = 0; i < 4; i++) {
      var prev = pts[(i + 3) % 4], cur = pts[i], next = pts[(i + 1) % 4];
      var inLen = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
      var outLen = Math.hypot(next[0] - cur[0], next[1] - cur[1]);
      var ri = Math.min(r, inLen / 2, outLen / 2);
      var a = [cur[0] + (prev[0] - cur[0]) / inLen * ri, cur[1] + (prev[1] - cur[1]) / inLen * ri];
      var b = [cur[0] + (next[0] - cur[0]) / outLen * ri, cur[1] + (next[1] - cur[1]) / outLen * ri];
      d += (i === 0 ? 'M' : 'L') + a[0].toFixed(2) + ' ' + a[1].toFixed(2) +
           'Q' + cur[0].toFixed(2) + ' ' + cur[1].toFixed(2) + ' ' + b[0].toFixed(2) + ' ' + b[1].toFixed(2);
    }
    return d + 'Z';
  }

  function build(list) {
    var originals = Array.prototype.slice.call(list.children);
    if (originals.length < 2) return;

    var stage = document.createElement('div');
    stage.className = 'bx-stage';
    var belt = document.createElement('div');
    belt.className = 'bx-belt';
    stage.appendChild(belt);
    list.parentNode.insertBefore(stage, list);
    list.classList.add('bx-grid--replaced');

    // Enough copies to cover the widest stage and still wrap without a gap.
    var cards = [];
    var copies = Math.max(2, Math.ceil(14 / originals.length));
    for (var c = 0; c < copies; c++) {
      for (var i = 0; i < originals.length; i++) {
        var node = originals[i].cloneNode(true);
        // The reveal animation may already have written inline styles on the
        // originals (opacity 0 until the row scrolls in). A clone inherits
        // those and would never appear, so start each card from nothing.
        node.removeAttribute('style');
        node.className = 'bx-card';
        node.setAttribute('aria-hidden', 'true');   // the original list stays the readable one
        belt.appendChild(node);
        cards.push(node);
      }
    }

    var count = cards.length;
    var offset = 0;            // belt position in design units
    var velocity = 0;          // units per second from a fling
    var dragging = false;
    var lastPointer = 0;
    var lastMoveTime = 0;
    var unit = 1;
    var stageW = 0;
    var bandH = 0;

    function measure() {
      stageW = stage.clientWidth;
      // Phones get a narrower design stage so the cards stay a usable size.
      var design = stageW < 820 ? 470 : 1440;
      unit = stageW / design;
      bandH = stage.clientHeight;
    }

    function layout() {
      var span = PITCH * count;
      var centre = stageW / 2;
      for (var i = 0; i < count; i++) {
        // Wrap each card into the window centred on the stage.
        var t = (i * PITCH + offset) % span;
        if (t < 0) t += span;
        t -= span / 2;

        // Shove outward so the gap survives the widening at the edges.
        var pushed = t * (1 + PUSH * Math.pow(t / HALF, 2));
        var x = centre + pushed * unit;

        var d = Math.min(1, Math.abs(pushed) / HALF);
        var w = (CARD_W + WIDEN * d * d) * unit;
        var left = x - w / 2, right = x + w / 2;

        var card = cards[i];
        if (right < -w || left > stageW + w) { card.style.visibility = 'hidden'; continue; }
        card.style.visibility = '';

        // Each vertical edge is sized by its own distance, which is what makes
        // the outer edge taller than the inner one and the card appear to lean.
        var ql = Math.min(1, Math.abs((left - centre) / unit) / HALF);
        var qr = Math.min(1, Math.abs((right - centre) / unit) / HALF);
        var hl = (CARD_H + TALLER * Math.pow(ql, 2.6)) * unit;
        var hr = (CARD_H + TALLER * Math.pow(qr, 2.6)) * unit;
        var cy = bandH / 2 + DROOP * d * d * unit;

        var boxW = w, boxH = Math.max(hl, hr);
        card.style.width = boxW + 'px';
        card.style.height = boxH + 'px';
        card.style.transform = 'translate3d(' + (left).toFixed(2) + 'px,' +
                               (cy - boxH / 2).toFixed(2) + 'px,0)';

        // Clip inside the card's own box, so the path is in local coordinates.
        var topL = boxH / 2 - hl / 2, topR = boxH / 2 - hr / 2;
        card.style.clipPath = 'path("' + roundedQuad(
          [0, topL], [boxW, topR], [boxW, topR + hr], [0, topL + hl], RADIUS * unit) + '")';
      }
    }

    // ---- drag, fling, drift ----
    function onDown(e) {
      dragging = true;
      velocity = 0;
      lastPointer = e.clientX;
      lastMoveTime = performance.now();
      stage.classList.add('is-grabbing');
      stage.setPointerCapture && stage.setPointerCapture(e.pointerId);
    }
    function onMove(e) {
      if (!dragging) return;
      var dx = e.clientX - lastPointer;
      lastPointer = e.clientX;
      var now = performance.now();
      var dt = Math.max(1, now - lastMoveTime) / 1000;
      lastMoveTime = now;
      offset += dx / unit;                  // follow the finger exactly
      velocity = (dx / unit) / dt;
      layout();
    }
    function onUp(e) {
      if (!dragging) return;
      dragging = false;
      stage.classList.remove('is-grabbing');
      stage.releasePointerCapture && e.pointerId != null &&
        stage.releasePointerCapture(e.pointerId);
    }
    stage.addEventListener('pointerdown', onDown);
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerup', onUp);
    stage.addEventListener('pointercancel', onUp);
    stage.addEventListener('dragstart', function (e) { e.preventDefault(); });

    var last = null;
    function frame(now) {
      if (last === null) last = now;
      var dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!dragging) {
        if (Math.abs(velocity) > 1) {
          offset += velocity * dt;
          velocity *= Math.pow(DECAY, dt);   // coast, then hand back to the drift
        } else {
          velocity = 0;
          offset -= SPEED * dt;
        }
        layout();
      }
      requestAnimationFrame(frame);
    }

    var ro = new ResizeObserver(function () { measure(); layout(); });
    ro.observe(stage);
    measure();
    layout();
    if (!reduced) requestAnimationFrame(frame);
  }

  function init() {
    var lists = document.querySelectorAll('[data-belt]');
    for (var i = 0; i < lists.length; i++) {
      try { build(lists[i]); } catch (err) { /* leave the plain list in place */ }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
