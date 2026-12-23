"use client";
import { useEffect, useCallback, useState } from "react";
import { Reorder, useDragControls } from "framer-motion";
import { useTrackStore } from "@/app/store/trackStore";
import { useGridStore } from "@/app/store/gridStore";
import { useUIStore } from "@/app/store/uiStore";
import { toast } from "@/app/store/toastStore";
import { getWeekId } from "@/app/lib/types";
import { getTodayLocal } from "@/app/lib/today";
import type { Track, Cell } from "@/app/lib/types";
import { TodayPanel } from "@/app/features/today-panel/TodayPanel";
import { dropDraggedTask } from "@/app/features/today-panel/panelActions";
import { PixelButton } from "@/app/components/pixel/PixelButton";
import { PixelGlyph, PixelIcon } from "@/app/components/pixel/PixelIcon";
import { WeekNav } from "./WeekNav";
import { GridRow } from "./GridRow";
import { useStreaks } from "./useStreaks";

const REORDER_ERROR = "No se pudo guardar el nuevo orden de tus tracks.";

function reportReorderError(err: unknown) {
  console.error("[WeeklyGrid] Failed to save track order:", err);
  toast.error(REORDER_ERROR);
}

interface SortableRowProps {
  track: Track;
  cells: (Cell | null)[];
  todayIndex: number;
  streak: number;
  loading: boolean;
  onCellClick: (dayIndex: number, cell: Cell | null) => void;
  onTaskDrop: (dayIndex: number) => void;
  onTrackClick: () => void;
  onDragEnd: () => void;
  isReordering?: boolean;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}

function SortableRow({ track, cells, todayIndex, streak, loading, onCellClick, onTaskDrop, onTrackClick, onDragEnd, isReordering, onMoveUp, onMoveDown }: SortableRowProps) {
  const controls = useDragControls();
  return (
    <Reorder.Item
      value={track}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDragEnd}
      className="list-none"
    >
      <GridRow
        track={track}
        cells={cells}
        todayIndex={todayIndex}
        streak={streak}
        loading={loading}
        onCellClick={onCellClick}
        onTaskDrop={onTaskDrop}
        onTrackClick={onTrackClick}
        onDragHandlePointerDown={(e) => controls.start(e)}
        isReordering={isReordering}
        onMoveUp={onMoveUp}
        onMoveDown={onMoveDown}
      />
    </Reorder.Item>
  );
}

/** Shown instead of the rows when the week failed to load: its cells are unknown, and
 *  empty squares would look like a week with nothing done (and saving a checklist from
 *  one would replace the stored list). Stays up (button busy) while a retry is in
 *  flight. Same look as the Dashboard's TracksLoadError. */
function WeekLoadError({ message, retrying, onRetry }: { message: string; retrying: boolean; onRetry: () => void }) {
  return (
    <div className="pixel-box pixel-box-danger flex flex-wrap items-center gap-3 p-4">
      <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center bg-danger text-black">
        <PixelIcon name="bang" />
      </span>
      <p className="flex-1 min-w-[12rem] text-sm leading-5 text-text-secondary">{message}</p>
      <PixelButton onClick={onRetry} disabled={retrying} className="ml-auto disabled:cursor-wait">
        {retrying ? "Reintentando…" : "Reintentar"}
      </PixelButton>
    </div>
  );
}

interface WeeklyGridProps {
  /** The page's view toggle: it leads the row of the week (WeekNav). */
  viewSwitch?: React.ReactNode;
  /** What goes with the side panel: in its column from `lg` up, under the rows below that
   *  (TodayPanel's `extra`). */
  aside?: React.ReactNode;
}

