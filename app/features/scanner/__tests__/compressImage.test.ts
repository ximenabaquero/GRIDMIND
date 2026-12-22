import { afterEach, describe, expect, it, vi } from "vitest";
import { compressImage, fitWithin } from "@/app/features/scanner/compressImage";
import { ScanError } from "@/app/features/scanner/scanError";

describe("fitWithin", () => {
  it("shrinks the longest side to the maximum, keeping the proportions, and never enlarges", () => {
    expect(fitWithin(4000, 3000, 1280)).toEqual({ width: 1280, height: 960 });
    expect(fitWithin(3000, 4000, 1280)).toEqual({ width: 960, height: 1280 });
    expect(fitWithin(800, 600, 1280)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(10_000, 1, 1280)).toEqual({ width: 1280, height: 1 });
  });
});

describe("compressImage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("rejects a file that isn't an image with a message for the user", async () => {
    const pdf = new File(["%PDF"], "nota.pdf", { type: "application/pdf" });
    const err = await compressImage(pdf).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ScanError);
    expect((err as ScanError).message).toMatch(/no es una imagen/);
  });

  it("rejects an image that can't be decoded with a message for the user, and frees it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    vi.stubGlobal("Image", class {
      src = "";
      decode = () => Promise.reject(new DOMException("The source image cannot be decoded.", "EncodingError"));
    });
    const broken = new File(["nope"], "rota.jpg", { type: "image/jpeg" });
    const err = await compressImage(broken).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ScanError);
    expect((err as ScanError).message).toMatch(/No se pudo abrir esa imagen/);
    expect(revoke).toHaveBeenCalledOnce();
  });
});
