"use client";
import { useRef, useState, type CSSProperties } from "react";
import { Modal } from "@/app/components/Modal";
import { PixelButton } from "@/app/components/pixel/PixelButton";
import { PixelGlyph, PixelIcon } from "@/app/components/pixel/PixelIcon";
import { PixelMeter } from "@/app/components/pixel/PixelMeter";

const TITLE = "Cómo leer el tablero";
/** The color of the examples: the accent, as a track without a color of its own. */
const SAMPLE = "var(--accent)";

/** A square of the grid, as GridCell draws it, at the size of the examples. */
function Gem({ look, today = false, number, children }: { look: string; today?: boolean; number?: string; children?: React.ReactNode }) {
  const style = {
    "--gem": SAMPLE,
    ...(today ? { "--gem-frame": "#FFFFFF" } : null),
    ...(number ? { "--gem-mark": "none" } : null),
  } as CSSProperties;
  return (
    <span aria-hidden="true" className={`relative flex size-9 shrink-0 items-center justify-center ${look}`} style={style}>
      {number && <span className="text-xs leading-none font-bold text-black">{number}</span>}
      {children}
    </span>
  );
}

/** One sign and what it says. */
function Sign({ sample, children }: { sample: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3">
      <span className="flex w-16 shrink-0 justify-center">{sample}</span>
      <span className="min-w-0 text-xs leading-4 text-text-secondary">{children}</span>
    </li>
  );
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h4 className="font-pixel text-base leading-5 text-accent">{title}</h4>
      <ul className="flex flex-col gap-2">{children}</ul>
    </section>
  );
}

const term = "font-pixel text-base leading-4 text-text-primary";

/** The «?» next to the HUD: what the board's signs mean (the squares, a track's row, the
 *  abbreviations of the HUD, the boss's HP). Nothing else said it without a mouse to hover
 *  with. Its modal's state lives here, as in ExportButton: nothing else opens it. */
export function LegendButton() {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-label={TITLE}
        title={TITLE}
        data-legend-button
        className="flex size-6 shrink-0 items-center justify-center text-text-secondary hover:text-accent pointer-coarse:size-10"
      >
        <PixelIcon name="info" />
      </button>

      <Modal open={open} onClose={close} title={TITLE} wide>
        <div data-legend className="flex flex-col gap-4">
          <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
            <Part title="Las casillas">
              <Sign sample={<Gem look="pixel-gem-open" />}>Día por hacer.</Sign>
              <Sign sample={<Gem look="pixel-gem-open" today />}>Marco blanco: es hoy.</Sign>
              <Sign
                sample={
                  <Gem look="pixel-gem-progress">
                    <span className="absolute inset-x-0 bottom-1 flex justify-center gap-0.5">
                      <span className="size-1" style={{ backgroundColor: SAMPLE }} />
                      <span className="size-1 bg-border" />
                      <span className="size-1 bg-border" />
                    </span>
                  </Gem>
                }
              >
                Empezado. Cada puntito es una tarea del día: encendido si ya está hecha.
              </Sign>
              <Sign sample={<Gem look="pixel-gem-done" />}>Día hecho.</Sign>
              <Sign sample={<Gem look="pixel-gem-done" number="45" />}>
                Día hecho con su número: lo que anotaste ese día en la medida del track (por ejemplo, 92 BPM).
              </Sign>
              <Sign sample={<Gem look="pixel-gem-empty" />}>
                Punteada: día de sobra. Tu objetivo de la semana no lo necesita.
              </Sign>
              <Sign sample={<Gem look="pixel-gem-ghost" />}>
                Apagada: día de una semana pasada que se quedó sin hacer.
              </Sign>
              <Sign
                sample={
                  <Gem look="pixel-gem-open">
                    <span className="absolute -top-0.5 -right-0.5 flex size-2 bg-black shadow-[0_0_0_2px_#000000]">
                      <span className="size-full" style={{ backgroundColor: SAMPLE }} />
                    </span>
                  </Gem>
                }
              >
                Punto en la esquina: hay una sesión con el cronómetro en marcha (parpadea) o en pausa.
              </Sign>
            </Part>

            <div className="flex flex-col gap-4">
              <Part title="La fila de un track">
                <Sign sample={<span className={term}>3/5</span>}>Días hechos esta semana, de los que te propusiste.</Sign>
                <Sign
                  sample={
                    <span className={`${term} flex items-center gap-1`}>
                      <PixelGlyph char="🔥" icon="flame" />2
                    </span>
                  }
                >
                  Racha: semanas seguidas cumpliendo el objetivo.
                </Sign>
                <Sign sample={<PixelMeter value={3} max={5} tone="accent" cap={48} />}>
                  Lo que llevas del objetivo de la semana.
                </Sign>
              </Part>

              <Part title="Arriba">
                <Sign sample={<span className={term}>LVL</span>}>Nivel: 1 más los jefes semanales que has derrotado.</Sign>
                <Sign sample={<span className={term}>SEM</span>}>Semana: cuánto llevas hecho del total de casillas que te propusiste.</Sign>
                <Sign sample={<span className={term}>FALTA</span>}>Tracks que todavía te quedan por hacer hoy.</Sign>
                <Sign sample={<span className={term}>PRÁC</span>}>Minutos de práctica de esta semana.</Sign>
                <Sign sample={<span className={`${term} text-danger`}>HP</span>}>
                  La vida del jefe: las casillas que le faltan a tu semana. Cada día que completas le quita un punto.
                </Sign>
              </Part>
            </div>
          </div>

          <p className="text-xs leading-4 text-text-muted">
            Toca una casilla para abrir su día, y el nombre de un track para ver sus tareas de la semana.
          </p>

          <div className="flex justify-end pr-1 pb-1">
            <PixelButton onClick={close}>Entendido</PixelButton>
          </div>
        </div>
      </Modal>
    </>
  );
}
