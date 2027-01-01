/**
 * Reusable niche presets: fixed audience/pages/price, art direction and KDP
 * metadata templates, so a series volume is one flag instead of a new prompt.
 * Prices are capped at 9.99 USD (Wolfgang, 2027-01-01): at/above 9.99 the
 * paperback royalty is 60%, below it drops to 50%.
 */
import type { Audience } from "./types.js";

export interface NichePreset {
  id: string;
  audience: Audience;
  pages: number;
  priceUsd: number;
  styleGuide: string;
  /** Supports {theme} and {pages}. */
  titleTemplate: string;
  subtitleTemplate: string;
  /** 7 backend keywords, no words repeated from the rendered title. */
  keywords: string[];
  categories: string[];
  subjectCriteria: string;
  validatorExtra: string;
  /** Character sheet id (lib/characters.ts) always present in this preset. */
  character?: string;
  /** Seed subjects for the planner (adapted, not copied verbatim into the book). */
  seedSubjects?: string[];
  /** Metadata used when a character is added to a preset that has none by default. */
  characterVariant?: {
    titleTemplate: string;
    subtitleTemplate: string;
    keywords: string[];
    categories: string[];
    subjectCriteria: string;
  };
}

const SENIORS_STYLE =
  "extra-thick continuous black outlines, very large closed shapes, one main subject per page centered with a minimal or empty background, " +
  "maximum 6-10 main regions per illustration, no detail smaller than about 1 cm when printed, no repeated patterns, textures, shading or fine detail " +
  "(no feather-by-feather, scale-by-scale or strand-by-strand drawing), instantly recognizable calm scenes, no text, no frames, nothing cut off at the edges";

const SENIORS_VALIDATOR =
  "This is a large-print book for seniors: big shapes, few regions, calm background. " +
  "Make regeneration suggestions concrete (e.g. \"remove the feather detail, merge into 3 large shapes\").";

