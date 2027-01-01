import type { Audience, BookSeries } from "../lib/types.js";
import { characterPromptBlock, type CharacterSheet } from "../lib/characters.js";

const AUDIENCE_STYLE: Record<Audience, string> = {
  kids: "thick bold outlines, large simple shapes with plenty of room to color, cute friendly characters, minimal background",
  adults: "intricate detailed line work with medium-weight outlines, rich patterns and textures drawn as lines, full composition with a detailed background",
  "bold-easy": "thick bold outlines, large simple shapes with plenty of room to color, cozy charming grown-up subjects (not babyish), few small details, simple uncluttered background",
};

const COVER_AUDIENCE: Record<Audience, string> = {
  kids: "children's",
  adults: "adult",
  "bold-easy": "bold and easy adult",
};

/** Prompt for one interior page. The negatives matter more than the subject. */
export function buildPagePrompt(
  subject: string,
  styleGuide: string,
  audience: Audience,
  improvementHints: string[] = [],
  opts: { character?: CharacterSheet | undefined } = {}
): string {
  const hints =
    improvementHints.length > 0
      ? `\nFix these problems from the previous attempt:\n${improvementHints.map((h) => `- ${h}`).join("\n")}`
      : "";
  return `
Black-and-white coloring book page. Portrait orientation, the whole illustration sits inside a generous white margin on all four sides and ends openly on white, with every element whole — nothing cut off at the edges and nothing touching them. Leave extra breathing room on the left side, where the book spine will be: keep the main motif well away from the left edge so no part of it disappears into the binding.
Subject: ${subject}.
${opts.character ? characterPromptBlock(opts.character) + "\n" : ""}Art direction (shared by every page of this book): ${styleGuide}.
Line style: ${AUDIENCE_STYLE[audience]}.
Requirements: pure black outlines on a pure white background; every shape is a closed outline that can be colored in; NO shading, NO gray tones, NO gradients, NO hatching or stippling, NO solid black fills, NO color; NO text, letters, numbers, signatures or watermarks; NO page border or frame.
Anatomy must be correct (count fingers, legs, eyes).
No recognizable copyrighted characters, no brand logos, no trademarked designs.${hints}
`.trim();
}

/** Full-color cover illustration. Text is overlaid later in the PDF, never drawn. */
export function buildCoverPrompt(
  coverConcept: string,
  styleGuide: string,
  audience: Audience,
  opts: { character?: CharacterSheet | undefined; series?: BookSeries | undefined } = {}
): string {
  return `
Full-color illustration for the front cover of a ${COVER_AUDIENCE[audience]} coloring book, portrait orientation.
Concept: ${coverConcept}.
${opts.character ? characterPromptBlock(opts.character) + "\nThe cover must show this exact character, large and recognizable at thumbnail size; any seasonal accessory goes on top without hiding its own very large upright ears.\n" : ""}Style: same characters and look as the interior (${styleGuide}), but fully colored with a vibrant, appealing palette, as if a colorist finished one of the pages.
Keep the top 25% of the image calm and uncluttered (a title will be placed there).${opts.series ? `\nThis is volume ${opts.series.volume} of the series "${opts.series.name}": use the same calm top title band and the same warm, consistent palette as the other volumes so the series page looks like one collection.` : ""}
No recognizable copyrighted characters, no brand logos.
Full bleed: the painting runs off all four edges — NO border, frame, rounded corners or white margin.
Absolutely NO text, letters, titles, logos or watermarks.
`.trim();
}
