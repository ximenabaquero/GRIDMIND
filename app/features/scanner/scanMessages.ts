// The scanner's texts that depend on a number.

/** Status after reading a photo. */
export function foundTasksMessage(count: number): string {
  if (count === 0) return "No se encontraron tareas en esta foto. Prueba con otra más nítida o más cercana.";
  return count === 1 ? "Se encontró 1 tarea." : `Se encontraron ${count} tareas.`;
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
