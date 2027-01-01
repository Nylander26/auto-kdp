/**
 * Coloring-page rubric. Unlike the Etsy validator ("will it sell?" — subjective),
 * this asks mostly objective questions a vision model answers well: are the lines
 * clean and closed, is there room to color, is the subject right, no glitches.
 */
import { getConfig } from "../lib/config.js";
import type { Audience, ValidationResult } from "../lib/types.js";
import { characterPromptBlock, type CharacterSheet } from "../lib/characters.js";

const WHO: Record<Audience, string> = {
  kids: "children aged 4-8",
  adults: "adults who color to relax",
  "bold-easy": "adults and seniors who want bold and easy pages",
};

const FIT: Record<Audience, string> = {
  kids: "simple and bold, nothing scary",
  adults: "detailed enough to be engaging, calming",
  "bold-easy": "thick lines and large simple shapes with few tiny details, yet grown-up and charming rather than babyish",
};

export interface ValidatorPromptOpts {
  character?: CharacterSheet | undefined;
  /** Extra criteria from the niche preset (lib/presets.ts). */
  presetExtra?: string | undefined;
}

export function buildValidatorPrompt(
  subject: string,
  styleGuide: string,
  audience: Audience,
  opts: ValidatorPromptOpts = {}
): string {
  const v = getConfig().validator;
  const who = WHO[audience];
  const seniorsBlock =
    audience === "bold-easy"
      ? `
LARGE-PRINT / SENIORS STANDARD. Hard blocker only when it is obvious at first glance: a texture or repeated pattern covering a large part of the drawing (woven wicker, shingles, bricks, strand-by-strand fur, feathers or scales), or a crowded page with no clear main subject.
NOT blockers, list them under "concerns" and score overall 6-8: a few small regions (flower centers, petals inside a rose, a knob, a bird's eye), somewhat more regions than ideal, a light simple background, a few wood-grain or leaf-vein strokes. Do not estimate centimetres: judge whether an older adult with a marker could enjoy coloring this page. Regeneration suggestions must be concrete, e.g. "remove the feather detail, merge into 3 large shapes".
`
      : "";
  const characterBlock = opts.character
    ? `
${characterPromptBlock(opts.character)}
6. characterConsistency — is the dog recognizably the SAME character from the sheet (very small compact size, very large upright ears spread wide to the sides, silvery-white crown/fringe as one shape, golden face and legs, solid black saddle as one region, no collar unless configured)? HARD BLOCKER (verdict "rejected", overall <= 4) if it looks like a different dog or breed, if costume ears replace its own ears, or if the fur is drawn strand by strand. Name the failed trait in suggestedImprovements, e.g. "ears must be very large, upright and spread wide to the sides, not small or hanging flat".
`
    : "";
  return `
You are the quality controller of a coloring-book publisher on Amazon KDP. You inspect one interior page (already converted to pure black and white) for a book aimed at ${who}.

Planned subject: "${subject}"
Book art direction: "${styleGuide}"
${opts.presetExtra ? `\nPreset criteria: ${opts.presetExtra}\n` : ""}
Score 1-10:
1. lineQuality — crisp, continuous, consistent black outlines; no broken/sketchy lines, no blobs, no noise specks.
2. colorability — shapes are CLOSED regions with enough room to color for ${who}; no large solid black areas, no hatching/stippling that leaves nothing to color, no tiny unusable fragments.
3. subjectFidelity — clearly depicts the planned subject; anatomy is correct (extra/missing limbs, fingers, eyes = blocker); no melted or merged objects.
4. audienceFit — complexity matches ${who} (${FIT[audience]}).
5. overall — weighted judgement; cap at 5 if any score is <= 3.
${characterBlock}
HARD BLOCKERS (verdict "rejected", overall <= 4): any text/letters/watermark; a page border/frame; stray straight lines along a side or the bottom that are not part of the scene (they look like the edge of a sheet of paper or a book spine); anatomy errors; the artwork cut off at an edge; mostly empty page; a recognizable copyrighted character or brand logo.
${seniorsBlock}
Return strict JSON:
{
  "verdict": "approved" | "borderline" | "rejected",
  "scores": { "lineQuality": n, "colorability": n, "subjectFidelity": n, "audienceFit": n, "overall": n${opts.character ? ', "characterConsistency": n' : ""} },
  "reasons": { "strengths": [..1-3], "concerns": [..0-3], "blockers": [..0-4] },
  "suggestedImprovements": [2-4 concrete instructions for regenerating this page]
}

Thresholds: overall >= ${v.approval_threshold} approved; >= ${v.borderline_threshold} borderline; else rejected.
Be strict about real defects — a buyer leaves a 1-star review for a single broken page — but never invent one: a blocker must be something you can point at in the image. Matters of taste or degree are concerns.
`.trim();
}

