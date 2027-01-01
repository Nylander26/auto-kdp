import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BookMeta, CoverCheck, PageMeta, PageStatus } from "../src/lib/types.js";

const store = vi.hoisted(() => ({ book: undefined as unknown, pages: new Map<string, unknown>() }));
vi.mock("../src/generator/index.js", () => ({ generateBook: vi.fn() }));
vi.mock("../src/generator/page.js", () => ({ generatePage: vi.fn(), generateCover: vi.fn() }));
vi.mock("../src/validator/index.js", () => ({ validateBook: vi.fn() }));
vi.mock("../src/lib/gemini.js", () => ({ analyzeImage: vi.fn() }));
vi.mock("../src/lib/book-store.js", async (original) => ({
  ...(await original<typeof import("../src/lib/book-store.js")>()),
  readBook: () => store.book,
  writeBook: (b: unknown) => void (store.book = b),
  listPages: () => [...store.pages.values()],
  writePage: (p: { id: string }) => void store.pages.set(p.id, p),
}));

const { completeBook } = await import("../src/validator/complete.js");
const { generateCheckedCover, normalizeCoverCheck } = await import("../src/validator/cover.js");
const { BudgetExceededError } = await import("../src/lib/budget.js");

const book = () => store.book as BookMeta;
const put = (index: number, status: PageStatus, regenerationCount = 0) => {
  const id = `p0${index}-r${regenerationCount}`;
  store.pages.set(id, { id, bookId: "b", index, subject: "s", status, regenerationCount, files: {} });
};
const status = (id: string) => (store.pages.get(id) as PageMeta).status;
const cover = { raw: "a", prompt: "", createdAt: "" };

beforeEach(() => {
  store.pages.clear();
  store.book = {
    id: "b",
    cover,
    pages: [{ index: 1, subject: "one" }, { index: 2, subject: "two" }],
    spareSubjects: ["spare A"],
  };
});

describe("completeBook", () => {
  it("accepts borderline pages with a flag and replaces a scene that keeps failing", async () => {
    const redraw = vi.fn(async (_b: BookMeta, plan: { index: number }) => put(plan.index, "approved", 3));
    const r = await completeBook("b", {
      generate: async () => {
        if (store.pages.size === 0) { put(1, "pending-review"); put(2, "rejected", 2); }
      },
      validate: async () => {},
      redraw,
    });
    expect(r).toEqual({ autoAccepted: 1, replaced: 1 });
    expect(status("p01-r0")).toBe("approved");
    expect(redraw).toHaveBeenCalledTimes(1);
    expect(book().pages[1]?.subject).toBe("spare A");
    expect(book().spareSubjects).toEqual([]);
  });

  it("never approves a rejected page when the spares run out", async () => {
    const r = await completeBook("b", {
      generate: async () => { if (store.pages.size === 0) { put(1, "approved"); put(2, "rejected", 2); } },
      validate: async () => {},
      redraw: async () => put(2, "rejected", 3),
    });
    expect(r.replaced).toBe(1);
    expect(status("p02-r3")).toBe("rejected");
  });

  it("a budget stop keeps the work and reports it instead of throwing", async () => {
    const r = await completeBook("b", {
      generate: async () => put(1, "pending-review"),
      validate: async () => { throw new BudgetExceededError("vision", 6.1, 6, 6); },
      redraw: async () => {},
    });
    expect(r.budgetStop).toMatch(/Techo de presupuesto/);
    expect(status("p01-r0")).toBe("approved");
  });
});

describe("generateCheckedCover", () => {
  const check = (score: number): CoverCheck => ({ score, blockers: [], concerns: [], suggestions: ["more color"] });

  it("redraws with hints and keeps the best attempt", async () => {
    const scores = [6.5, 5];
    let n = 0;
    const draw = vi.fn(async (b: BookMeta, _hints: string[]) => ({ ...b, cover: { ...cover, raw: `raw-${++n}` } }));
    const r = await generateCheckedCover(book(), { draw, check: async () => check(scores[n - 1] ?? 0) });
    expect(draw).toHaveBeenCalledTimes(2);
    expect(draw.mock.calls[1]?.[1]).toEqual(["more color"]);
    expect(r.cover?.raw).toBe("raw-1");
  });

  it("keeps the drawn cover when the check itself fails", async () => {
    const r = await generateCheckedCover(book(), { draw: async (b) => ({ ...b, cover }), check: async () => { throw new Error("503"); } });
    expect(r.cover?.raw).toBe("a");
  });

  it("a blocker caps the score below the borderline threshold", () => {
    expect(normalizeCoverCheck({ score: 9, blockers: ["text"] }).score).toBeLessThan(5.5);
  });
});
