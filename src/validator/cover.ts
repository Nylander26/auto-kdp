/**
 * Cover quality gate. The cover sells the book and nobody sees it before the weekly
 * package is ready, so it is scored like the pages and redrawn while it is weak.
 */
import { readFileSync } from "fs";
import sharp from "sharp";
import { analyzeImage } from "../lib/gemini.js";
import { getConfig } from "../lib/config.js";
import { characterPromptBlock, getCharacter } from "../lib/characters.js";
import { writeBook } from "../lib/book-store.js";
import { generateCover } from "../generator/page.js";
import type { BookMeta, CoverCheck } from "../lib/types.js";

export function buildCoverCheckPrompt(book: Pick<BookMeta, "title" | "coverConcept" | "character">): string {
  const character = getCharacter(book.character);
  return `
You are the art director of a coloring-book publisher on Amazon KDP. You inspect the front-cover illustration of "${book.title}". The title, subtitle and author are added later by software over the top third, so their absence is correct.

Planned concept: "${book.coverConcept}"
${character ? `\n${characterPromptBlock(character)}\nA dog that does not match this sheet is a blocker.\n` : ""}
Score 1-10 how well this cover would sell the book as a small thumbnail among competitors: a clear large hero subject, rich appealing color, depth and light, a complete scene, professional finish. A flat single-color backdrop, or an isolated object on empty space, scores 5 at most.

BLOCKERS, only when you can point at them in the image: any text, letters or watermark; a border, frame or white margin; anatomy errors or melted/merged objects; the main subject cut off at an edge, or placed in the top third where the title will hide it; a recognizable copyrighted character or brand logo.

Return strict JSON:
{ "score": n, "blockers": [..0-4], "concerns": [..0-3], "suggestions": [1-3 concrete instructions for redrawing it] }
`.trim();
}

const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export function normalizeCoverCheck(raw: { [K in keyof CoverCheck]?: unknown }): CoverCheck {
  const n = typeof raw.score === "number" && isFinite(raw.score) ? Math.min(10, Math.max(1, raw.score)) : 5;
  const blockers = list(raw.blockers);
  return {
    score: blockers.length > 0 ? Math.min(n, getConfig().validator.borderline_threshold - 0.5) : n,
    blockers,
    concerns: list(raw.concerns),
    suggestions: list(raw.suggestions),
  };
}

export async function checkCover(book: BookMeta): Promise<CoverCheck> {
  if (!book.cover) throw new Error("El libro no tiene portada");
  const jpeg = await sharp(readFileSync(book.cover.raw)).resize(1200, 1200, { fit: "inside" }).jpeg({ quality: 85 }).toBuffer();
  return normalizeCoverCheck(await analyzeImage(jpeg.toString("base64"), "image/jpeg", buildCoverCheckPrompt(book)));
}

export interface CoverSteps {
  draw: (book: BookMeta, hints: string[]) => Promise<BookMeta>;
  check: (book: BookMeta) => Promise<CoverCheck>;
}

/** Draws the cover until one passes or the attempts run out, then keeps the best. */
export async function generateCheckedCover(
  book: BookMeta,
  steps: CoverSteps = { draw: generateCover, check: checkCover }
): Promise<BookMeta> {
  const cfg = getConfig().validator;
  let best: BookMeta | null = null;
  let hints: string[] = [];
  for (let attempt = 1; attempt <= cfg.max_cover_attempts; attempt++) {
    try {
      const next = await steps.draw(book, hints);
      if (!next.cover) break;
      best ??= next;
      const check = await steps.check(next);
      console.log(`  🖼  portada ${attempt}: ${check.score.toFixed(1)}/10${check.blockers.length > 0 ? ` — ${check.blockers.join("; ")}` : ""}`);
      if (!best.cover?.check || check.score > best.cover.check.score) best = { ...next, cover: { ...next.cover, check } };
      if (check.score >= cfg.approval_threshold) break;
      hints = [...check.blockers, ...check.suggestions];
    } catch (err) {
      // With a cover in hand, a failed check or an exhausted budget must not lose it.
      if (!best) throw err;
      console.log(`  ⚠️  portada: ${err instanceof Error ? err.message : err} — se queda la mejor hasta ahora`);
      break;
    }
  }
  if (!best) throw new Error("No se pudo generar la portada");
  writeBook(best);
  return best;
}
