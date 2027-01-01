import { describe, it, expect } from "vitest";
import type { GenerateContentResult } from "@google/generative-ai";
import { noImageReason } from "../src/lib/gemini.js";

const result = (response: object) => ({ response }) as unknown as GenerateContentResult;

describe("noImageReason", () => {
  it("names a safety block so the subject gets changed instead of retried", () => {
    const msg = noImageReason(result({ candidates: [{ finishReason: "PROHIBITED_CONTENT", content: { parts: [] } }] }));
    expect(msg).toMatch(/PROHIBITED_CONTENT/);
    expect(msg).toMatch(/change the subject/);
  });

  it("names a blocked prompt", () => {
    expect(noImageReason(result({ promptFeedback: { blockReason: "SAFETY" }, candidates: [] }))).toMatch(/prompt blocked \(SAFETY\)/);
  });

  it("quotes the model's text when it answered with words instead of an image", () => {
    const msg = noImageReason(result({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "I can't draw that." }] } }] }));
    expect(msg).toMatch(/text-only response\): I can't draw that\./);
  });
});

describe("withRetry", () => {
  it("retries a passing overload but not a bad request", async () => {
    const { withRetry } = await import("../src/lib/gemini.js");
    let calls = 0;
    await expect(withRetry(async () => { if (++calls < 3) throw Object.assign(new Error("busy"), { status: 503 }); return "ok"; }, [0, 0])).resolves.toBe("ok");
    expect(calls).toBe(3);
    calls = 0;
    await expect(withRetry(async () => { calls++; throw Object.assign(new Error("bad model"), { status: 404 }); }, [0, 0])).rejects.toThrow("bad model");
    expect(calls).toBe(1);
  });
});
