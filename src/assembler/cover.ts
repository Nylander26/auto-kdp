/**
 * Full-wrap paperback cover PDF: back (description) + spine (title if >= 79 pages)
 * + front (cover art with a title band). Dimensions follow KDP's cover calculator.
 */
import { readFileSync } from "fs";
import { createRequire } from "module";
import fontkit from "@pdf-lib/fontkit";
import sharp from "sharp";
import { PDFDocument, StandardFonts, degrees, rgb, type PDFPage, type RGB } from "pdf-lib";
import { BLEED_IN, SPINE_TEXT_MIN_PAGES, coverLayout, inToPt, inToPx, type PaperType, type TrimSize } from "../lib/kdp-specs.js";
import { getConfig } from "../lib/config.js";
import { cropFrame } from "../postprocess/line-art.js";
import { fitText, htmlToText, sanitize, wrapText } from "./text.js";

export interface CoverInfo {
  title: string;
  subtitle: string;
  author: string;
  description: string;
  artFile: string;
  trim: TrimSize;
  paper: PaperType;
  pages: number;
}

// Text stays this far inside the trim line (KDP minimum is 0.125").
const SAFE_IN = 0.375;
// KDP prints the barcode bottom-right of the back cover: 2" x 1.2" plus clearance.
const BARCODE_CLEAR_IN = 1.6;
const INK = rgb(0.13, 0.11, 0.1);
const PAPER = rgb(1, 0.985, 0.95);
// Fredoka (SIL Open Font License): free to embed in a book sold commercially. Keep it a
// TTF embedded whole: fontkit subsets of WOFF2 files print blank glyphs.
const DISPLAY_FONT = createRequire(import.meta.url).resolve("@expo-google-fonts/fredoka/700Bold/Fredoka_700Bold.ttf");

/** "Large Print Coloring Book for Seniors: Flowers and Gardens" -> small kicker + big theme. */
export function splitTitle(title: string): { kicker: string; headline: string } {
  const at = title.indexOf(": ");
  return at > 0 && at + 2 < title.length
    ? { kicker: title.slice(0, at), headline: title.slice(at + 2) }
    : { kicker: "", headline: title };
}

/** One of 12 hue sectors (30 degrees each); null for greys. */
function hueBin(r: number, g: number, b: number): number | null {
  const max = Math.max(r, g, b);
  const chroma = max - Math.min(r, g, b);
  if (chroma < 40) return null;
  const hue = max === r ? ((g - b) / chroma + 6) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
  return Math.floor(hue * 2) % 12;
}

/** Strongest hue of the art other than its background, darkened until it reads on the cream title panel. */
export async function accentColor(art: Buffer): Promise<RGB> {
  const { dominant } = await sharp(art).stats();
  const backdrop = hueBin(dominant.r, dominant.g, dominant.b);
  const px = await sharp(art).flatten({ background: "#fff" }).toColourspace("srgb").resize(48, 48, { fit: "fill" }).raw().toBuffer();
  const bins = Array.from({ length: 12 }, () => ({ weight: 0, r: 0, g: 0, b: 0 }));
  for (let i = 0; i < px.length; i += 3) {
    const [r, g, b] = [px[i] ?? 0, px[i + 1] ?? 0, px[i + 2] ?? 0];
    const index = hueBin(r, g, b);
    const bin = index === null ? undefined : bins[index];
    if (!bin || index === backdrop) continue;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    const weight = chroma * chroma;
    bin.weight += weight;
    bin.r += r * weight;
    bin.g += g * weight;
    bin.b += b * weight;
  }
  const best = bins.reduce((a, b) => (b.weight > a.weight ? b : a));
  if (best.weight === 0) return INK;
  const [r, g, b] = [best.r, best.g, best.b].map((v) => v / best.weight / 255) as [number, number, number];
  const k = Math.min(1, 0.3 / (0.2126 * r + 0.7152 * g + 0.0722 * b));
  return rgb(r * k, g * k, b * k);
}

/** Cream rounded panel with an accent outline; y grows upwards, like the rest of the page. */
function roundedPanel(page: PDFPage, box: { x: number; top: number; width: number; height: number; radius: number }, accent: RGB): void {
  const { width: w, height: h, radius: r } = box;
  const path = `M ${r} 0 H ${w - r} Q ${w} 0 ${w} ${r} V ${h - r} Q ${w} ${h} ${w - r} ${h} H ${r} Q 0 ${h} 0 ${h - r} V ${r} Q 0 0 ${r} 0 Z`;
  page.drawSvgPath(path, { x: box.x, y: box.top, color: PAPER, borderColor: accent, borderWidth: 3 });
}

