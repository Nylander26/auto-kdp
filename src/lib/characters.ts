/**
 * Recurring-character sheets. A character book only works if it is recognizably
 * the SAME character on every page, so the sheet is injected into the planner,
 * page/cover prompts and the vision validator (which hard-rejects drift).
 */

export interface CharacterSheet {
  id: string;
  name: string;
  species: string;
  /** Traits that must never change between pages. */
  fixedTraits: string[];
  /** Always-on accessories. Costumes go on top and must not hide these or the ears. */
  accessories: string[];
  proportions: string;
  /** Changes that make the validator reject the page. */
  forbidden: string[];
  /** Short "Meet <name>" front-matter text. No personal data, no pronouns unless confirmed. */
  meetText: string;
  /**
   * Optional LOCAL path to a real reference photo. Never commit personal
   * photos to this public repo; keep the path in local config
   * (--character-photo / book.meet_character_photo). The image call in
   * lib/gemini.ts currently sends text only, so consistency relies on this
   * sheet + the validator; the photo is used for the "Meet Gigi" page.
   */
  referenceImage?: string;
  /** Open questions to close before generating a full book. */
  todos: string[];
}

export const CHARACTERS: Record<string, CharacterSheet> = {
  gigi: {
    id: "gigi",
    name: "Gigi",
    species: "Yorkshire Terrier puppy",
    // Traits closed 2027-01-01 from Wolfgang's reference photos (standing
    // front/top view, walking profile, face close-up, belly-up). The photos
    // themselves stay local: this repo is public.
    fixedTraits: [
      "very small, compact toy-breed body, long shaggy coat all over",
      "MOST DISTINCTIVE TRAIT: very large ears held upright and spread wide out to the sides of the head, covered in long golden-dark hair (never small, never hanging flat against the head)",
      "silvery-white crown on top of the head with a messy fringe, drawn as ONE large shape",
      "golden-tan face and muzzle, big round dark eyes, small black nose, short muzzle",
      "solid black saddle/back drawn as ONE large colorable shape",
      "golden-tan legs with long hair",
      "very short, almost nonexistent tail, barely visible among the long back hair (confirmed by Wolfgang 2027-01-01: it looks as if Gigi has no tail)",
      "fur rendered as 2-3 large shapes, never strand by strand",
    ],
    accessories: [
      // No collar or bow is visible in any reference photo, so none is a
      // fixed trait. A brand collar/bow can be configured later; until
      // Wolfgang chooses one, draw Gigi without a collar.
      "no collar or bow by default (none in the reference photos); optional configurable accessory only if Wolfgang picks a fixed brand collar/bow",
    ],
    proportions:
      "head large relative to the body (puppy proportions), ears almost as wide as the head, short legs, compact body, " +
      "very short almost nonexistent tail barely visible among the long back hair",
    forbidden: [
      "a different breed or size (no medium/large dog, no cat-like ears)",
      "small, flat or hanging ears replacing the very large upright ears spread wide to the sides",
      "short coat, curly coat, spots or patches not in this sheet",
      "human hands or feet, or clothes covering the whole body",
      "costume ears (e.g. Easter bunny ears) hiding or replacing Gigi's own ears",
      "a long, curled or otherwise clearly visible tail (Gigi's tail is very short, almost nonexistent)",
      "fur drawn strand by strand or other fine detail",
    ],
    meetText:
      "Gigi is a real Yorkshire Terrier puppy: very small, with a big personality. " +
      "The scenes in this book are inspired by everyday life with Gigi — naps in sunny spots, " +
      "exploring the garden and waiting by the front door. Happy coloring!",
    todos: [
      "Optional: choose a fixed brand collar/bow if wanted (none in the reference photos; default is no collar)",
      "Sex/pronouns unconfirmed: book texts use the name Gigi, no pronouns",
    ],
  },
};

export function getCharacter(id: string | undefined): CharacterSheet | undefined {
  if (id === undefined) return undefined;
  const sheet = CHARACTERS[id];
  if (!sheet) throw new Error(`--character debe ser uno de: ${Object.keys(CHARACTERS).join(" | ")}`);
  return sheet;
}

/** Prompt block describing the character. Used verbatim by planner/generator/validator. */
export function characterPromptBlock(sheet: CharacterSheet): string {
  return [
    `Recurring character: ${sheet.name}, a ${sheet.species}. It must be recognizably the SAME character on every page.`,
    `Fixed traits (never change): ${sheet.fixedTraits.join("; ")}.`,
    `Accessories: ${sheet.accessories.join("; ")}.`,
    `Proportions: ${sheet.proportions}.`,
    `Never draw: ${sheet.forbidden.join("; ")}.`,
  ].join("\n");
}
