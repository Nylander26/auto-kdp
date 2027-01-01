import { describe, it, expect } from "vitest";
import { PRESETS, getPreset, renderPreset } from "../src/lib/presets.js";
import { getCharacter } from "../src/lib/characters.js";
import { buildListing } from "../src/listing/index.js";
import { getConfig } from "../src/lib/config.js";
import type { BookMeta } from "../src/lib/types.js";

const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean));

describe("niche presets", () => {
  it("every preset is 9.99 USD with 7 short keywords, 3 categories, no title words repeated", () => {
    for (const preset of Object.values(PRESETS)) {
      const character = getCharacter(preset.character);
      const rendered = renderPreset(preset, { theme: "Flowers and Gardens", characterName: character?.name });
      expect(preset.priceUsd).toBe(9.99);
      expect(rendered.keywords).toHaveLength(7);
      expect(rendered.categories).toHaveLength(3);
      const titleWords = words(rendered.title);
      for (const kw of rendered.keywords) {
        expect(kw.length).toBeLessThanOrEqual(50);
        for (const w of words(kw)) expect(titleWords.has(w)).toBe(false);
      }
      expect(rendered.title.length + 1 + rendered.subtitle.length).toBeLessThanOrEqual(200);
    }
  });

  it("seniors preset is bold-easy/50 pages; adding Gigi only changes the character metadata", () => {
    const preset = getPreset("seniors-large-print-en");
    expect(preset?.audience).toBe("bold-easy");
    expect(preset?.pages).toBe(50);
    const generic = renderPreset(preset!, { theme: "Flowers and Gardens" });
    expect(generic.title).toBe("Large Print Coloring Book for Seniors: Flowers and Gardens");
    const gigi = renderPreset(preset!, { characterName: "Gigi" });
    expect(gigi.title).toBe("Large Print Coloring Book for Seniors: Gigi the Yorkie");
    expect(gigi.keywords).toContain("yorkshire terrier dog lover gift");
    const titleWords = words(gigi.title);
    for (const kw of gigi.keywords) for (const w of words(kw)) expect(titleWords.has(w)).toBe(false);
  });

  it("kids Easter preset carries Gigi by default, 40 pages at 9.99", () => {
    const preset = getPreset("kids-easter-en");
    expect(preset?.character).toBe("gigi");
    expect(preset?.pages).toBe(40);
    expect(renderPreset(preset!, { characterName: "Gigi" }).title).toContain("Easter Coloring Book for Kids Ages 4-8");
  });

  it("unknown preset throws", () => {
    expect(() => getPreset("nope")).toThrow();
    expect(getPreset(undefined)).toBeUndefined();
  });
});

describe("listing with preset/series/character", () => {
  const book: BookMeta = {
    id: "test",
    niche: "Gigi the Yorkie",
    audience: "bold-easy",
    author: "Hazel Pine",
    trim: "8.5x11",
    paper: "white",
    bleed: false,
    createdAt: "2027-01-01T00:00:00Z",
    title: "Large Print Coloring Book for Seniors: Gigi the Yorkie",
    subtitle: "50 Simple Designs",
    description: "x",
    keywords: [],
    categories: [],
    styleGuide: "g",
    coverConcept: "c",
    pages: [],
    preset: "seniors-large-print-en",
    character: "gigi",
    series: { name: "Simple Joys — Large Print Coloring for Seniors", volume: 2 },
    targetPriceUsd: 9.99,
  };

  it("uses the fixed 9.99 price and carries series + checklist items", () => {
    const listing = buildListing(book, 104, 50, getConfig().pricing);
    expect(listing.pricing.listPriceUsd).toBe(9.99);
    expect(listing.pricing.estimatedRoyaltyUsd).toBeGreaterThan(3);
    expect(listing.details.series).toEqual({ name: book.series!.name, volume: 2 });
    const checklist = listing.checklist.join("\n");
    expect(checklist).toMatch(/claims médicos/);
    expect(checklist).toMatch(/serie/);
    expect(checklist).toMatch(/Author Central/);
    expect(checklist).toMatch(/Meet Gigi/);
    expect(checklist).toMatch(/9\.99/);
  });
});
