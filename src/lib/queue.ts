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

/** Today's date (YYYY-MM-DD) in Europe/Madrid, whatever the runner's TZ is. */
export function todayInMadrid(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Madrid",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