export async function renderCover(info: CoverInfo): Promise<Uint8Array> {
  const L = coverLayout(info.trim, info.pages, info.paper);
  const pdf = await PDFDocument.create();
  pdf.setTitle(sanitize(info.title));
  pdf.registerFontkit(fontkit);
  const display = await pdf.embedFont(readFileSync(DISPLAY_FONT));
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([inToPt(L.size.width), inToPt(L.size.height)]);

  // Background = dominant color of the art, so back + spine match the front.
  // Art must run to the trim: a frame drawn by the model would sit on the cut line.
  const art = await cropFrame(readFileSync(info.artFile), getConfig().validator.max_frame_coverage);
  const { dominant } = await sharp(art).stats();
  const bg = rgb(dominant.r / 255, dominant.g / 255, dominant.b / 255);
  const lum = 0.2126 * dominant.r + 0.7152 * dominant.g + 0.0722 * dominant.b;
  const ink: RGB = lum > 140 ? rgb(0.08, 0.08, 0.08) : rgb(1, 1, 1);
  page.drawRectangle({ x: 0, y: 0, width: page.getWidth(), height: page.getHeight(), color: bg });

  // Front panel art, cropped to fill trim + outer/top/bottom bleed.
  const frontW = L.trim.width + BLEED_IN;
  const frontH = L.size.height;
  const front = await sharp(art).resize(inToPx(frontW), inToPx(frontH), { fit: "cover" }).png().toBuffer();
  const frontImg = await pdf.embedPng(front);
  page.drawImage(frontImg, { x: inToPt(L.frontX), y: 0, width: inToPt(frontW), height: inToPt(frontH) });

  // Title panel across the top of the front: "Series or format: Theme" puts the theme large.
  const accent = await accentColor(art);
  const bandX = inToPt(L.frontX + SAFE_IN);
  const bandW = inToPt(L.trim.width - 2 * SAFE_IN);
  const textW = bandW - 48;
  const { kicker, headline } = splitTitle(info.title);
  const top = kicker ? fitText(kicker, display, 24, 14, textW, 2) : { size: 0, lines: [] };
  const head = fitText(headline, display, 60, 26, textW, 2);
  const sub = fitText(info.subtitle, regular, 15, 11, textW, 2);
  const blocks = [
    { ...top, font: display, color: INK, leading: 1.15 },
    { ...head, font: display, color: accent, leading: 1.1 },
    { ...sub, font: regular, color: INK, leading: 1.3 },
  ];
  const PAD = 20;
  const bandH = 2 * PAD + blocks.reduce((h, b) => h + b.lines.length * b.size * b.leading, 0);
  const bandTop = inToPt(BLEED_IN + L.trim.height - SAFE_IN);
  roundedPanel(page, { x: bandX, top: bandTop, width: bandW, height: bandH, radius: 22 }, accent);
  let y = bandTop - PAD;
  for (const b of blocks) {
    for (const line of b.lines) {
      const w = b.font.widthOfTextAtSize(line, b.size);
      // The baseline sits ~0.8 em below the top of the line.
      page.drawText(line, { x: bandX + (bandW - w) / 2, y: y - b.size * 0.8, size: b.size, font: b.font, color: b.color });
      y -= b.size * b.leading;
    }
  }

  // Author along the bottom of the front.
  const author = sanitize(info.author);
  const aw = display.widthOfTextAtSize(author, 17);
  const ay = inToPt(BLEED_IN + SAFE_IN);
  roundedPanel(page, { x: bandX + (bandW - aw) / 2 - 18, top: ay + 30, width: aw + 36, height: 30, radius: 15 }, accent);
  page.drawText(author, { x: bandX + (bandW - aw) / 2, y: ay + 10, size: 17, font: display, color: INK });

  // Back: description, kept above the barcode area.
  const backX = inToPt(L.backX + SAFE_IN + 0.15);
  const backW = inToPt(L.trim.width - 2 * SAFE_IN - 0.3);
  const minY = inToPt(BLEED_IN + SAFE_IN + BARCODE_CLEAR_IN);
  let by = inToPt(BLEED_IN + L.trim.height - SAFE_IN - 0.4);
  for (const line of wrapText(htmlToText(info.description), regular, 13, backW)) {
    by -= 18;
    if (by < minY) break;
    page.drawText(line, { x: backX, y: by, size: 12, font: regular, color: ink });
  }

  // Spine: KDP only allows text from 79 pages, and keeps 0.0625" clear each side.
  if (info.pages >= SPINE_TEXT_MIN_PAGES) {
    const size = Math.min(14, inToPt(L.spine - 0.125) * 0.7);
    const text = sanitize(`${info.title}  -  ${info.author}`);
    const tw = Math.min(regular.widthOfTextAtSize(text, size), inToPt(L.trim.height - 1));
    page.drawText(text, {
      // Rotated -90°: glyphs grow toward +x, so shift left by half the cap height.
      x: inToPt(L.spineX + L.spine / 2) - size * 0.35,
      y: (page.getHeight() + tw) / 2,
      size,
      font: regular,
      color: ink,
      rotate: degrees(-90),
    });
  }
  return pdf.save();
}
