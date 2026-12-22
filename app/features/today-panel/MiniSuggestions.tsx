"use client";
import { useId } from "react";
import type { Cell } from "@/app/lib/types";
import { useUIStore } from "@/app/store/uiStore";
import { rescheduleTasks } from "./panelActions";
import { cellOn, gridDayOf } from "./panelTasks";
import { desktopCardClass, moveButtonClass, sectionTitleClass } from "./panelStyles";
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
    <div data-panel-part="suggestions" className={`flex flex-col gap-2 ${desktopCardClass}`}>
      <h2 className={`flex items-center justify-between gap-2 ${sectionTitleClass}`}>
        Sugerencias
        <span className="text-[11px] font-normal normal-case tracking-normal">Sin IA</span>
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
              className="flex items-center gap-2 rounded-lg border-l-2 bg-white/3 py-1.5 pl-2 pr-1.5"
              style={{ borderLeftColor: suggestion.track.color }}
            >
              <p id={textId} className="min-w-0 flex-1 break-words text-xs leading-snug text-text-secondary">
                <span aria-hidden="true">{words.icon} </span>
                <span className="font-semibold text-text-primary">{words.lead}</span>: {words.text}
              </p>
              <button
                type="button"
                onClick={() => act(suggestion)}
                disabled={busy}
                aria-busy={busy}
                aria-describedby={textId}
                className={`disabled:cursor-wait disabled:opacity-50 ${moveButtonClass}`}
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