export const PRESETS: Record<string, NichePreset> = {
  "seniors-large-print-en": {
    id: "seniors-large-print-en",
    audience: "bold-easy",
    pages: 50,
    priceUsd: 9.99,
    styleGuide: SENIORS_STYLE,
    titleTemplate: "Large Print Coloring Book for Seniors: {theme}",
    subtitleTemplate: "{pages} Simple and Relaxing Designs with Bold Lines for Easy Coloring",
    keywords: [
      "easy activity pages older adults",
      "bold line art low vision",
      "relaxing hobby grandma",
      "simple pictures to color at home",
      "nursing home activity ideas",
      "gift elderly women",
      "calm spring scenes to paint",
    ],
    categories: [
      "Books > Crafts, Hobbies & Home > Coloring Books for Grown-Ups",
      "Books > Crafts, Hobbies & Home > Coloring Books for Grown-Ups > Animals",
      "Books > Health, Fitness & Dieting > Aging",
    ],
    subjectCriteria:
      "One familiar, calm subject per page (garden, home, gentle animals, small-town nostalgia), recognizable at first glance, " +
      "drawn as a few very large shapes. " +
      "Avoid subjects whose very nature is a texture or many tiny parts (wicker baskets, shingled or thatched roofs, brick walls, knitted items, lace, bouquets of many small flowers); " +
      "when one is needed, describe it as smooth and plain (\"a smooth basket with no weave\"). Vary scenes across the book; never repeat the same composition.",
    validatorExtra: SENIORS_VALIDATOR,
    // Volume 2 of the Simple Joys series: same preset + Gigi, so the test
    // measures the character, not a different format.
    characterVariant: {
      titleTemplate: "Large Print Coloring Book for Seniors: {character} the Yorkie",
      subtitleTemplate:
        "{pages} Simple and Relaxing Designs of a Little Yorkshire Terrier at Home, in the Garden and on Gentle Walks, with Bold Lines for Easy Coloring",
      keywords: [
        "yorkshire terrier dog lover gift",
        "easy activity pages older adults",
        "bold line art low vision",
        "relaxing hobby grandma and grandpa",
        "cute small dog scenes to color",
        "care home activity ideas",
        "present dog owner",
      ],
      categories: [
        "Books > Crafts, Hobbies & Home > Coloring Books for Grown-Ups > Animals",
        "Books > Crafts, Hobbies & Home > Coloring Books for Grown-Ups",
        "Books > Health, Fitness & Dieting > Aging",
      ],
      subjectCriteria:
        "The character is the protagonist on every page, in calm scenes at home, in the garden and on gentle walks. " +
        "One scene per page, very large shapes, the little dog always recognizable and drawn with 3-5 interior regions, never strand-by-strand fur.",
    },
  },
  "kids-easter-en": {
    id: "kids-easter-en",
    audience: "kids",
    pages: 40,
    priceUsd: 9.99,
    styleGuide:
      "very thick bold outlines, large closed shapes, one main subject per page with a minimal background, simple cheerful faces, " +
      "no text in the illustrations, no recognizable branded or movie characters",
    titleTemplate: "Easter Coloring Book for Kids Ages 4-8: {character} the Yorkie",
    subtitleTemplate: "{pages} Fun and Easy Designs with a Cute Yorkshire Terrier Puppy, Bunnies, Eggs and Spring Scenes",
    keywords: [
      "spring activity gift boys and girls",
      "basket stuffer children",
      "cute puppy and bunny pictures",
      "easy pages preschoolers to color",
      "yorkshire terrier dog lover gift",
      "egg hunt party favors",
      "simple bold line art little hands",
    ],
    categories: [
      "Books > Children's Books > Activity Books > Coloring Books",
      "Books > Children's Books > Holidays & Celebrations > Easter",
      "Books > Children's Books > Animals > Rabbits",
    ],
    subjectCriteria:
      "The character hunts for Easter eggs, wears bunny-ear costume ears on top of the head (never hiding its own ears) and shares scenes " +
      "with generic bunnies and chicks. The character appears in at least 32 of the 40 pages; at most 8 pages are egg motifs without it.",
    validatorExtra:
      "Children aged 4-8: scary faces, extra/missing limbs or ears, and costume bunny ears replacing the character's own ears are hard blockers.",
    character: "gigi",
    seedSubjects: [
      "Gigi wearing bunny-ear costume ears next to a basket of decorated eggs",
      "Gigi sniffing a giant decorated egg",
      "Gigi finding an egg behind a big bush",
      "Gigi painting a giant egg with a big brush",
      "Gigi peeking out of a cracked eggshell",
      "Gigi sleeping in a basket with eggs",
      "Gigi giving an egg to a baby chick",
      "Gigi and a bunny painting an egg together",
      "Gigi following big footprints toward a hidden egg",
      "Gigi balancing a decorated egg on the head",
      "Gigi in a big nest with eggs",
      "Gigi and two bunnies in a row of decorated eggs",
      "Gigi watching a hen with three chicks",
      "Gigi next to a duckling in a puddle",
      "Gigi and a lamb in a meadow",
      "Gigi watching a big butterfly on a flower",
      "Gigi among big tulips",
      "Gigi on a swing under a blossoming tree",
      "Gigi under a rainbow over hills with eggs",
      "Gigi with an Easter hat with flowers and eggs",
      "Gigi next to big carrots with simple faces",
      "Gigi in a spring picnic basket",
      "a giant egg with polka dots and a bow (no character)",
      "three eggs in a basket (no character)",
    ],
  },
};

export function getPreset(id: string | undefined): NichePreset | undefined {
  if (id === undefined) return undefined;
  const preset = PRESETS[id];
  if (!preset) throw new Error(`--preset debe ser uno de: ${Object.keys(PRESETS).join(" | ")}`);
  return preset;
}

export interface RenderedPreset {
  title: string;
  subtitle: string;
  keywords: string[];
  categories: string[];
  subjectCriteria: string;
}

/** Fills the preset templates for a theme / character combination. */
export function renderPreset(
  preset: NichePreset,
  opts: { theme?: string | undefined; characterName?: string | undefined; pages?: number | undefined } = {}
): RenderedPreset {
  const variant = opts.characterName && !preset.character ? preset.characterVariant : undefined;
  const fill = (tpl: string) =>
    tpl
      .replaceAll("{theme}", opts.theme ?? "")
      .replaceAll("{character}", opts.characterName ?? "")
      .replaceAll("{pages}", String(opts.pages ?? preset.pages))
      .replace(/\s+/g, " ")
      .replace(/:\s*$/, "")
      .trim();
  return {
    title: fill(variant?.titleTemplate ?? preset.titleTemplate),
    subtitle: fill(variant?.subtitleTemplate ?? preset.subtitleTemplate),
    keywords: [...(variant?.keywords ?? preset.keywords)],
    categories: [...(variant?.categories ?? preset.categories)],
    subjectCriteria: variant?.subjectCriteria ?? preset.subjectCriteria,
  };
}
