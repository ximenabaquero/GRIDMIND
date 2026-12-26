"use client";
import { useEffect, useState } from "react";
import { useUIStore } from "@/app/store/uiStore";
import { useTrackStore } from "@/app/store/trackStore";
import { startRepeatSync } from "@/app/store/repeatSync";
import { startGymSync } from "@/app/features/gym/gymSync";
import { ExportButton } from "@/app/features/export/ExportButton";
import { TrashButton } from "@/app/features/task-trash/TrashButton";
import { WeeklyGrid } from "@/app/features/grid/WeeklyGrid";
import { useStreaks } from "@/app/features/grid/useStreaks";
import { Dashboard, HudStats } from "@/app/features/dashboard/Dashboard";
import { GymCard } from "@/app/features/gym/GymCard";
import { CalendarMonth } from "@/app/features/calendar/CalendarMonth";
import { LegendButton } from "@/app/features/legend/LegendButton";
import { TodayPanel } from "@/app/features/today-panel/TodayPanel";
import { usePanelMemory } from "@/app/features/today-panel/panelActions";
import { ModalController } from "@/app/components/ModalController";
import { GridMindLogo } from "@/app/components/pixel/GridMindLogo";
import { PixelIcon, type PixelIconName } from "@/app/components/pixel/PixelIcon";

type View = "grid" | "calendar";
/** What the tabs of a phone show: the panel by itself, or one of the views. */
type Tab = "today" | View;

const VIEWS: { id: View; label: string }[] = [
  { id: "grid", label: "Grilla" },
  { id: "calendar", label: "Calendario" },
];

const TABS: { id: Tab; label: string; icon: PixelIconName }[] = [
  { id: "today", label: "Hoy", icon: "star" },
  { id: "grid", label: "Tablero", icon: "grid" },
  { id: "calendar", label: "Calendario", icon: "calendar" },
];

