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
Black-and-white line art illustration for coloring, portrait orientation, floating on a plain pure white canvas. The whole illustration sits inside a generous white margin on all four sides and ends openly on white, with every element whole — nothing cut off at the edges and nothing touching them. Draw only the subject itself, never the paper it is printed on: no sheet outline, no page edges, no straight lines along the sides or the bottom.
Subject: ${subject}.
${opts.character ? characterPromptBlock(opts.character) + "\n" : ""}Art direction (shared by every page of this book): ${styleGuide}.
Line style: ${AUDIENCE_STYLE[audience]}.
Requirements: pure black outlines on a pure white background; every shape is a closed outline that can be colored in; NO shading, NO gray tones, NO gradients, NO hatching or stippling, NO solid black fills, NO color; NO text, letters, numbers, signatures or watermarks; NO border or frame.
Anatomy must be correct (count fingers, legs, eyes).
No recognizable copyrighted characters, no brand logos, no trademarked designs.${hints}
`.trim();
}

const COVER_LOOK: Record<Audience, string> = {
  kids: "joyful, bright and playful, rounded appealing shapes, big expressive subject",
  adults: "lush and elegant, rich botanical or decorative abundance, jewel tones",
  "bold-easy": "warm, cozy and nostalgic, generous abundant shapes, sunny and inviting, grown-up rather than babyish",
};

/** Full-color cover illustration. The interior style guide is deliberately NOT used: its
 * "minimal background, no shading" rules made flat, unappealing covers. Text is overlaid later in the PDF, never drawn. */
export function buildCoverPrompt(
  coverConcept: string,
  audience: Audience,
  opts: { character?: CharacterSheet | undefined; series?: BookSeries | undefined } = {}
): string {
  return `
Full-color illustration for the front cover of a ${COVER_AUDIENCE[audience]} coloring book, portrait orientation.
Concept: ${coverConcept}.
${opts.character ? characterPromptBlock(opts.character) + "\nThe cover must show this exact character, large and recognizable at thumbnail size; any seasonal accessory goes on top without hiding its own very large upright ears.\n" : ""}Mood: ${COVER_LOOK[audience]}.
Style: premium commercial picture-book illustration, a best-selling cover that stops a shopper scrolling at thumbnail size. Clean confident dark outlines that hint at the coloring pages inside, filled with rich saturated color, soft volume, highlights and gentle shadows, warm golden light.
Composition: one large clear focal subject in the lower two thirds, surrounded by a complete scene with foreground, middle ground and background that fills the whole image edge to edge. Strong color contrast between the subject and what is behind it. Never a flat single-color backdrop, never an isolated object on empty space.
The top 35% of the image is a soft, calm continuation of the scene (sky, foliage out of focus, a wall in soft light) with no important element in it, because a title will cover it: even the tallest part of the main subject (a flower head, ears, a roof) ends below that area. Keep the bottom 8% free of important elements too.${opts.series ? `\nThis is volume ${opts.series.volume} of the series "${opts.series.name}": use the same calm top area and the same warm, consistent palette as the other volumes so the series page looks like one collection.` : ""}
No recognizable copyrighted characters, no brand logos.
Full bleed: the painting runs off all four edges — NO border, frame, rounded corners or white margin.
Absolutely NO text, letters, titles, logos or watermarks.
`.trim();
}
