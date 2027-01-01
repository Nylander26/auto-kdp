/**
 * Brings a book to 100% approved pages without a human in the loop (weekly Action).
 *
 *  - a page that failed to generate or validate is tried again
 *  - a borderline page (no blockers) is accepted and flagged for the human check
 *  - a slot whose scene keeps being rejected gets one of the plan's spare scenes
 *
 * Whatever is still missing at the end stays missing: a page with a real defect is
 * never accepted just to close the book.
 */
import { generateBook } from "../generator/index.js";
import { generatePage } from "../generator/page.js";
import { BudgetExceededError } from "../lib/budget.js";
import { currentPageBySlot, listPages, readBook, writeBook, writePage } from "../lib/book-store.js";
import { validateBook } from "./index.js";
import type { BookMeta, PageMeta, PagePlan } from "../lib/types.js";

const MAX_ROUNDS = 4;

export interface CompletionSteps {
  generate: (bookId: string) => Promise<unknown>;
  validate: (bookId: string) => Promise<unknown>;
  redraw: (book: BookMeta, plan: PagePlan, parent: PageMeta) => Promise<unknown>;
}

export interface CompletionResult {
  autoAccepted: number;
  replaced: number;
  /** Set when the budget cap stopped the run; the work done so far is kept. */
  budgetStop?: string;
}

const defaultSteps: CompletionSteps = {
  generate: (id) => generateBook(id),
  validate: (id) => validateBook(id),
  redraw: (book, plan, parent) => generatePage(book, plan, { parent, hints: [] }),
};

/** Moves the next spare scene into a slot and saves the book. null = no spares left. */
function takeSpare(bookId: string, index: number): { book: BookMeta; plan: PagePlan } | null {
  const book = readBook(bookId);
  const [subject, ...rest] = book.spareSubjects ?? [];
  if (subject === undefined) return null;
  const plan = { index, subject };
  const updated: BookMeta = {
    ...book,
    pages: book.pages.map((p) => (p.index === index ? plan : p)),
    spareSubjects: rest,
  };
  writeBook(updated);
  return { book: updated, plan };
}

/** Borderline pages have no blockers by construction (normalizeValidation rejects those). */
function acceptBorderline(bookId: string): number {
  let accepted = 0;
  for (const page of currentPageBySlot(listPages(bookId)).values()) {
    if (page.status !== "pending-review") continue;
    writePage({ ...page, status: "approved", autoAccepted: true });
    accepted++;
    console.log(`  ☑️  ${page.id} dudosa aceptada (${page.validation?.scores.overall.toFixed(1) ?? "?"}/10) — marcada para revisar`);
  }
  return accepted;
}

export async function completeBook(bookId: string, steps: CompletionSteps = defaultSteps): Promise<CompletionResult> {
  const result: CompletionResult = { autoAccepted: 0, replaced: 0 };
  try {
    for (let round = 1; round <= MAX_ROUNDS; round++) {
      await steps.generate(bookId);
      await steps.validate(bookId);
      result.autoAccepted += acceptBorderline(bookId);

      const book = readBook(bookId);
      const slots = currentPageBySlot(listPages(bookId));
      const open = book.pages.filter((p) => slots.get(p.index)?.status !== "approved");
      if ((open.length === 0 && book.cover) || round === MAX_ROUNDS) break;

      for (const { index } of open) {
        const page = slots.get(index);
        // The validation call failed, not the page: the next round retries it.
        if (page?.status === "pending-validation") continue;
        // A first failure to generate may be passing; from the second on, change the scene.
        if (!page && round === 1) continue;
        const spare = takeSpare(bookId, index);
        if (!spare) continue;
        result.replaced++;
        console.log(`  🔁 pág. ${index}: escena sustituida → ${spare.plan.subject}`);
        if (!page) continue; // no attempt yet: the next round draws the new scene
        try {
          await steps.redraw(spare.book, spare.plan, page);
        } catch (err) {
          if (err instanceof BudgetExceededError) throw err;
          console.log(`  ✗ pág. ${index}: ${err instanceof Error ? err.message : err}`);
        }
      }
    }
  } catch (err) {
    if (!(err instanceof BudgetExceededError)) throw err;
    result.budgetStop = err.message;
    console.log(`  💸 ${err.message} — se conserva lo generado`);
    result.autoAccepted += acceptBorderline(bookId);
  }
  return result;
}
