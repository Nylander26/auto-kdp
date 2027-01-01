import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { removeStrayLines } from "../src/postprocess/stray-lines.js";

const svgPage = (body: string) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200"><rect width="900" height="1200" fill="#fff"/>${body}</svg>`)).png().toBuffer();
const flower = `<circle cx="450" cy="500" r="200" fill="none" stroke="#000" stroke-width="12"/><path d="M450 700 L450 1000" stroke="#000" stroke-width="12"/>`;
const inkIn = async (image: Buffer, left: number, top: number, width: number, height: number) => {
  const raw = await sharp(image).extract({ left, top, width, height }).grayscale().raw().toBuffer();
  return raw.filter((v) => v < 128).length;
};

describe("removeStrayLines", () => {
  it("erases the sheet-of-paper lines along a side and the bottom", async () => {
    const page = await svgPage(`${flower}<path d="M30 40 L30 1160 L870 1160" fill="none" stroke="#000" stroke-width="5"/>`);
    const r = await removeStrayLines(page);
    expect(r.removed).toBe(1);
    expect(await inkIn(r.image, 0, 0, 60, 1200)).toBe(0);
    expect(await inkIn(r.image, 0, 1120, 900, 80)).toBe(0);
    expect(await inkIn(r.image, 240, 290, 420, 720)).toBe(await inkIn(page, 240, 290, 420, 720));
  });

  it("keeps the artwork: ground lines, clouds and small separate shapes", async () => {
    const page = await svgPage(
      `${flower}<path d="M100 1000 L800 1000" stroke="#000" stroke-width="12"/>` +
        `<ellipse cx="150" cy="120" rx="90" ry="50" fill="none" stroke="#000" stroke-width="10"/><circle cx="800" cy="900" r="30" fill="none" stroke="#000" stroke-width="10"/>`
    );
    expect((await removeStrayLines(page)).removed).toBe(0);
  });
});
