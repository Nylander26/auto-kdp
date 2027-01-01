/**
 * Plans a coloring book from a niche: title, subtitle, KDP metadata, shared art
 * direction and one subject per page. Writes output/books/{id}/book.json.
 *
 * Uso: pnpm plan --niche "cozy cats" [--audience kids|adults|bold-easy] [--pages 30] [--force]
 *      pnpm plan --preset seniors-large-print-en --theme "Flowers and Gardens" [--character gigi]
 *                [--series "Simple Joys — Large Print Coloring for Seniors" --volume 1]
 */
import { generateJSON } from "../lib/gemini.js";
import { getConfig } from "../lib/config.js";
import { getFlag, hasFlag, isMain, slugify } from "../lib/args.js";
import { writeBook } from "../lib/book-store.js";
import { booksForNiche, recordBook } from "../lib/db.js";
import { buildPlanPrompt, normalizePlan } from "./plan.js";
import { parseAudience, type Audience, type BookMeta, type BookSeries } from "../lib/types.js";
import { getPreset, renderPreset } from "../lib/presets.js";
import { getCharacter } from "../lib/characters.js";

export interface PlanBookOpts {
  audience?: Audience;
  pages?: number;
  force?: boolean;
  preset?: string;
  theme?: string;
  character?: string;
  series?: BookSeries;
}

/** Shared CLI parsing for `plan` and `pipeline`. Returns null when no niche/preset was given. */
export function parsePlanArgs(): { niche: string; opts: PlanBookOpts } | null {
  const preset = getFlag("preset");
  const theme = getFlag("theme");
  const niche = getFlag("niche") ?? theme ?? preset;
  if (!niche || niche === "true") return null;
  const audience = parseAudience(getFlag("audience"));
  const pagesFlag = getFlag("pages");
  const character = getFlag("character");
  const seriesName = getFlag("series");
  const volumeFlag = getFlag("volume");
  return {
    niche,
    opts: {
      ...(audience ? { audience } : {}),
      ...(pagesFlag ? { pages: parseInt(pagesFlag, 10) } : {}),
      force: hasFlag("force"),
      ...(preset ? { preset } : {}),
      ...(theme ? { theme } : {}),
      ...(character ? { character } : {}),
      ...(seriesName
        ? { series: { name: seriesName, volume: volumeFlag ? parseInt(volumeFlag, 10) : 1 } }
        : {}),
    },
  };
}

export const PLAN_USAGE =
  'Uso: pnpm plan --niche "cozy cats" [--audience kids|adults|bold-easy] [--pages 30] [--force]\n' +
  '     pnpm plan --preset seniors-large-print-en|kids-easter-en [--theme "..."] [--character gigi] [--series "..." --volume N]';

export async function planBook(niche: string, opts: PlanBookOpts = {}): Promise<BookMeta> {
  const cfg = getConfig();
  const preset = getPreset(opts.preset);
  const character = getCharacter(opts.character ?? preset?.character);
  const audience = opts.audience ?? preset?.audience ?? cfg.book.audience;
  const pages = opts.pages ?? preset?.pages ?? cfg.book.pages;
  const rendered = preset
    ? renderPreset(preset, { theme: opts.theme ?? niche, characterName: character?.name, pages })
    : undefined;

  const existing = booksForNiche(niche);
  if (existing.length > 0 && !opts.force) {
    throw new Error(
      `Ya hay ${existing.length} libro(s) para "${niche}": ${existing.map((b) => b.id).join(", ")}. Usa --force para otro.`
    );
  }

  console.log(`\n🧠 Planificando libro: "${niche}" (${audience}, ${pages} páginas)...`);
  const raw = await generateJSON<Record<string, unknown>>(
    buildPlanPrompt(niche, audience, pages, cfg.market.country, { preset, rendered, character, series: opts.series })
  );
  const plan = normalizePlan(raw, pages);
  // Preset metadata is fixed by design (series consistency / tested keywords):
  // the model writes description, cover concept and subjects, not the listing.
  if (preset && rendered) {
    plan.title = rendered.title;
    // The count on the cover must be the real one even if the model planned fewer scenes.
    plan.subtitle = renderPreset(preset, { theme: opts.theme ?? niche, characterName: character?.name, pages: plan.pages.length }).subtitle;
    plan.keywords = rendered.keywords;
    plan.categories = rendered.categories;
    plan.styleGuide = preset.styleGuide;
  }

  const createdAt = new Date().toISOString();
  const book: BookMeta = {
    ...plan,
    id: `${slugify(niche)}-${createdAt.slice(0, 10).replace(/-/g, "")}${existing.length > 0 ? `-${existing.length + 1}` : ""}`,
    niche,
    audience,
    author: cfg.book.author,
    trim: cfg.book.trim,
    paper: cfg.book.paper,
    bleed: cfg.book.bleed,
    createdAt,
    ...(preset ? { preset: preset.id, targetPriceUsd: preset.priceUsd } : {}),
    ...(character ? { character: character.id } : {}),
    ...(opts.series ? { series: opts.series } : {}),
  };
  writeBook(book);
  recordBook(book);
  return book;
}

export function printPlan(book: BookMeta): void {
  console.log(`\n📘 ${book.title}`);
  console.log(`   ${book.subtitle}`);
  console.log(`   id: ${book.id}`);
  console.log(`   Estilo: ${book.styleGuide}`);
  console.log(`   Portada: ${book.coverConcept}`);
  console.log(`   Keywords: ${book.keywords.join(" · ")}`);
  console.log(`   Páginas (${book.pages.length}):`);
  for (const p of book.pages) console.log(`     ${String(p.index).padStart(2)}. ${p.subject}`);
}

async function main() {
  const parsed = parsePlanArgs();
  if (!parsed) {
    console.error(PLAN_USAGE);
    process.exit(1);
  }
  const book = await planBook(parsed.niche, parsed.opts);
  printPlan(book);
  console.log(`\n  Siguiente paso: pnpm generate --book ${book.id}\n`);
}

if (isMain(import.meta.url)) {
  main().catch((err) => {
    console.error("Planner failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
