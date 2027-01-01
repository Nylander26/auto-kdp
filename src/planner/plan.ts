/**
 * Book concept prompt + normalization of the model's JSON into KDP-safe metadata.
 */
import type { Audience, BookPlan, PagePlan } from "../lib/types.js";
import { characterPromptBlock, type CharacterSheet } from "../lib/characters.js";
import type { NichePreset, RenderedPreset } from "../lib/presets.js";

// KDP: title + subtitle together must stay under 200 characters; 7 keyword slots of
// up to 50 characters each.
export const MAX_TITLE_SUBTITLE = 200;
export const KEYWORD_SLOTS = 7;
export const MAX_KEYWORD_LEN = 50;

/** Extra subjects planned up front, used when a scene keeps failing validation. */
export function spareCount(pages: number): number {
  return Math.max(2, Math.ceil(pages * 0.12));
}

export interface PlanPromptOpts {
  preset?: NichePreset | undefined;
  rendered?: RenderedPreset | undefined;
  character?: CharacterSheet | undefined;
  series?: { name: string; volume: number } | undefined;
}

export function buildPlanPrompt(
  niche: string,
  audience: Audience,
  pages: number,
  country: string,
  opts: PlanPromptOpts = {}
): string {
  const wanted = pages + spareCount(pages);
  const who: Record<Audience, string> = {
    kids: "children aged 4-8 (simple, friendly, big shapes, nothing scary)",
    adults: "adults who color to relax (detailed, intricate, calming)",
    "bold-easy": 'adults and seniors who want "bold and easy" pages (thick lines, big simple shapes, cozy, quick to finish, not childish)',
  };
  const presetBlock =
    opts.preset && opts.rendered
      ? `
This book follows the "${opts.preset.id}" preset. Use EXACTLY this metadata (do not rewrite it):
- title: "${opts.rendered.title}"
- subtitle: "${opts.rendered.subtitle}"
- keywords: ${JSON.stringify(opts.rendered.keywords)}
- categories: ${JSON.stringify(opts.rendered.categories)}
- styleGuide: "${opts.preset.styleGuide}"
Subject criteria: ${opts.rendered.subjectCriteria}
${opts.preset.seedSubjects ? `Seed subjects to adapt and expand to ${pages} distinct scenes (vary them, do not repeat):\n${opts.preset.seedSubjects.map((s) => `- ${s}`).join("\n")}` : ""}
Your creative work is the description, the cover concept and the page subjects.
`
      : "";
  const characterBlock = opts.character
    ? `
${characterPromptBlock(opts.character)}
Page subjects must star ${opts.character.name} as the protagonist, in varied scenes, without changing any fixed trait.
`
    : "";
  const seriesBlock = opts.series
    ? `\nThis is volume ${opts.series.volume} of the series "${opts.series.name}": keep the same art direction and calm cover layout as the other volumes.\n`
    : "";
  return `
You are an expert Amazon KDP publisher of best-selling coloring books for the ${country} market.

Plan a coloring book for the niche: "${niche}".
Audience: ${who[audience]}.
Number of illustrations: ${pages}.
${presetBlock}${characterBlock}${seriesBlock}
Rules:
- Title: the main search phrase buyers type on Amazon, natural (not keyword-stuffed). Include "Coloring Book".
- Subtitle: benefit + audience + count, e.g. "${pages} Relaxing Designs for Stress Relief".
- Title + subtitle under ${MAX_TITLE_SUBTITLE} characters together.
- No trademarked characters, brands, franchises or celebrity names anywhere — including page subjects: no recognizable copyrighted character may appear in any scene.
- No medical or health claims anywhere (title, subtitle, description, keywords): never use "dementia", "Alzheimer", "therapy", "memory", "brain health", "healing" or similar promises. Sell the book as simple, large and relaxing, never as a treatment.
- description: 120-200 words, simple HTML only (<b>, <i>, <br>, <ul><li>). Mention single-sided pages and the page size 8.5 x 11.
- keywords: exactly ${KEYWORD_SLOTS} long-tail search phrases (<= ${MAX_KEYWORD_LEN} chars each) NOT repeating words from the title.
- categories: 3 Amazon browse paths, e.g. "Books > Crafts, Hobbies & Home > Coloring Books for Grown-Ups > Animals".
- styleGuide: ONE art direction for every page (line weight, level of detail, background treatment, mood) so the book looks consistent.
- coverConcept: a full-color cover illustration in 2-3 sentences (no text — the title is added later). One large, instantly readable hero subject in a complete, inviting scene: say what is in the foreground, what is behind, the light and the 4-5 main colors. It must make a shopper stop scrolling. Never a plain or single-color background, never an isolated object.
- pages: ${wanted} DISTINCT subjects, each a concrete scene in one sentence; vary poses, settings and composition; avoid repeating the same scene. The last ${wanted - pages} are spares: never count them in the title, subtitle or description.

Return strict JSON:
{
  "title": string,
  "subtitle": string,
  "description": string,
  "keywords": string[],
  "categories": string[],
  "styleGuide": string,
  "coverConcept": string,
  "pages": [{ "subject": string }]
}
`.trim();
}

interface RawPlan {
  title?: unknown;
  subtitle?: unknown;
  description?: unknown;
  keywords?: unknown;
  categories?: unknown;
  styleGuide?: unknown;
  coverConcept?: unknown;
  pages?: unknown;
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const strArr = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x : str((x as { subject?: unknown })?.subject))).map((s) => s.trim()).filter(Boolean) : [];

/**
 * Coerces the model output into a valid BookPlan: dedupes subjects, caps keywords to
 * KDP's slots/length, trims the subtitle so title+subtitle fits, renumbers pages.
 * Throws when the essentials (title, enough pages) are missing.
 */
export function normalizePlan(raw: RawPlan, wantedPages: number): BookPlan {
  const title = str(raw.title);
  if (!title) throw new Error("El plan no tiene título");

  let subtitle = str(raw.subtitle);
  const room = MAX_TITLE_SUBTITLE - title.length - 1;
  if (subtitle.length > room) subtitle = subtitle.slice(0, Math.max(0, room)).replace(/\s+\S*$/, "").trim();

  const seen = new Set<string>();
  const subjects = strArr(raw.pages).filter((s) => {
    const key = s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const minPages = Math.ceil(wantedPages * 0.8);
  if (subjects.length < minPages) {
    throw new Error(`El plan trae ${subjects.length} páginas distintas (mínimo ${minPages})`);
  }
  const spareSubjects = subjects.slice(wantedPages);
  const pages: PagePlan[] = subjects.slice(0, wantedPages).map((subject, i) => ({ index: i + 1, subject }));

  const kwSeen = new Set<string>();
  const keywords = strArr(raw.keywords)
    .map((k) => k.slice(0, MAX_KEYWORD_LEN).trim())
    .filter((k) => {
      const key = k.toLowerCase();
      if (kwSeen.has(key)) return false;
      kwSeen.add(key);
      return true;
    })
    .slice(0, KEYWORD_SLOTS);

  return {
    title,
    subtitle,
    description: str(raw.description),
    keywords,
    categories: strArr(raw.categories).slice(0, 3),
    styleGuide: str(raw.styleGuide),
    coverConcept: str(raw.coverConcept),
    pages,
    ...(spareSubjects.length > 0 ? { spareSubjects } : {}),
  };
}
