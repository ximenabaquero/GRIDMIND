"use client";
import { PixelButton } from "@/app/components/pixel/PixelButton";
import { TrackIcon } from "@/app/components/pixel/TrackIcon";
import { timeLeft, timeLeftLabel, TRASH_HOURS, type TrashedTask } from "@/app/lib/taskTrash";
import type { Track } from "@/app/lib/types";
import { useTrackStore } from "@/app/store/trackStore";
import { dayOf, restoreTrashed, useTaskTrash } from "./trashStore";

/** The deleted tasks that can still be put back, as the trash has them now. */
export function TrashList() {
  const entries = useTaskTrash((s) => s.entries);
  const checkedAt = useTaskTrash((s) => s.checkedAt);
  const restoring = useTaskTrash((s) => s.restoring);
  const tracks = useTrackStore((s) => s.tracks);
  const tracksReady = useTrackStore((s) => s.status === "ready");
  return (
    <TrashListView
      entries={entries}
      checkedAt={checkedAt}
      restoring={restoring}
      tracks={tracks}
      tracksReady={tracksReady}
      onRestore={(id) => void restoreTrashed(id)}
    />
  );
}

interface TrashListViewProps {
  /** Newest first. */
  entries: readonly TrashedTask[];
  /** When they were last looked at (ms): the time each one has left is told from it. */
  checkedAt: number;
  /** The ones being put back, by id. */
  restoring: Readonly<Record<string, true>>;
  tracks: readonly Track[];
  /** False while the tracks are loading: a track that isn't there yet is not gone. */
  tracksReady: boolean;
  onRestore: (id: string) => void;
}

/** What each deleted task said, where it was, how long it has left, and the button that
 *  returns it to its day. */
export function TrashListView({ entries, checkedAt, restoring, tracks, tracksReady, onRestore }: TrashListViewProps) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs leading-4 text-text-secondary">
        Lo que borras se guarda {TRASH_HOURS} horas en este dispositivo. Pasado ese tiempo ya no se puede recuperar.
      </p>
      {entries.length === 0 ? (
        <p data-trash-empty className="pixel-box pixel-box-panel px-3 py-2.5 text-sm leading-snug text-text-secondary">
          No hay tareas borradas.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {entries.map((entry) => {
            const track = tracks.find((t) => t.id === entry.trackId && !t.archivedAt);
            const busy = !!restoring[entry.id];
            // Its track is gone: there is no day to put it back in.
            const lost = !track && tracksReady;
            return (
              <li key={entry.id} data-trash-entry className="pixel-box pixel-box-panel flex flex-wrap items-center gap-x-3 gap-y-2 p-2.5">
                <div className="min-w-[9rem] flex-1">
                  <p className="break-words text-sm leading-snug text-text-primary">{entry.item.text}</p>
                  <p className="mt-1 flex items-start gap-1.5 text-[11px] leading-4 text-text-muted">
                    {track && <TrackIcon track={track} size={16} className="shrink-0" />}
                    <span className="min-w-0 break-words">
                      {track ? track.name : "Su track ya no existe"} · {dayOf(entry)}
                      {entry.item.done ? " · hecha" : ""}
                    </span>
                  </p>
                  <p data-trash-left className="text-[11px] leading-4 text-text-secondary">
                    {timeLeftLabel(timeLeft(entry, checkedAt))}
                  </p>
                </div>
                <PixelButton
                  size="sm"
                  brackets={false}
                  onClick={() => onRestore(entry.id)}
                  disabled={busy || lost}
                  aria-busy={busy}
                  aria-label={`Recuperar «${entry.item.text}»`}
                  className="mr-1 mb-1 ml-auto shrink-0 disabled:cursor-wait"
                >
                  {busy ? "Recuperando…" : "Recuperar"}
                </PixelButton>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
