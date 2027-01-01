import type { PaperType, TrimSize } from "./kdp-specs.js";

// "bold-easy" = adults/seniors who want big simple shapes and thick lines (relaxing, low-vision friendly).
export const AUDIENCES = ["kids", "adults", "bold-easy"] as const;
export type Audience = (typeof AUDIENCES)[number];

export function parseAudience(v: string | undefined): Audience | undefined {
  if (v === undefined) return undefined;
  if (!(AUDIENCES as readonly string[]).includes(v)) throw new Error(`--audience debe ser ${AUDIENCES.join(" | ")}`);
  return v as Audience;
}

export type PageStatus =
  | "pending-validation" // generated, awaiting the AI validator
  | "pending-review"     // borderline or force-approved — needs a human
  | "approved"           // goes into the interior PDF
  | "rejected";          // dropped (or superseded by a regeneration)

export interface PagePlan {
  index: number;   // 1-based position in the book
  subject: string; // e.g. "a sleepy fox curled up in autumn leaves"
}

export interface BookPlan {
  title: string;
  subtitle: string;
  description: string; // KDP description (simple HTML allowed: <b>, <i>, <br>, <ul><li>)
  keywords: string[];  // KDP allows 7 keyword slots
  categories: string[];
  styleGuide: string;  // one shared art direction so every page looks like the same book
  coverConcept: string;
  pages: PagePlan[];
  /** Unused scenes: replace a slot whose subject keeps failing validation. */
  spareSubjects?: string[];
}

export interface BookSeries {
  name: string;
  volume: number;
}

export interface BookMeta extends BookPlan {
  id: string;
  niche: string;
  audience: Audience;
  author: string;
  trim: TrimSize;
  paper: PaperType;
  bleed: boolean;
  createdAt: string;
  cover?: { raw: string; prompt: string; createdAt: string; check?: CoverCheck };
  /** Niche preset id (lib/presets.ts), when the book was planned from one. */
  preset?: string;
  /** Recurring character sheet id (lib/characters.ts), e.g. "gigi". */
  character?: string;
  series?: BookSeries;
  /** Fixed list price from the preset; listing.json uses it instead of suggesting one. */
  targetPriceUsd?: number;
}

export interface CoverCheck {
  score: number; // 1-10; capped below the borderline threshold when there are blockers
  blockers: string[];
  concerns: string[];
  suggestions: string[];
}

export interface ValidationScores {
  lineQuality: number;     // clean, closed, consistent black outlines
  colorability: number;    // regions big enough to color, no solid fills / gray
  subjectFidelity: number; // depicts the planned subject, no anatomy glitches
  audienceFit: number;     // complexity matches the audience
  overall: number;
  /** Only when the book has a recurring character: same character as the sheet. */
  characterConsistency?: number;
}

export interface ValidationResult {
  verdict: "approved" | "borderline" | "rejected";
  scores: ValidationScores;
  reasons: { strengths: string[]; concerns: string[]; blockers: string[] };
  suggestedImprovements: string[];
  evaluatedAt: string;
  model: string;
}

export interface PageMeta {
  id: string; // "p03", regenerations "p03-r1", "p03-r2"
  bookId: string;
  index: number;
  subject: string;
  prompt: string;
  status: PageStatus;
  createdAt: string;
  files: { raw: string; print: string };
  inkCoverage?: number;
  validation?: ValidationResult;
  regenerationCount?: number;
  parentPageId?: string;
  forceApproved?: boolean;
  /** Borderline page accepted by an unattended run: a human should look at it first. */
  autoAccepted?: boolean;
}
