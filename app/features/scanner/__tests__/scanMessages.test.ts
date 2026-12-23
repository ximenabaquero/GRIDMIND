import { describe, expect, it } from "vitest";
import { foundTasksMessage } from "@/app/features/scanner/scanMessages";

describe("foundTasksMessage", () => {
  it("says where nothing was found: a photo by default, or a text", () => {
    expect(foundTasksMessage(0)).toMatch(/en esta foto/);
    expect(foundTasksMessage(0, 0, "photo")).toBe(foundTasksMessage(0));
    expect(foundTasksMessage(0, 0, "text")).toMatch(/en este texto.*filtro de nombre/);
  });

  it("counts the tasks and the repeated ones the same way for both sources", () => {
    for (const source of ["photo", "text"] as const) {
      expect(foundTasksMessage(1, 0, source)).toBe("Se encontró 1 tarea.");
      expect(foundTasksMessage(8, 0, source)).toBe("Se encontraron 8 tareas.");
      expect(foundTasksMessage(8, 1, source)).toBe("Se encontraron 8 tareas. 1 ya existe ese día y viene desmarcada.");
      expect(foundTasksMessage(8, 3, source)).toBe("Se encontraron 8 tareas. 3 ya existen y vienen desmarcadas.");
      expect(foundTasksMessage(2, 2, source)).toBe("Se encontraron 2 tareas, pero las 2 ya existen.");
    }
  });
});
