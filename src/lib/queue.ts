/**
 * Versioned generation queue (queue/books.yaml) for the weekly GitHub Action.
 *
 * One book per run: scheduled runs take the first pending entry whose
 * target_date has arrived; manual runs without overrides take the first
 * pending entry even if its date is in the future (that advances the queue).
 * This module must stay free of env/Gemini imports so selecting the next book
 * (and the "nothing due" green no-op) works without an API key.
 */
import { readFileSync, writeFileSync } from "fs";
import { parseDocument, type Document, type YAMLMap } from "yaml";
import { z } from "zod";

const dateRe = /^\d{4}-\d{2}-\d{2}$/;

export const queueEntrySchema = z.object({
  id: z.string().min(1),
  preset: z.string().min(1),
  theme: z.string().min(1).optional(),
  character: z.string().min(1).optional(),
  series: z.string().min(1).optional(),
  volume: z.number().int().positive().optional(),
  target_date: z.string().regex(dateRe, "target_date debe ser YYYY-MM-DD"),
  status: z.enum(["pending", "generated"]),
  generated_at: z.string().optional(),
  book_id: z.string().optional(),
  assembled: z.boolean().optional(),
});

export type QueueEntry = z.infer<typeof queueEntrySchema>;

const queueFileSchema = z.object({ books: z.array(queueEntrySchema).min(1) });

export function parseQueue(text: string): QueueEntry[] {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) throw new Error(`queue/books.yaml no es YAML válido: ${doc.errors[0]?.message}`);
  const parsed = queueFileSchema.parse(doc.toJS());
  const seen = new Set<string>();
  for (const entry of parsed.books) {
    if (seen.has(entry.id)) throw new Error(`queue/books.yaml: id duplicado "${entry.id}"`);
    seen.add(entry.id);
    if (entry.status === "generated" && !entry.generated_at) {
      throw new Error(`queue/books.yaml: "${entry.id}" está generated sin generated_at`);
    }
  }
  return parsed.books;
}

export function loadQueue(path: string): QueueEntry[] {
  return parseQueue(readFileSync(path, "utf-8"));
}

/**
 * Next book to generate, or undefined when nothing is due.
 * Scheduled: first pending (queue order) with target_date <= today.
 * Manual: first pending regardless of date.
 */
export function selectNext(entries: QueueEntry[], today: string, manual: boolean): QueueEntry | undefined {
  if (!dateRe.test(today)) throw new Error(`today debe ser YYYY-MM-DD, no "${today}"`);
  return entries.find((e) => e.status === "pending" && (manual || e.target_date <= today));
}

/** Pure state transition, for tests and for the runner's in-memory copy. */
export function markGenerated(
  entries: QueueEntry[],
  id: string,
  generatedAt: string,
  bookId: string,
  assembled: boolean
): QueueEntry[] {
  let found = false;
  const next = entries.map((e) => {
    if (e.id !== id) return e;
    found = true;
    return { ...e, status: "generated" as const, generated_at: generatedAt, book_id: bookId, assembled };
  });
  if (!found) throw new Error(`queue: no existe la entrada "${id}"`);
  return next;
}

/**
 * Marks an entry generated in the YAML file on disk, preserving comments and
 * formatting of the rest of the queue (the Action commits only this file).
 */
export function markGeneratedInFile(
  path: string,
  id: string,
  generatedAt: string,
  bookId: string,
  assembled: boolean
): void {
  const doc: Document = parseDocument(readFileSync(path, "utf-8"));
  const books = doc.get("books") as { items?: YAMLMap[] } | undefined;
  const item = books?.items?.find((it) => it.get("id") === id);
  if (!item) throw new Error(`queue: no existe la entrada "${id}" en ${path}`);
  item.set("status", "generated");
  item.set("generated_at", generatedAt);
  item.set("book_id", bookId);
  item.set("assembled", assembled);
  writeFileSync(path, doc.toString());
}

/**
 * Parses the workflow_dispatch `pages` input (INPUT_PAGES env).
 * Empty/undefined = no override (the preset decides). Anything else must be
 * an integer between 1 and 60; invalid values throw before any API spend.
 */
export function parsePagesInput(raw: string | undefined): number | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  if (!/^\d+$/.test(value)) {
    throw new Error(`pages debe ser un entero entre 1 y 60 (p. ej. 5 para una prueba), no "${raw}"`);
  }
  const pages = parseInt(value, 10);
  if (pages < 1 || pages > 60) {
    throw new Error(`pages debe ser un entero entre 1 y 60 (p. ej. 5 para una prueba), no "${raw}"`);
  }
  return pages;
}

export interface RunPlan {
  entry: QueueEntry | undefined;
  /** Ad-hoc run: never marks or commits the queue. */
  adHoc: boolean;
  /** Test run (pages override informed): ad-hoc by definition. */
  testRun: boolean;
  /** Whether a successful generation may mark the queue entry generated. */
  markQueue: boolean;
}

/**
 * Decides what a runner execution does.
 *
 * Safety rule: whenever `pages` is informed the run is ALWAYS an ad-hoc test
 * run — it must never mark a queue entry generated nor commit
 * queue/books.yaml, even when no preset override is given. In that case the
 * next pending entry only lends its preset/theme/series as the test base and
 * stays pending, so the scheduled run still generates the full book.
 * A preset override is likewise ad-hoc. Only a plain queue run marks.
 */
export function planRun(
  entries: QueueEntry[],
  today: string,
  manual: boolean,
  override: QueueEntry | undefined,
  pages: number | undefined
): RunPlan {
  const testRun = pages !== undefined;
  const adHoc = testRun || override !== undefined;
  const entry = override ?? selectNext(entries, today, manual || testRun);
  return { entry, adHoc, testRun, markQueue: !adHoc };
}

/** Today's date (YYYY-MM-DD) in Europe/Madrid, whatever the runner's TZ is. */
export function todayInMadrid(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Madrid",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
