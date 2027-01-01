import { writeFileSync, mkdirSync, readdirSync } from "fs";
import { join } from "path";
import { generateImage } from "../lib/gemini.js";
import { getConfig } from "../lib/config.js";
import { interiorPageSize } from "../lib/kdp-specs.js";
import { pageDir, pageId, writePage, bookDir, writeBook } from "../lib/book-store.js";
import { toPrintPage, inkCoverage } from "../postprocess/line-art.js";
import { buildCoverPrompt, buildPagePrompt } from "./prompts.js";
import { getCharacter } from "../lib/characters.js";
import type { BookMeta, PageMeta, PagePlan } from "../lib/types.js";

export interface Regeneration {
  parent: PageMeta;
  hints: string[];
}

/**
 * Generates one interior page (raw model image + binarized print page) and records
 * it as pending-validation. A regeneration reuses the SAME image model and the
 * book's style guide, adding the validator's hints.
 */
export async function generatePage(book: BookMeta, plan: PagePlan, regen?: Regeneration): Promise<PageMeta> {
  const cfg = getConfig();
  const count = regen ? (regen.parent.regenerationCount ?? 0) + 1 : 0;
  const id = pageId(plan.index, count);
  const prompt = buildPagePrompt(plan.subject, book.styleGuide, book.audience, regen?.hints ?? [], {
    character: getCharacter(book.character),
  });

  const img = await generateImage(prompt, { aspectRatio: "3:4" });
  const raw = Buffer.from(img.base64, "base64");
  const print = await toPrintPage(raw, {
    page: interiorPageSize(book.trim, book.bleed),
    marginIn: cfg.book.margin_in,
    gutterMarginIn: cfg.book.gutter_margin_in,
    maxFrameCoverage: cfg.validator.max_frame_coverage,
  });

  const dir = pageDir(book.id, id);
  mkdirSync(dir, { recursive: true });
  const files = { raw: join(dir, "raw.png"), print: join(dir, "print.png") };
  writeFileSync(files.raw, raw);
  writeFileSync(files.print, print);

  const page: PageMeta = {
    id,
    bookId: book.id,
    index: plan.index,
    subject: plan.subject,
    prompt,
    status: "pending-validation",
    createdAt: new Date().toISOString(),
    files,
    inkCoverage: await inkCoverage(print),
    ...(regen ? { regenerationCount: count, parentPageId: regen.parent.id } : {}),
  };
  writePage(page);
  return page;
}

/** Full-color cover art (front panel only), one file per attempt. Stored on book.json. */
export async function generateCover(book: BookMeta, hints: string[] = []): Promise<BookMeta> {
  const base = buildCoverPrompt(book.coverConcept, book.audience, {
    character: getCharacter(book.character),
    series: book.series,
  });
  const prompt = hints.length > 0 ? `${base}\nFix these problems from the previous attempt:\n${hints.map((h) => `- ${h}`).join("\n")}` : base;
  const img = await generateImage(prompt, { aspectRatio: "3:4", model: getConfig().gemini.model_cover, spend: "cover" });
  const dir = join(bookDir(book.id), "cover");
  mkdirSync(dir, { recursive: true });
  const attempt = readdirSync(dir).filter((f) => /^raw(-\d+)?\.png$/.test(f)).length + 1;
  const raw = join(dir, attempt === 1 ? "raw.png" : `raw-${attempt}.png`);
  writeFileSync(raw, Buffer.from(img.base64, "base64"));
  const updated: BookMeta = { ...book, cover: { raw, prompt, createdAt: new Date().toISOString() } };
  writeBook(updated);
  return updated;
}
