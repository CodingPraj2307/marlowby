/* Normalises the item renders so the six cards look like one set.
 *
 * Blender frames each object on its own terms, so straight out of the renderer
 * the sauce bottle filled 64% of the frame height while the candle filled 38%,
 * and the wide items ran off the edge. Scaling by the whole image does not fix
 * it either, because each object's soft shadow inflates its bounding box by a
 * different amount.
 *
 * So: find the bounding box of the object itself (ignoring the faint shadow),
 * scale every object to the same share of the card, and stand them all on one
 * baseline, the way a shelf of products reads.
 *
 * Run (sharp is not a project dependency; it is only needed here):
 *     npm install --no-save sharp
 *     node tools/frame-items.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SRC = process.argv[2] || '/tmp/mb/final';
const OUT = path.join(ROOT, 'img', 'items');

const CANVAS_W = 620;
const CANVAS_H = 872;
// How much of the card each object is allowed to take. The height limit keeps
// tall things (the bottle) in proportion; the width limit keeps wide things
// (the coaster, the map) from touching the sides.
const FILL_H = 0.60;
const FILL_W = 0.86;
// Where the foot of an upright object sits. The caption is drawn over the
// bottom of the card, so everything stands above it on the same line.
const BASELINE = 0.74;
// A coaster or a folded map is wider than it is tall, so standing it on the
// baseline leaves it marooned in a thin strip. Those get centred in the
// picture area instead. Below this height-to-width ratio an object counts
// as flat.
const FLAT_RATIO = 0.62;
const FLAT_CENTRE = 0.50;
// Alpha above this counts as the object; below it is haze or nothing.
const SOLID = 110;
// A soft ellipse under each object, so it sits on the card instead of
// floating. Rendering the studio floor instead wrote a grey slab with a hard
// edge into the alpha, which looked worse than no shadow at all.
const SHADOW_OPACITY = 0.30;
const SHADOW_WIDTH = 1.04;   // relative to the object's width
const SHADOW_HEIGHT = 0.13;  // relative to the object's width

const ITEMS = ['praline', 'candle', 'sauce', 'grits', 'coaster', 'map'];

async function objectBox(file) {
  const img = sharp(file);
  const { width, height } = await img.metadata();
  const alpha = await img.clone().extractChannel('alpha').raw().toBuffer();
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (alpha[y * width + x] > SOLID) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) throw new Error(`${path.basename(file)}: nothing opaque found`);
  return { width, height, x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

async function frame(name) {
  const src = path.join(SRC, `${name}.png`);
  const box = await objectBox(src);

  if (box.x0 === 0 || box.y0 === 0 ||
      box.x0 + box.w >= box.width || box.y0 + box.h >= box.height) {
    console.warn(`  ! ${name}: object touches the render edge, so it is cut off. ` +
                 `Pull its camera back in tools/render-items.py.`);
  }

  // One scale for the whole image, chosen so the object lands on target.
  const scale = Math.min(
    (CANVAS_H * FILL_H) / box.h,
    (CANVAS_W * FILL_W) / box.w
  );
  const sw = Math.round(box.width * scale);
  const sh = Math.round(box.height * scale);

  // Place the scaled image so the object is centred across and its foot sits
  // on the baseline. Negative offsets are fine; the extract below clips them.
  const flat = box.h / box.w < FLAT_RATIO;
  const left = Math.round(CANVAS_W / 2 - (box.x0 + box.w / 2) * scale);
  const top = Math.round(flat
    ? CANVAS_H * FLAT_CENTRE - (box.y0 + box.h / 2) * scale
    : CANVAS_H * BASELINE - (box.y0 + box.h) * scale);

  // Scaling up to hit the target size usually makes the whole image larger
  // than the card, so take only the part that lands inside it.
  const srcLeft = Math.max(0, -left);
  const srcTop = Math.max(0, -top);
  const destLeft = Math.max(0, left);
  const destTop = Math.max(0, top);
  const regionW = Math.min(sw - srcLeft, CANVAS_W - destLeft);
  const regionH = Math.min(sh - srcTop, CANVAS_H - destTop);

  // The contact shadow, drawn under the foot of the object.
  const objW = box.w * scale;
  const objBottom = (flat
    ? CANVAS_H * FLAT_CENTRE + (box.h / 2) * scale
    : CANVAS_H * BASELINE);
  const shW = Math.round(objW * SHADOW_WIDTH);
  const shH = Math.max(8, Math.round(objW * SHADOW_HEIGHT));
  const blur = Math.max(4, Math.round(shH * 0.42));
  const shadow = await sharp(Buffer.from(
    `<svg width="${shW}" height="${shH}" xmlns="http://www.w3.org/2000/svg">` +
    `<ellipse cx="${shW / 2}" cy="${shH / 2}" rx="${shW / 2 - blur}" ry="${shH / 2 - blur / 2}" ` +
    `fill="rgba(32,28,24,${SHADOW_OPACITY})"/></svg>`))
    .blur(blur).png().toBuffer();

  const piece = await sharp(src)
    .resize(sw, sh)
    .extract({ left: srcLeft, top: srcTop, width: regionW, height: regionH })
    .png()
    .toBuffer();

  const out = path.join(OUT, `${name}.webp`);
  await sharp({
    create: { width: CANVAS_W, height: CANVAS_H, channels: 4,
              background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([
      { input: shadow,
        left: Math.round(CANVAS_W / 2 - shW / 2),
        top: Math.round(objBottom - shH * 0.55) },
      { input: piece, left: destLeft, top: destTop },
    ])
    .webp({ quality: 80, alphaQuality: 90 })
    .toFile(out);

  const kb = fs.statSync(out).size / 1024;
  console.log(`  ${name.padEnd(9)} object ${Math.round(box.w * scale)}x${Math.round(box.h * scale)}` +
              ` = ${Math.round(box.h * scale / CANVAS_H * 100)}% h, ` +
              `${Math.round(box.w * scale / CANVAS_W * 100)}% w  ` +
              `${flat ? 'centred' : 'on baseline'}  (${Math.round(kb)} KB)`);
  return kb;
}

fs.mkdirSync(OUT, { recursive: true });
console.log(`Framing ${ITEMS.length} items from ${SRC}`);
let total = 0;
for (const name of ITEMS) total += await frame(name);
console.log(`Total ${Math.round(total)} KB in img/items/`);