export function WeeklyGrid({ viewSwitch, aside }: WeeklyGridProps) {
  const { tracks, status: tracksStatus, load, reorder } = useTrackStore();
  const { weekId, cells, loading, loadError, retryWeek, nextWeek, prevWeek, goToWeek, ensureCell } =
    useGridStore();
  const { openActivityModal, openAddTrackModal, openTrackTasksModal } = useUIStore();

  const [orderedTracks, setOrderedTracks] = useState<Track[]>(tracks);
  const [isReordering, setIsReordering] = useState(false);

  const moveTrack = (fromIdx: number, toIdx: number) => {
    const next = [...orderedTracks];
    const [item] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, item);
    setOrderedTracks(next);
    reorder(next.map((t) => t.id)).catch(reportReorderError);
  };

  // Sync when the tracks load, and when a reorder that couldn't be saved is undone
  useEffect(() => { setOrderedTracks(tracks); }, [tracks]);

  // Load tracks on mount. After a failure, reloading is up to the "Reintentar" button
  // (Dashboard), not this effect.
  useEffect(() => {
    if (tracksStatus === "idle") load();
  }, [tracksStatus, load]);

  // Load the displayed week on mount, and only then: the store knows which one it is, so
  // this doesn't depend on weekId (goToWeek already loads the week it opens).
  useEffect(() => {
    retryWeek();
  }, [retryWeek]);

  const todayIndex = useCallback(() => {
    const today = getTodayLocal();
    return weekId === today.weekId ? today.dayIndex : -1; // Mon=0…Sun=6
  }, [weekId]);

  const handleCellClick = useCallback(
    (track: Track, dayIndex: number) => {
      const cell = ensureCell(track.id, dayIndex);
      openActivityModal(track, cell);
    },
    [ensureCell, openActivityModal]
  );

  const handleDragEnd = useCallback(() => {
    reorder(orderedTracks.map((t) => t.id)).catch(reportReorderError);
  }, [orderedTracks, reorder]);

  const todayIdx = todayIndex();
  const streaks = useStreaks(tracks);

  // Overplanning indicator
  const totalCells = orderedTracks.reduce((acc, t) => acc + t.weeklyTarget, 0);
  const overplanning = totalCells > 35;

  return (
    <div className="flex flex-col gap-4">
      {/* Today's tasks and the ones left from past days. It is here, and not in the page,
          because its tasks are dragged to these rows; from `lg` up it places itself in a
          column to the right of the page (see TodayPanel). `aside` goes where it says. */}
      <TodayPanel streaks={streaks} extra={aside} />

      {/* Week header. The Reorder toggle (mobile only; desktop uses drag handles) sits in
          WeekNav's header row so the day labels keep the full width and line up with the cells. */}
      <WeekNav
        weekId={weekId}
        lead={viewSwitch}
        onPrev={prevWeek}
        onNext={nextWeek}
        onToday={() => goToWeek(getWeekId(new Date()))}
        actions={
          orderedTracks.length > 1 && !loadError && (
            // 40px to tap; its frame is the quiet one of the kit, without a shadow.
            <button
              onClick={() => setIsReordering((v) => !v)}
              className={`pixel-btn min-h-10 px-2 [--btn-shadow:transparent] sm:hidden ${
                isReordering ? "pixel-btn-selected" : "pixel-btn-quiet"
              }`}
            >
              {isReordering ? "Listo" : "Reordenar"}
            </button>
          )
        }
      />

      {overplanning && (
        <p className="text-xs leading-4 text-text-secondary">
          <span aria-hidden="true" className="text-danger">* </span>
          Probabilidad de sufrimiento detectada: {totalCells} casillas esta semana.
        </p>
      )}

      {tracks.length === 0 && (tracksStatus === "idle" || tracksStatus === "loading") ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-10 bg-dim animate-pulse sm:h-10" />
          ))}
        </div>
      ) : tracks.length === 0 && tracksStatus === "error" ? (
        // The error notice with "Reintentar" is in the Dashboard, above.
        <div className="pixel-gem-empty py-10 px-4 text-center text-sm text-text-muted">
          Tus tracks aparecerán aquí en cuanto se carguen.
        </div>
      ) : tracks.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
          <p className="text-text-muted text-sm">Aún no tienes tracks. Empieza agregando uno.</p>
          <PixelButton onClick={openAddTrackModal} variant="primary" wrap>
            Agrega tu primer track <PixelGlyph char="→" icon="arrowRight" className="ml-1 inline-block" />
          </PixelButton>
        </div>
      ) : loadError ? (
        <WeekLoadError message={loadError} retrying={loading} onRetry={retryWeek} />
      ) : (
        // While the week loads its squares look empty because they are unknown: nothing in
        // the rows can be opened until then (a checklist saved from a square, or from the
        // track's task list, would replace the stored one). They only dim if it takes a while.
        <Reorder.Group
          axis="y"
          values={orderedTracks}
          onReorder={setOrderedTracks}
          inert={loading}
          aria-busy={loading}
          className={`flex flex-col gap-2 ${loading ? "opacity-50 transition-opacity delay-200" : ""}`}
        >
          {orderedTracks.map((track, idx) => {
            const trackCells: (Cell | null)[] = Array.from({ length: 7 }, (_, i) => {
              const id = `${track.id}_${weekId}_${i}`;
              return cells[id] ?? null;
            });

            return (
              <SortableRow
                key={track.id}
                track={track}
                cells={trackCells}
                todayIndex={todayIdx}
                streak={streaks[track.id] ?? 0}
                loading={loading}
                onCellClick={(dayIndex) => handleCellClick(track, dayIndex)}
                onTaskDrop={(dayIndex) => void dropDraggedTask(track.id, weekId, dayIndex)}
                onTrackClick={() => openTrackTasksModal(track, weekId)}
                onDragEnd={handleDragEnd}
                isReordering={isReordering}
                onMoveUp={idx > 0 ? () => moveTrack(idx, idx - 1) : undefined}
                onMoveDown={idx < orderedTracks.length - 1 ? () => moveTrack(idx, idx + 1) : undefined}
              />
            );
          })}
        </Reorder.Group>
      )}
    </div>
  );
}
