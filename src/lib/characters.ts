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
   * TODO(Wolfgang): path to a real reference photo (standing, front-facing).
   * The image call in lib/gemini.ts currently sends text only, so consistency
   * relies on this sheet + the validator; the photo is used for the
   * "Meet Gigi" page via --character-photo / config book.meet_character_photo.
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
    fixedTraits: [
      "very small toy-breed body with a long silky coat",
      "golden-tan face, chest and legs",
      "dark grey-black saddle/back drawn as ONE large colorable shape",
      "large ears flopped to the sides of the head (never erect or pointed)",
      "long fringe over the eyes drawn as ONE large shape",
      "short muzzle, round dark eyes, small black nose",
      "fur rendered as 2-3 large shapes, never strand by strand",
    ],
    accessories: [
      // TODO(Wolfgang): confirm collar/bow colour and type — not visible in the
      // reference photo. Until then a plain collar is the recognizable accessory.
      "a simple plain collar, identical on every page (TODO: confirm colour/type)",
    ],
    proportions:
      "head large relative to the body (puppy proportions), short legs, " +
      // TODO(Wolfgang): confirm how the tail is carried (curled, down, long hair…).
      "tail carried naturally with long hair (TODO: confirm tail carriage)",
    forbidden: [
      "a different breed or size (no medium/large dog, no cat-like ears)",
      "erect pointed ears replacing the flopped ears",
      "short coat, curly coat, spots or patches not in this sheet",
      "human hands or feet, or clothes covering the whole body",
      "costume ears (e.g. Easter bunny ears) hiding or replacing Gigi's own ears",
      "fur drawn strand by strand or other fine detail",
    ],
    meetText:
      "Gigi is a real Yorkshire Terrier puppy: very small, with a big personality. " +
      "The scenes in this book are inspired by everyday life with Gigi — naps in sunny spots, " +
      "exploring the garden and waiting by the front door. Happy coloring!",
    todos: [
      "Confirm collar/bow colour and type (not visible in the reference photo)",
      "Confirm tail carriage",
      "Provide a standing, front-facing photo for the character reference and the Meet Gigi page",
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
    `Accessories (always present, identical): ${sheet.accessories.join("; ")}.`,
    `Proportions: ${sheet.proportions}.`,
    `Never draw: ${sheet.forbidden.join("; ")}.`,
  ].join("\n");
}
