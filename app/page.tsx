"use client";
import { useEffect, useState } from "react";
import { useUIStore } from "@/app/store/uiStore";
import { startRepeatSync } from "@/app/store/repeatSync";
import { ExportButton } from "@/app/features/export/ExportButton";
import { TrashButton } from "@/app/features/task-trash/TrashButton";
import { WeeklyGrid } from "@/app/features/grid/WeeklyGrid";
import { Dashboard, HudStats } from "@/app/features/dashboard/Dashboard";
import { GymCard } from "@/app/features/gym/GymCard";
import { CalendarMonth } from "@/app/features/calendar/CalendarMonth";
import { ModalController } from "@/app/components/ModalController";
import { GridMindLogo } from "@/app/components/pixel/GridMindLogo";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";

type View = "grid" | "calendar";

const VIEWS: { id: View; label: string }[] = [
  { id: "grid", label: "Grilla" },
  { id: "calendar", label: "Calendario" },
];

export default function Home() {
  const { openAddTrackModal, openScanTasksModal } = useUIStore();
  const [view, setView] = useState<View>("grid");

  // The tasks "en bucle": each day gets its own, in the grid and in the calendar.
  useEffect(() => startRepeatSync(), []);

  // The view toggle, as a menu: the cursor marks the view shown. Each view draws it at the
  // start of its own header row, next to its dates, so the grid starts one row higher.
  const viewSwitch = (
    <div role="group" aria-label="Vista" data-view-switch className="flex items-center gap-3 pr-1 pb-1">
      {VIEWS.map(({ id, label }) => (
        <button
          key={id}
          onClick={() => setView(id)}
          aria-pressed={view === id}
          className={`pixel-btn pixel-btn-sm ${view === id ? "pixel-btn-selected" : "pixel-btn-quiet"}`}
        >
          <PixelIcon name="arrowRight" className={view === id ? "text-accent" : "invisible"} />
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <div className="min-h-screen bg-bg-base">
      {/* With the side panel (TodayPanel) the page is wider from `lg` up: the header runs
          over both columns, so its HUD fits in one line. */}
      <div className="max-w-3xl mx-auto px-3 sm:px-4 py-6 flex flex-col gap-6 lg:has-[[data-side-panel]]:max-w-[1132px]">

        {/* Header: logo and HUD. Below `md` the HUD's parts are laid out as items of the header. */}
        <header className="flex flex-wrap items-center gap-x-4 gap-y-3 pt-2">
          <div className="mr-auto">
            <h1>
              <GridMindLogo />
            </h1>
            {/* On the tagline's line, and only while there is a deleted task to recover: there
                it takes no room from the header's row, whatever the HUD says. */}
            <div className="mt-1 flex items-center gap-2.5">
              <p className="text-xs uppercase tracking-[0.12em] text-text-secondary">conquista el tablero</p>
              <TrashButton />
            </div>
          </div>
          <div className="contents md:flex md:min-w-0 md:flex-1 md:flex-wrap md:items-center md:justify-end md:gap-x-3 md:gap-y-2">
            <div className="flex items-center gap-3 pr-1 max-[519px]:w-full md:gap-2">
              <ExportButton />
              <button
                onClick={openScanTasksModal}
                aria-label="Escanear tareas desde foto, Word o texto"
                title="Escanear tareas desde foto, Word o texto"
                className="pixel-btn pixel-btn-quiet max-md:w-10 max-md:px-0 md:px-2 md:pixel-brackets"
              >
                <PixelIcon name="camera" />
                <span aria-hidden="true" className="max-md:hidden">Escáner</span>
              </button>
              <button onClick={openAddTrackModal} className="pixel-btn pixel-btn-primary pixel-brackets max-[519px]:flex-1 md:px-2">
                <PixelIcon name="plus" />
                Agregar track
              </button>
            </div>
            <HudStats />
          </div>
        </header>

        {/* Everything under the header. From `lg` up the side panel places itself at the right
            of this block, which leaves it 364px: its 340 and a gap of 24. */}
        <div className="relative flex flex-col gap-6 lg:has-[[data-side-panel]]:pr-[364px]">

        {/* The weekly boss */}
        <Dashboard />

        {/* Active view. The week at the gym (when the gym tracker shares this project) goes
            with the grid's side panel: in its column from `lg` up, under the grid below that. */}
        <section aria-label={view === "grid" ? "Grilla semanal" : "Calendario mensual"}>
          {view === "grid" ? (
            <WeeklyGrid viewSwitch={viewSwitch} aside={<GymCard />} />
          ) : (
            <CalendarMonth viewSwitch={viewSwitch} />
          )}
        </section>

        {/* The calendar has no side panel: there the gym goes under it. */}
        {view === "calendar" && <GymCard />}

        </div>
      </div>

      {/* Global modal controller */}
      <ModalController />
    </div>
  );
}
