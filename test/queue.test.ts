import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
  loadQueue,
  markGenerated,
  markGeneratedInFile,
  parsePagesInput,
  parseQueue,
  planRun,
  selectNext,
  todayInMadrid,
  type QueueEntry,
} from "../src/lib/queue.js";

const entry = (over: Partial<QueueEntry>): QueueEntry => ({
  id: "a",
  preset: "seniors-large-print-en",
  target_date: "2027-01-04",
  status: "pending",
  ...over,
});

describe("queue selector", () => {
  const queue = [
    entry({ id: "vol-1", target_date: "2027-01-04", status: "generated", generated_at: "2027-01-04T07:00:00Z" }),
    entry({ id: "vol-2", target_date: "2027-01-11" }),
    entry({ id: "easter", target_date: "2027-01-25" }),
  ];

  it("scheduled run takes the first pending whose date arrived", () => {
    expect(selectNext(queue, "2027-01-11", false)?.id).toBe("vol-2");
    expect(selectNext(queue, "2027-02-01", false)?.id).toBe("vol-2"); // queue order, not latest due
  });

  it("scheduled run with nothing due returns undefined (green no-op)", () => {
    expect(selectNext(queue, "2027-01-10", false)).toBeUndefined();
    expect(selectNext([entry({ status: "generated", generated_at: "x" })], "2027-12-31", false)).toBeUndefined();
  });

  it("manual run takes the first pending even if its date is in the future", () => {
    expect(selectNext(queue, "2027-01-05", true)?.id).toBe("vol-2");
  });

  it("rejects a malformed today", () => {
    expect(() => selectNext(queue, "11/01/2027", false)).toThrow();
  });
});

describe("queue parsing and marking", () => {
  it("parses YAML and rejects duplicate ids / generated without date", () => {
    const ok = parseQueue(
      "books:\n  - id: a\n    preset: p\n    target_date: '2027-01-04'\n    status: pending\n"
    );
    expect(ok).toHaveLength(1);
    expect(() =>
      parseQueue(
        "books:\n  - {id: a, preset: p, target_date: '2027-01-04', status: pending}\n  - {id: a, preset: p, target_date: '2027-01-11', status: pending}\n"
      )
    ).toThrow(/duplicado/);
    expect(() =>
      parseQueue("books:\n  - {id: a, preset: p, target_date: '2027-01-04', status: generated}\n")
    ).toThrow(/generated_at/);
  });

  it("markGenerated is pure and stamps date/book/assembled", () => {
    const before = [entry({ id: "a" }), entry({ id: "b" })];
    const after = markGenerated(before, "a", "2027-01-04T07:00:00Z", "book-1", false);
    expect(before[0]?.status).toBe("pending");
    expect(after[0]).toMatchObject({ status: "generated", book_id: "book-1", assembled: false });
    expect(after[1]?.status).toBe("pending");
    expect(() => markGenerated(before, "nope", "x", "y", true)).toThrow();
  });

  it("markGeneratedInFile preserves comments and other entries", () => {
    const dir = mkdtempSync(join(tmpdir(), "queue-test-"));
    const path = join(dir, "books.yaml");
    writeFileSync(
      path,
      "# comentario que debe sobrevivir\nbooks:\n  - id: a\n    preset: p\n    target_date: '2027-01-04'\n    status: pending\n  - id: b\n    preset: p\n    target_date: '2027-01-11'\n    status: pending\n"
    );
    markGeneratedInFile(path, "a", "2027-01-04T07:00:00Z", "book-1", true);
    const text = readFileSync(path, "utf-8");
    expect(text).toContain("# comentario que debe sobrevivir");
    const entries = loadQueue(path);
    expect(entries[0]).toMatchObject({ status: "generated", book_id: "book-1", assembled: true });
    expect(entries[1]?.status).toBe("pending");
  });
});