type RawValidation = Partial<Omit<ValidationResult, "scores">> & { scores?: Partial<ValidationResult["scores"]> };

/** Coerces model output; the verdict is re-derived from overall + configured thresholds. */
export function normalizeValidation(raw: RawValidation, modelName: string): ValidationResult {
  const cfg = getConfig().validator;
  const scores: ValidationResult["scores"] = {
    lineQuality: clamp(raw.scores?.lineQuality),
    colorability: clamp(raw.scores?.colorability),
    subjectFidelity: clamp(raw.scores?.subjectFidelity),
    audienceFit: clamp(raw.scores?.audienceFit),
    overall: clamp(raw.scores?.overall),
    ...(raw.scores?.characterConsistency !== undefined
      ? { characterConsistency: clamp(raw.scores.characterConsistency) }
      : {}),
  };
  const blockers = [...(raw.reasons?.blockers ?? [])];
  // A character that drifted off-sheet is a blocker even if the model forgot to list it.
  if (scores.characterConsistency !== undefined && scores.characterConsistency <= 3) {
    blockers.push("character does not match the character sheet (different-looking dog)");
  }
  // A blocker the model listed always wins, even when its numbers were generous.
  if (blockers.length > 0) scores.overall = Math.min(scores.overall, cfg.borderline_threshold - 0.5);

  let verdict: ValidationResult["verdict"];
  if (scores.overall >= cfg.approval_threshold) verdict = "approved";
  else if (scores.overall >= cfg.borderline_threshold) verdict = "borderline";
  else verdict = "rejected";

  return {
    verdict,
    scores,
    reasons: {
      strengths: raw.reasons?.strengths ?? [],
      concerns: raw.reasons?.concerns ?? [],
      blockers: verdict === "rejected" ? blockers : [],
    },
    suggestedImprovements: raw.suggestedImprovements ?? [],
    evaluatedAt: new Date().toISOString(),
    model: modelName,
  };
}

/** Deterministic pre-check: rejects without spending a vision call. null = passes. */
export function inkCheck(coverage: number): ValidationResult | null {
  const cfg = getConfig().validator;
  let blocker: string | null = null;
  let hint = "";
  if (coverage < cfg.min_ink_coverage) {
    blocker = `page nearly empty (${(coverage * 100).toFixed(1)}% ink)`;
    hint = "fill most of the page with the illustration and a simple background";
  } else if (coverage > cfg.max_ink_coverage) {
    blocker = `too much solid black (${(coverage * 100).toFixed(1)}% ink)`;
    hint = "use outlines only — no solid black fills, no dark backgrounds, no shading";
  }
  return blocker ? deterministicReject(blocker, hint, "ink-coverage") : null;
}

/** Deterministic pre-check: a border drawn around the whole page. null = passes. */
export function frameCheck(coverage: number): ValidationResult | null {
  if (coverage < getConfig().validator.max_frame_coverage) return null;
  return deterministicReject(
    "page border/frame drawn around the whole illustration",
    "no border, no frame, no box around the page — let the artwork end openly on white",
    "frame-check"
  );
}

function deterministicReject(blocker: string, hint: string, model: string): ValidationResult {
  return {
    verdict: "rejected",
    scores: { lineQuality: 1, colorability: 1, subjectFidelity: 1, audienceFit: 1, overall: 1 },
    reasons: { strengths: [], concerns: [], blockers: [blocker] },
    suggestedImprovements: [hint],
    evaluatedAt: new Date().toISOString(),
    model,
  };
}

function clamp(v: number | undefined): number {
  const n = typeof v === "number" && isFinite(v) ? v : 5;
  return Math.min(10, Math.max(1, n));
}
