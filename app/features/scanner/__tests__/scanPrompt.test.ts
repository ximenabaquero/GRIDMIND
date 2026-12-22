import { describe, expect, it } from "vitest";
import type { ScanPayload } from "@/app/features/scanner/scanPayload";
import { buildGeminiRequest } from "@/app/features/scanner/scanPrompt";

const payload: ScanPayload = {
  imageBase64: "aGVsbG8=",
  mimeType: "image/jpeg",
  tracks: [
    { id: "guitar", name: "Guitar", kind: "session-based" },
    { id: "uni", name: 'Uni "2"', kind: "task-based" },
  ],
  todayLocal: "2026-12-30",
  weekdayLocal: "miércoles",
};

describe("buildGeminiRequest", () => {
  const request = buildGeminiRequest(payload);
  const [picture, prompt] = request.contents[0].parts;

  it("sends the picture and asks for JSON that can only use the tracks received", () => {
    expect(picture).toEqual({ inlineData: { mimeType: "image/jpeg", data: "aGVsbG8=" } });
    expect(request.generationConfig.responseMimeType).toBe("application/json");
    const { properties, required } = request.generationConfig.responseSchema.properties.tasks.items;
    expect(properties.trackId.enum).toEqual(["guitar", "uni"]);
    expect(required).toEqual(["text", "trackId", "date", "done"]);
  });

  it("gives today, the days around it with their weekday (across New Year) and the default track", () => {
    const text = "text" in prompt ? prompt.text : "";
    expect(text).toContain("Hoy es miércoles 2026-12-30.");
    expect(text).toContain("miércoles 2026-12-23");
    expect(text).toContain("jueves 2026-12-31\nviernes 2027-01-01");
    expect(text).toContain("miércoles 2027-01-13");
    expect(text).toContain(JSON.stringify(payload.tracks));
    expect(text).toContain('Track por defecto: "uni"');
  });
});