describe("real queue/books.yaml", () => {
  const entries = loadQueue(join(process.cwd(), "queue", "books.yaml"));

  it("has the 8 Simple Joys volumes plus Easter, in generation order", () => {
    expect(entries).toHaveLength(9);
    expect(entries.map((e) => e.volume ?? "easter")).toEqual([1, 2, 3, "easter", 4, 5, 6, 7, 8]);
    expect(entries.every((e) => e.status === "pending")).toBe(true);
  });

  it("vol 2 and Easter carry Gigi; Easter generates before the Feb 1 send week", () => {
    expect(entries[1]?.character).toBe("gigi");
    const easter = entries.find((e) => e.preset === "kids-easter-en");
    expect(easter?.character).toBe("gigi");
    expect(easter?.target_date).toBe("2027-01-25");
  });

  it("target dates are Mondays, one week apart, starting 2027-01-04", () => {
    const dates = entries.map((e) => e.target_date);
    expect(dates[0]).toBe("2027-01-04");
    for (let i = 1; i < dates.length; i++) {
      const prev = Date.parse(`${dates[i - 1]}T00:00:00Z`);
      const curr = Date.parse(`${dates[i]}T00:00:00Z`);
      expect(curr - prev).toBe(7 * 24 * 3600 * 1000);
    }
  });
});

describe("todayInMadrid", () => {
  it("uses Europe/Madrid, not the runner timezone", () => {
    // 2027-01-03 23:30 UTC is already 2027-01-04 00:30 in Madrid (CET).
    expect(todayInMadrid(new Date("2027-01-03T23:30:00Z"))).toBe("2027-01-04");
    // Summer: 2027-07-01 22:30 UTC is 2027-07-02 00:30 in Madrid (CEST).
    expect(todayInMadrid(new Date("2027-07-01T22:30:00Z"))).toBe("2027-07-02");
  });
});

describe("pages test-run input", () => {
  it("empty means no override; valid integers pass", () => {
    expect(parsePagesInput(undefined)).toBeUndefined();
    expect(parsePagesInput("")).toBeUndefined();
    expect(parsePagesInput("   ")).toBeUndefined();
    expect(parsePagesInput("5")).toBe(5);
    expect(parsePagesInput(" 5 ")).toBe(5);
    expect(parsePagesInput("1")).toBe(1);
    expect(parsePagesInput("60")).toBe(60);
  });

  it("rejects non-integers and out-of-range values before any spend", () => {
    for (const bad of ["abc", "5.5", "-3", "0", "61", "5 diseños", "1e2"]) {
      expect(() => parsePagesInput(bad), bad).toThrow(/entre 1 y 60/);
    }
  });

  it("with pages and no preset, borrows the next pending but never marks the queue", () => {
    const queue = [entry({ id: "vol-1", target_date: "2027-01-04" }), entry({ id: "vol-2", target_date: "2027-01-11" })];
    // Even before vol-1's date and on a scheduled-style call, the test base
    // is the next pending and the queue stays untouched.
    const plan = planRun(queue, "2027-01-01", false, undefined, 5);
    expect(plan.entry?.id).toBe("vol-1");
    expect(plan.testRun).toBe(true);
    expect(plan.adHoc).toBe(true);
    expect(plan.markQueue).toBe(false);
    expect(queue.every((e) => e.status === "pending")).toBe(true);
  });

  it("with pages and a preset override it is still a test run that never marks", () => {
    const override = entry({ id: "manual-x", preset: "kids-easter-en" });
    const plan = planRun([entry({ id: "vol-1" })], "2027-01-01", true, override, 5);
    expect(plan.entry?.id).toBe("manual-x");
    expect(plan.testRun).toBe(true);
    expect(plan.markQueue).toBe(false);
  });

  it("without pages: plain queue run marks, preset override does not", () => {
    const queue = [entry({ id: "vol-1", target_date: "2027-01-04" })];
    const scheduled = planRun(queue, "2027-01-04", false, undefined, undefined);
    expect(scheduled).toMatchObject({ testRun: false, adHoc: false, markQueue: true });
    expect(scheduled.entry?.id).toBe("vol-1");

    const override = entry({ id: "manual-x" });
    const adHoc = planRun(queue, "2027-01-04", true, override, undefined);
    expect(adHoc).toMatchObject({ testRun: false, adHoc: true, markQueue: false });
  });
});
