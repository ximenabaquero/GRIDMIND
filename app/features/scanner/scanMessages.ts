// The scanner's texts that depend on a number.

/** Where the tasks were read from: a photo, or a document's text. */
export type ScanSource = "photo" | "text";

/** Status after reading a photo or a document. `repeated`: how many of them
 *  their day already had, which start left out. */
export function foundTasksMessage(count: number, repeated = 0, source: ScanSource = "photo"): string {
  if (count === 0) {
    return source === "photo"
      ? "No se encontraron tareas en esta foto. Prueba con otra más nítida o más cercana."
      : "No se encontraron tareas en este texto. Revisa que tenga acciones concretas o quita el filtro de nombre.";
  }
  const found = count === 1 ? "Se encontró 1 tarea" : `Se encontraron ${count} tareas`;
  if (repeated === 0) return `${found}.`;
  if (repeated === count) {
    return count === 1 ? `${found}, pero ya existe ese día.` : `${found}, pero las ${count} ya existen.`;
  }
  return repeated === 1
    ? `${found}. 1 ya existe ese día y viene desmarcada.`
    : `${found}. ${repeated} ya existen y vienen desmarcadas.`;
}

/** Every task of the list is repeated and none is included: why there is nothing to add. */
export function nothingNewMessage(count: number): string {
  return count === 1
    ? "Esta tarea ya existe ese día. Márcala si igual quieres agregarla."
    : "Todas ya existen. Marca las que igual quieras agregar.";
}

export function addedTasksMessage(count: number): string {
  return count === 1 ? "Se agregó 1 tarea" : `Se agregaron ${count} tareas`;
}

/** Some days were saved and others weren't. */
export function partialSaveMessage(saved: number, failed: number): string {
  const rest = failed === 1 ? "falta 1, que no se pudo guardar" : `faltan ${failed}, que no se pudieron guardar`;
  return `${addedTasksMessage(saved)}, pero ${rest}. Revisa tu conexión e inténtalo de nuevo.`;
}

/** Pending tasks added to something already done make it not done (cellStatus.ts):
 *  the user should know. Empty when it didn't happen. */
export function reopenedCellsMessage(count: number): string {
  if (count === 0) return "";
  return count === 1
    ? "1 casilla que ya estaba hecha ahora tiene tareas pendientes"
    : `${count} casillas que ya estaban hechas ahora tienen tareas pendientes`;
}
