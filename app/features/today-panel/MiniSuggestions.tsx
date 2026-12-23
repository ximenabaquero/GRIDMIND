"use client";
import { useId } from "react";
import type { Cell } from "@/app/lib/types";
import { useUIStore } from "@/app/store/uiStore";
import { rescheduleTasks } from "./panelActions";
import { cellOn, gridDayOf } from "./panelTasks";
import { TrackIcon } from "@/app/components/pixel/TrackIcon";
import { sectionTitleClass, smallButtonClass, titleNoteClass } from "./panelStyles";
import { describeSuggestion } from "./suggestions";
import type { Suggestion } from "./suggestions";

interface Props {
  /** As buildSuggestions gives them. Without any, nothing is rendered. */
  suggestions: readonly Suggestion[];
  /** The cells of the panel's weeks, by id. */
  cells: Readonly<Record<string, Cell>>;
  todayKey: string;
  /** The tasks of a suggestion are on their way to their new day (useTaskMoves). */
  rescheduling: boolean;
}

/** One or two things to do next, each with the button that does it. They are worked out
 *  here, in the browser (suggestions.ts): showing them asks nobody and costs nothing. */
export function MiniSuggestions({ suggestions, cells, todayKey, rescheduling }: Props) {
  const id = useId();
  if (suggestions.length === 0) return null;

  const act = (suggestion: Suggestion) => {
    const { track } = suggestion;
    if (suggestion.kind === "reschedule") {
      void rescheduleTasks(suggestion, todayKey, cellOn(cells, track.id, gridDayOf(suggestion.toDate)));
    } else {
      // Today's day of the track, where it is done.
      useUIStore.getState().openActivityModal(track, cellOn(cells, track.id, gridDayOf(todayKey)));
    }
  };

  return (
    <div data-panel-part="suggestions" className="pixel-box pixel-box-violet flex flex-col gap-1.5 p-2">
      <h2 className="flex items-center justify-between gap-2">
        <span className={sectionTitleClass}>Sugerencias</span>
        <span className={titleNoteClass}>Sin IA</span>
      </h2>
      <ul className="flex flex-col gap-1">
        {suggestions.map((suggestion, i) => {
          const words = describeSuggestion(suggestion, todayKey);
          // Its tasks are on their way: it can't be asked for twice.
          const busy = suggestion.kind === "reschedule" && rescheduling;
          const textId = `${id}-${i}`;
          return (
            <li
              key={`${suggestion.kind}-${suggestion.track.id}`}
              data-suggestion={suggestion.kind}
              className="flex items-center gap-2 border-l-4 py-0.5 pl-1.5"
              style={{ borderLeftColor: suggestion.track.color }}
            >
              <p id={textId} className="min-w-0 flex-1 break-words text-xs leading-4 text-text-secondary">
                <span aria-hidden="true">
                  <TrackIcon emoji={words.icon} image={words.image} size={16} />{" "}
                </span>
                <span className="font-bold text-text-primary">{words.lead}</span>: {words.text}
              </p>
              <button
                type="button"
                onClick={() => act(suggestion)}
                disabled={busy}
                aria-busy={busy}
                aria-describedby={textId}
                className={`max-w-[6.5rem] disabled:cursor-wait ${smallButtonClass}`}
              >
                {busy ? "Moviendo…" : words.action}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
