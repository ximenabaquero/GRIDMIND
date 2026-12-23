"use client";
import { RpgDialog } from "@/app/components/pixel/RpgDialog";
import type { SavedOrder } from "./orderList";
import { useOrderMemory } from "./orderMemory";

/** What the box says while Claude has said nothing today. Written here: it asks nobody. */
export const LOCAL_LINE = "Hoy toca conquistar el tablero.";
export const ALL_DONE_LINE = "Hoy ya conquistaste el tablero.";

export interface FootLine {
  text: string;
  /** It is the tip that came with today's order: only then is it Claude's. */
  byClaude: boolean;
}

/** The line of the dialog box at the foot of the panel. It never asks for anything: the tip
 *  is the one saved with the last order (orderMemory), and only if that order is of today;
 *  otherwise a line of the app's own, which isn't said to be Claude's. */
export function footLine(saved: SavedOrder | null, todayKey: string, allDone: boolean): FootLine {
  const tip = saved?.todayKey === todayKey ? saved.result.tip?.trim() : undefined;
  if (tip) return { text: tip, byClaude: true };
  return { text: allDone ? ALL_DONE_LINE : LOCAL_LINE, byClaude: false };
}

/** The RPG dialog box with one line. Claude's name is on it only for a line of Claude's. */
export function FootDialog({ line }: { line: FootLine }) {
  return (
    <div data-panel-dialog={line.byClaude ? "claude" : "local"} className="flex flex-col items-start">
      {line.byClaude && (
        // The speaker's name, as a tag on the box's frame.
        <p className="pixel-box pixel-box-white font-pixel relative z-10 -mb-2 ml-3 px-2 py-0.5 text-base leading-5 text-accent">
          Claude<span className="sr-only"> dice:</span>
        </p>
      )}
      <RpgDialog className="w-full">
        <span data-order-tip={line.byClaude ? "" : undefined}>{line.text}</span>
      </RpgDialog>
    </div>
  );
}

interface PanelDialogProps {
  todayKey: string;
  /** Today has tasks, all of them checked, and nothing is left from the days before. */
  allDone: boolean;
}

/** The dialog box at the foot of the panel. It only reads the order kept in memory: it
 *  sends nothing and costs nothing. */
export function PanelDialog({ todayKey, allDone }: PanelDialogProps) {
  const saved = useOrderMemory((s) => s.saved);
  return <FootDialog line={footLine(saved, todayKey, allDone)} />;
}
