import { describe, expect, it } from "vitest";
import type { ScanPayload } from "@/app/features/scanner/scanPayload";
import { buildClaudeRequest } from "@/app/features/scanner/scanPrompt";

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

describe("buildClaudeRequest", () => {
  const request = buildClaudeRequest(payload, "claude-haiku-4-5-20251001");
  const [picture, prompt] = request.messages[0].content;

  it("sends the picture first, to the model it is given, with the instructions in Spanish", () => {
    expect(request.model).toBe("claude-haiku-4-5-20251001");
    expect(request.max_tokens).toBeGreaterThan(1000);
    expect(request.messages).toHaveLength(1);
    expect(request.messages[0].role).toBe("user");
    expect(picture).toEqual({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "aGVsbG8=" } });
    expect(request.system).toContain("Eres el lector de notas de GridMind");
  });

  it("asks for JSON that can only use the tracks received", () => {
    const { format } = request.output_config;
    expect(format.type).toBe("json_schema");
    expect(format.schema.required).toEqual(["tasks"]);
    expect(format.schema.additionalProperties).toBe(false);
    const { properties, required, additionalProperties } = format.schema.properties.tasks.items;
    expect(properties.trackId.enum).toEqual(["guitar", "uni"]);
    expect(required).toEqual(["text", "trackId", "date", "done"]);
    expect(additionalProperties).toBe(false);
  });

  it("leaves out what some models reject: a forced tool, sampling and a thinking setting", () => {
    for (const key of ["tools", "tool_choice", "temperature", "top_p", "top_k", "thinking"]) {
      expect(request).not.toHaveProperty(key);
    }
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