export default function Home() {
  const { openAddTrackModal, openScanTasksModal } = useUIStore();
  const tracks = useTrackStore((s) => s.tracks);
  const tracksStatus = useTrackStore((s) => s.status);
  const [view, setView] = useState<View>("grid");
  // Read here, once for the page: the grid's rows and the panel's suggestions use them,
  // and the panel stays while the view changes.
  const streaks = useStreaks(tracks);
  const panelOpen = usePanelMemory((s) => s.open);

  // The tasks "en bucle": each day gets its own, in the grid and in the calendar.
  useEffect(() => startRepeatSync(), []);
  // A workout completed in the gym tracker marks the day of the gym's track.
  useEffect(() => startGymSync(), []);

  // Below `lg` the panel has no column of its own. There the page has three tabs at the foot
  // of the screen, and the panel unfolded IS the first one: it is shown by itself, so it
  // never pushes the grid off the screen. Without tracks there is no panel, so no tabs.
  const hasTabs = tracks.length > 0 || tracksStatus === "idle" || tracksStatus === "loading";
  const tab: Tab = hasTabs && panelOpen ? "today" : view;
  const goTo = (next: Tab) => {
    usePanelMemory.setState({ open: next === "today" });
    if (next !== "today") setView(next);
    window.scrollTo({ top: 0 });
  };

  // The view toggle, as a menu: the cursor marks the view shown. Each view draws it at the
  // start of its own header row, next to its dates, so the grid starts one row higher.
  // Where the tabs are, they do its job.
  const viewSwitch = (
    <div
      role="group"
      aria-label="Vista"
      data-view-switch
      className={`flex items-center gap-3 pr-1 pb-1 ${hasTabs ? "max-lg:hidden" : ""}`}
    >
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
      {/* With the side panel (TodayPanel) the page is wider from `lg` up, and tighter: there
          the boss goes in the header's row, so the grid starts higher in a short window.
          `group/page` lets the header know (`group-has-[[data-side-panel]]/page`). */}
      <div
        className={`group/page mx-auto flex max-w-3xl flex-col gap-6 px-3 py-6 sm:px-4 lg:has-[[data-side-panel]]:max-w-[1132px] lg:has-[[data-side-panel]]:gap-4 lg:has-[[data-side-panel]]:py-4 ${
          hasTabs ? "max-lg:pb-24" : ""
        }`}
      >

        {/* Header: logo, the weekly boss and the HUD. Below `md` the HUD's parts are laid out
            as items of the header; the boss takes a line of its own until the page is wide. */}
        <header className="flex flex-wrap items-center gap-x-4 gap-y-3 pt-2 lg:group-has-[[data-side-panel]]/page:flex-nowrap lg:group-has-[[data-side-panel]]/page:pt-0">
          <div className="mr-auto lg:group-has-[[data-side-panel]]/page:mr-0">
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
          <div className="contents md:flex md:min-w-0 md:flex-1 md:flex-wrap md:items-center md:justify-end md:gap-x-3 md:gap-y-2 lg:group-has-[[data-side-panel]]/page:order-last lg:group-has-[[data-side-panel]]/page:flex-none lg:group-has-[[data-side-panel]]/page:flex-col lg:group-has-[[data-side-panel]]/page:flex-nowrap lg:group-has-[[data-side-panel]]/page:items-end">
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
            {/* The HUD and, next to what it abbreviates, the «?» that explains the signs. */}
            <div className="flex w-full items-center gap-2 md:w-auto">
              <HudStats />
              <LegendButton />
            </div>
          </div>
          {/* The weekly boss: after the HUD, on its own line, until the page is wide; then
              between the logo and the buttons. */}
          <div className="mt-3 w-full min-w-0 lg:group-has-[[data-side-panel]]/page:mt-0 lg:group-has-[[data-side-panel]]/page:w-auto lg:group-has-[[data-side-panel]]/page:flex-1">
            <Dashboard />
          </div>
        </header>

        {/* Everything under the header. From `lg` up the side panel places itself at the right
            of this block, which leaves it 364px: its 340 and a gap of 24. Below `lg` the panel
            and what comes with it are items of this column: the panel first, the gym last. */}
        <div className="relative flex flex-col gap-4 lg:has-[[data-side-panel]]:pr-[364px]">

          {/* Today's tasks and the ones left from past days, with the week at the gym (when
              the gym tracker shares this project). It is here, and not in a view, so it goes
              with both: the page keeps its width, and the panel what it has read. Its tasks
              are dragged to the grid's rows, while the grid is the view. */}
          <TodayPanel streaks={streaks} extra={<GymCard />} dragTip={view === "grid"} />

          {/* Active view. On the «Hoy» tab the panel is shown without it. */}
          <section
            aria-label={view === "grid" ? "Grilla semanal" : "Calendario mensual"}
            className={tab === "today" ? "max-lg:hidden" : undefined}
          >
            {view === "grid" ? (
              <WeeklyGrid viewSwitch={viewSwitch} streaks={streaks} />
            ) : (
              <CalendarMonth viewSwitch={viewSwitch} />
            )}
          </section>

        </div>
      </div>

      {/* The tabs of a phone or a tablet: Hoy, the board, the calendar. Under the modals. */}
      {hasTabs && (
        <nav
          aria-label="Secciones"
          data-tabs
          className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-border bg-bg-base pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          <ul className="mx-auto grid max-w-3xl grid-cols-3">
            {TABS.map(({ id, label, icon }) => (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => goTo(id)}
                  aria-current={tab === id ? "page" : undefined}
                  className={`font-pixel flex min-h-14 w-full flex-col items-center justify-center gap-1 border-t-4 text-base leading-5 ${
                    tab === id ? "border-accent text-accent" : "border-transparent text-text-secondary"
                  }`}
                >
                  <PixelIcon name={icon} />
                  {label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      )}

      {/* Global modal controller */}
      <ModalController />
    </div>
  );
}
