import { GoogleGenerativeAI, type GenerateContentResult } from "@google/generative-ai";
import { env } from "./env.js";
import { getConfig } from "./config.js";
import { charge } from "./budget.js";

const genAI = new GoogleGenerativeAI(env.GEMINI_API_KEY);
const cfg = getConfig();

// ── Transient failures ────────────────────────────────────────────────────────

const RETRY_DELAYS_MS = [5_000, 20_000, 60_000];
const TEXT_TIMEOUT_MS = 180_000;

/** Overload, rate limit, network drop or timeout: worth waiting for. Bad requests are not. */
export function isTransient(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === "number") return status === 429 || status >= 500;
  const text = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  return /fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|abort|timed? ?out/i.test(text);
}

/** An unattended weekly run must survive a passing 503 instead of losing the book. */
export async function withRetry<T>(call: () => Promise<T>, delays: number[] = RETRY_DELAYS_MS): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await call();
    } catch (err) {
      const delay = delays[i];
      if (delay === undefined || !isTransient(err)) throw err;
      console.log(`  ⏳ Gemini no responde (${err instanceof Error ? err.message.slice(0, 120) : err}); reintento en ${delay / 1000}s`);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}

// ── Text client ───────────────────────────────────────────────────────────────

const textModel = genAI.getGenerativeModel({ model: cfg.gemini.model_text }, { timeout: TEXT_TIMEOUT_MS });

export async function generateText(prompt: string): Promise<string> {
  charge("text");
  const result: GenerateContentResult = await withRetry(() => textModel.generateContent(prompt));
  return result.response.text();
}

/**
 * Calls Gemini in strict JSON mode and parses the response.
 *
 * `responseMimeType: application/json` forces the model to emit a valid JSON
 * literal (no markdown fences, no stray prose). The model still occasionally
 * emits a malformed string (unescaped quotes inside long descriptions), so we
 * retry once before giving up.
 */
export async function generateJSON<T>(prompt: string): Promise<T> {
  charge("text");
  const jsonModel = genAI.getGenerativeModel({
    model: cfg.gemini.model_text,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    generationConfig: { responseMimeType: "application/json" } as any,
  }, { timeout: TEXT_TIMEOUT_MS });

  const attempt = async (): Promise<T> => {
    const result = await withRetry(() => jsonModel.generateContent(prompt));
    const raw = result.response.text();
    const cleaned = raw.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "").trim();
    return JSON.parse(cleaned) as T;
  };

  try {
    return await attempt();
  } catch (err) {
    if (err instanceof SyntaxError) {
      // One retry on JSON parse failure
      return await attempt();
    }
    throw err;
  }
}

// ── Vision client (multimodal, JSON-mode) ────────────────────────────────────

// Vision token bucket — separate from image-generation. Free tier Gemini 1.5
// Pro is 50 RPD / 2 RPM. Stay below the per-minute cap with a 5-slot window.
const VISION_RATE_LIMIT = 5;
const VISION_WINDOW_MS = 60_000;
const visionTimestamps: number[] = [];

async function waitForVisionSlot(): Promise<void> {
  const now = Date.now();
  const cutoff = now - VISION_WINDOW_MS;
  while (visionTimestamps.length > 0 && (visionTimestamps[0] ?? 0) < cutoff) {
    visionTimestamps.shift();
  }
  if (visionTimestamps.length >= VISION_RATE_LIMIT) {
    const oldest = visionTimestamps[0] ?? now;
    const waitMs = VISION_WINDOW_MS - (now - oldest) + 100;
    await new Promise((r) => setTimeout(r, waitMs));
    return waitForVisionSlot();
  }
  visionTimestamps.push(Date.now());
}

/**
 * Sends a base64-encoded image plus a text prompt to a Gemini vision model
 * (default from `validator.vision_model` in config) and parses the response as
 * strict JSON. Used by the page validator agent.
 */
export async function analyzeImage<T>(
  imageBase64: string,
  mimeType: string,
  prompt: string
): Promise<T> {
  charge("vision");
  const visionModelName = cfg.validator.vision_model;
  const visionModel = genAI.getGenerativeModel({
    model: visionModelName,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    generationConfig: { responseMimeType: "application/json", temperature: 0.2 } as any,
  }, { timeout: TEXT_TIMEOUT_MS });

  const attempt = async (): Promise<T> => {
    const result = await withRetry(async () => {
      await waitForVisionSlot();
      return visionModel.generateContent([{ text: prompt }, { inlineData: { data: imageBase64, mimeType } }]);
    });
    const raw = result.response.text();
    const cleaned = raw.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "").trim();
    return JSON.parse(cleaned) as T;
  };

  try {
    return await attempt();
  } catch (err) {
    if (err instanceof SyntaxError) return await attempt();
    throw err;
  }
}

