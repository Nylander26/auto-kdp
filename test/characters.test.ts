import { describe, it, expect } from "vitest";
import { CHARACTERS, getCharacter } from "../src/lib/characters.js";
import { buildCoverPrompt, buildPagePrompt } from "../src/generator/prompts.js";
import { buildPlanPrompt } from "../src/planner/plan.js";
import { buildValidatorPrompt, normalizeValidation } from "../src/validator/criteria.js";
import { buildInteriorSequence } from "../src/assembler/interior.js";
import { getPreset, renderPreset } from "../src/lib/presets.js";

const gigi = getCharacter("gigi")!;

describe("character sheet", () => {
  it("Gigi has photo-closed traits, confirmed short tail, and only minor open TODOs", () => {
    expect(gigi.fixedTraits.length).toBeGreaterThan(3);
    expect(gigi.forbidden.length).toBeGreaterThan(3);
    expect(gigi.fixedTraits.join(" ")).toMatch(/very short, almost nonexistent tail/);
    expect(gigi.forbidden.join(" ")).toMatch(/long, curled or otherwise clearly visible tail/);
    expect(gigi.todos.join(" ")).toMatch(/collar/i);
    expect(gigi.todos.join(" ")).not.toMatch(/tail/i);
    expect(Object.keys(CHARACTERS)).toContain("gigi");
    expect(() => getCharacter("nope")).toThrow();
  });

  it("page and cover prompts inject the sheet; without a character they stay generic", () => {
    const withGigi = buildPagePrompt("Gigi in the garden", "g", "bold-easy", [], { character: gigi });
    expect(withGigi).toMatch(/SAME character on every page/);
    expect(withGigi).toMatch(/very large ears held upright and spread wide/);
    expect(withGigi).toMatch(/silvery-white crown/);
    expect(withGigi).toMatch(/very short, almost nonexistent tail/);
    expect(withGigi).toMatch(/copyrighted characters/);
    const generic = buildPagePrompt("a garden", "g", "bold-easy");
    expect(generic).not.toMatch(/Gigi/);
    expect(buildCoverPrompt("c", "kids", { character: gigi })).toMatch(/exact character/);
    expect(
      buildCoverPrompt("c", "bold-easy", { series: { name: "Simple Joys", volume: 2 } })
    ).toMatch(/volume 2 of the series/);
  });

  it("plan prompt bans medical claims and copyrighted characters, with or without preset", () => {
    const plain = buildPlanPrompt("flowers", "bold-easy", 50, "US");
    expect(plain).toMatch(/No medical or health claims/);
    expect(plain).toMatch(/dementia/);
    const preset = getPreset("kids-easter-en")!;
    const withPreset = buildPlanPrompt("easter", "kids", 40, "US", {
      preset,
      rendered: renderPreset(preset, { characterName: "Gigi" }),
      character: gigi,
    });
    expect(withPreset).toMatch(/kids-easter-en/);
    expect(withPreset).toMatch(/at least 32 of the 40/);
    expect(withPreset).toMatch(/SAME character/);
  });

  it("validator adds characterConsistency + the large-print standard only when relevant", () => {
    const v = buildValidatorPrompt("Gigi in the garden", "g", "bold-easy", { character: gigi });
    expect(v).toMatch(/characterConsistency/);
    expect(v).toMatch(/strand by strand/);
    expect(v).toMatch(/LARGE-PRINT/);
    expect(v).toMatch(/NOT blockers/); // small regions alone must not force a regeneration
    const kids = buildValidatorPrompt("a bunny", "g", "kids");
    expect(kids).not.toMatch(/characterConsistency/);
    expect(kids).not.toMatch(/LARGE-PRINT/);
  });

  it("a drifted character (consistency <= 3) is rejected even with generous scores", () => {
    const scores = { lineQuality: 9, colorability: 9, subjectFidelity: 9, audienceFit: 9, overall: 9, characterConsistency: 2 };
    const r = normalizeValidation({ scores }, "m");
    expect(r.verdict).toBe("rejected");
    expect(r.reasons.blockers.join(" ")).toMatch(/character sheet/);
    const ok = normalizeValidation({ scores: { ...scores, characterConsistency: 9 } }, "m");
    expect(ok.verdict).toBe("approved");
    expect(ok.scores.characterConsistency).toBe(9);
  });

  it("interior sequence inserts Meet Gigi after copyright and keeps art on rectos", () => {
    const seq = buildInteriorSequence(["a", "b"], {
      belongsTo: false,
      singleSided: true,
      meetCharacter: { name: "Gigi", text: gigi.meetText },
    });
    expect(seq[2]?.kind).toBe("meet-character");
    seq.forEach((s, i) => {
      if (s.kind === "art") expect(i % 2).toBe(0);
    });
    const plain = buildInteriorSequence(["a"], { belongsTo: false, singleSided: true });
    expect(plain.some((s) => s.kind === "meet-character")).toBe(false);
  });
});
