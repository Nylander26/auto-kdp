/**
 * Removes the "sheet of paper" artifact: image models sometimes draw the edge of a
 * page or a book spine as thin lines floating around the illustration. Those lines are
 * disconnected from the artwork, so they can be erased for free instead of paying for
 * a regeneration (and, left in, they shrink the art because the trim keeps them).
 */
import sharp from "sharp";

// Everything that toPrintPage's trim would still see as ink, anti-alias halos included.
const INK_LEVEL = 225;
// Share of the image's short side.
const EDGE_ZONE = 0.1; // a stray line lives this close to the edge of the ink area
const STRAIGHT_BAND = 0.02; // how far a hand-drawn "straight" line may wander
const MIN_LENGTH = 0.02; // shorter marks are specks, handled the same way when thin
const MAX_THICKNESS = 0.008;

interface Component {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  pixels: number[];
}

function components(ink: Uint8Array, W: number, H: number): Component[] {
  const seen = new Uint8Array(W * H);
  const found: Component[] = [];
  for (let start = 0; start < ink.length; start++) {
    if (!ink[start] || seen[start]) continue;
    const c: Component = { x0: W, y0: H, x1: -1, y1: -1, pixels: [start] };
    seen[start] = 1;
    for (let head = 0; head < c.pixels.length; head++) {
      const p = c.pixels[head] as number;
      const x = p % W;
      const y = (p - x) / W;
      if (x < c.x0) c.x0 = x;
      if (x > c.x1) c.x1 = x;
      if (y < c.y0) c.y0 = y;
      if (y > c.y1) c.y1 = y;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
          const n = ny * W + nx;
          if (ink[n] && !seen[n]) {
            seen[n] = 1;
            c.pixels.push(n);
          }
        }
      }
    }
    found.push(c);
  }
  return found;
}

/** Erases floating page-edge lines. Returns the input untouched when there are none. */
export async function removeStrayLines(image: Buffer): Promise<{ image: Buffer; removed: number }> {
  const { data, info } = await sharp(image)
    .flatten({ background: "#ffffff" })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const W = info.width;
  const H = info.height;
  const ch = info.channels;
  const ink = new Uint8Array(W * H);
  for (let i = 0; i < ink.length; i++) ink[i] = (data[i * ch] ?? 255) < INK_LEVEL ? 1 : 0;

  const all = components(ink, W, H);
  if (all.length < 2) return { image, removed: 0 };
  const main = all.reduce((a, b) => (b.pixels.length > a.pixels.length ? b : a));
  const box = all.reduce(
    (b, c) => ({ x0: Math.min(b.x0, c.x0), y0: Math.min(b.y0, c.y0), x1: Math.max(b.x1, c.x1), y1: Math.max(b.y1, c.y1) }),
    { x0: W, y0: H, x1: -1, y1: -1 }
  );
  const S = Math.min(W, H);
  const zone = EDGE_ZONE * S;
  const band = STRAIGHT_BAND * S;

  const stray = all.filter((c) => {
    if (c === main) return false;
    const w = c.x1 - c.x0 + 1;
    const h = c.y1 - c.y0 + 1;
    // Thin: ink per unit of length. Shapes that enclose anything or curve fail the next test.
    if (c.pixels.length / Math.max(w, h) > 2 * MAX_THICKNESS * S) return false;
    // Each pixel must hug an edge of the ink area AND its own bounding box sides, which
    // is true for straight lines, L corners and open frames, never for drawn objects.
    let nearEdge = 0;
    for (const p of c.pixels) {
      const x = p % W;
      const y = (p - x) / W;
      const hugs = x - c.x0 <= band || c.x1 - x <= band || y - c.y0 <= band || c.y1 - y <= band;
      if (!hugs) return false;
      if (x - box.x0 <= zone || box.x1 - x <= zone || y - box.y0 <= zone || box.y1 - y <= zone) nearEdge++;
    }
    if (nearEdge < 0.98 * c.pixels.length) return false;
    // Compact marks (a bird, a butterfly, a raindrop) are artwork: only line shapes go.
    return Math.max(w, h) < MIN_LENGTH * S || Math.min(w, h) <= band || Math.max(w, h) >= 0.3 * S;
  });
  if (stray.length === 0) return { image, removed: 0 };

  for (const c of stray) for (const p of c.pixels) data.fill(255, p * ch, p * ch + ch);
  const cleaned = await sharp(data, { raw: { width: W, height: H, channels: ch } }).png().toBuffer();
  return { image: cleaned, removed: stray.length };
}