// ── Image client ──────────────────────────────────────────────────────────────

// One configured model for every page, no automatic fallback: regenerations must keep the
// same look as the rest of the book. Only the cover may use another (gemini.model_cover).
// SDK RequestOptions.timeout aborta el fetch subyacente — sin requests colgando.
const IMAGE_TIMEOUT_MS = 240_000;

const imageModel = (model: string) => genAI.getGenerativeModel({ model }, { timeout: IMAGE_TIMEOUT_MS });

// Token bucket: 8 req/min (free tier cap is 10, we stay under)
const IMAGE_RATE_LIMIT = 8;
const WINDOW_MS = 60_000;
const requestTimestamps: number[] = [];

async function waitForImageSlot(): Promise<void> {
  const now = Date.now();
  const cutoff = now - WINDOW_MS;
  while (requestTimestamps.length > 0 && (requestTimestamps[0] ?? 0) < cutoff) {
    requestTimestamps.shift();
  }
  if (requestTimestamps.length >= IMAGE_RATE_LIMIT) {
    const oldest = requestTimestamps[0] ?? now;
    const waitMs = WINDOW_MS - (now - oldest) + 100;
    await new Promise((r) => setTimeout(r, waitMs));
    return waitForImageSlot();
  }
  requestTimestamps.push(Date.now());
}

export interface GeneratedImage {
  base64: string;
  mimeType: string;
  model: string;
}

export interface ImageGenOptions {
  // Gemini imageConfig.aspectRatio, e.g. "1:1", "4:5", "21:9". Sets the NATIVE shape so the
  // page fit does not pad (coloring pages = "3:4"). Omitted → model default (square).
  aspectRatio?: string;
  // Override the configured native resolution ("512" | "1K" | "2K" | "4K").
  imageSize?: string;
  /** Overrides gemini.model_image (the cover may use another model). */
  model?: string;
  /** Budget line this image is charged to. */
  spend?: "image" | "cover";
}

// responseModalities + imageConfig are not yet in the SDK GenerationConfig types.
// imageConfig.imageSize controls native output resolution (Nano Banana 2: 512/1K/2K/4K) —
// real detail from the model, not interpolation; aspectRatio sets the native shape.
function imageRequest(prompt: string, opts?: ImageGenOptions) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const imageConfig: any = { imageSize: opts?.imageSize ?? cfg.gemini.image_size };
  if (opts?.aspectRatio) imageConfig.aspectRatio = opts.aspectRatio;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const generationConfig: any = { responseModalities: ["IMAGE"], imageConfig };
  return {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig,
  };
}

function extractImage(result: GenerateContentResult, model: string): GeneratedImage | null {
  const parts = result.response.candidates?.[0]?.content?.parts ?? [];
  for (const part of parts) {
    if (part.inlineData) {
      return { base64: part.inlineData.data, mimeType: part.inlineData.mimeType, model };
    }
  }
  return null;
}

export async function generateImage(
  prompt: string,
  opts?: ImageGenOptions
): Promise<GeneratedImage> {
  charge(opts?.spend ?? "image");
  const model = opts?.model ?? cfg.gemini.model_image;
  const result = await withRetry(async () => {
    await waitForImageSlot();
    return imageModel(model).generateContent(imageRequest(prompt, opts));
  });
  const img = extractImage(result, model);
  if (img) return img;
  throw new Error(noImageReason(result));
}

/** Why a response carried no image — a safety block is permanent, so retrying the same prompt is wasted spend. */
export function noImageReason(result: GenerateContentResult): string {
  const blocked = result.response.promptFeedback?.blockReason;
  if (blocked) return `No image returned: prompt blocked (${blocked}) — change the subject, retrying will not help`;
  const candidate = result.response.candidates?.[0];
  const finish = candidate?.finishReason;
  const text = (candidate?.content?.parts ?? []).map((p) => p.text ?? "").join(" ").trim().slice(0, 200);
  if (finish && finish !== "STOP") {
    const detail = candidate?.finishMessage ? `: ${candidate.finishMessage}` : "";
    return `No image returned: ${finish}${detail} — change the subject, retrying will not help`;
  }
  return `No image returned (model returned text-only response)${text ? `: ${text}` : ""}`;
}
