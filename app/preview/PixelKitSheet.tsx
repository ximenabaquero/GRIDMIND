"use client";
import type { CSSProperties, ReactNode } from "react";
import { GridMindLogo, PixelHeart } from "@/app/components/pixel/GridMindLogo";
import { PixelBox } from "@/app/components/pixel/PixelBox";
import { PixelButton, type PixelButtonVariant } from "@/app/components/pixel/PixelButton";
import { PixelCheck } from "@/app/components/pixel/PixelCheck";
import { PixelEmoji } from "@/app/components/pixel/PixelEmoji";
import { PixelIcon, type PixelIconName } from "@/app/components/pixel/PixelIcon";
import { PixelLoader } from "@/app/components/pixel/PixelLoader";
import { PixelMeter } from "@/app/components/pixel/PixelMeter";
import { RpgDialog } from "@/app/components/pixel/RpgDialog";
import { PixelTile, type PixelTileName } from "@/app/components/pixel/PixelTile";
import { TrackIcon } from "@/app/components/pixel/TrackIcon";
import { BossPortrait, type BossPortraitState } from "@/app/features/boss/BossPortrait";
import type { BossLook } from "@/app/features/boss/bosses";

const VARIANTS: PixelButtonVariant[] = ["primary", "secondary", "quiet", "danger", "ghost"];

// A button's hover and pressed looks, held still for the sheet.
const HOVER = { "--btn-fill": "var(--btn-hover-fill)", "--btn-ink": "var(--btn-hover-ink)" } as CSSProperties;
const PRESSED: CSSProperties = { transform: "translate(2px, 2px)", boxShadow: "2px 2px 0 0 var(--btn-shadow)" };

const ICONS: PixelIconName[] = [
  "close", "check", "plus", "camera", "pencil", "page", "arrowDown", "arrowRight",
  "star", "sparkle", "bang", "pause", "play", "tilde",
];

const LOOKS: BossLook[] = [
  { eyes: "sleepy", tint: "violet" },
  { eyes: "uneven", tint: "bright" },
  { eyes: "droopy", tint: "deep" },
  { eyes: "content", tint: "violet" },
  { eyes: "angry", tint: "deep", fierce: true },
  { eyes: "round", tint: "bright" },
  { eyes: "cyclops", tint: "violet" },
  { eyes: "hollow", tint: "deep" },
  { eyes: "wide", tint: "violet", fierce: true },
];
const TILES: PixelTileName[] = ["dumbbell", "book", "star", "camera", "calendar", "ghost"];
const STATES: BossPortraitState[] = ["idle", "wounded", "defeated", "escaped", "hidden"];

const EMOJIS = ["🎸", "💪", "💼", "📚", "🏃", "🧘", "🏋️", "🌱"];
// Track icons to compare on their frame: the ones the form offers, then ones that are dark
// as the system draws them.
const TRACK_ICONS = [
  "🎸", "💪", "📚", "🏃", "🎨", "🎯", "📖", "🧘", "💻", "🎵", "🏋️", "🌱",
  "🗣️", "🎹", "💼", "🎮", "📱", "🎧", "🎬", "🎻", "🎤", "🖤", "🎩", "♟️",
  "🕶️", "🐈‍⬛", "🎱", "🌑", "🏴", "🕷️", "🎓", "🛏️", "🐧", "🐼", "⚽", "📝",
  "✏️", "🧠", "🦇", "📺", "🧹", "🔧", "⚙️", "💤", "🌙", "☕", "🚗", "🧑🏿",
];
const GEM_SIZES = ["size-9", "size-10"];

function Block({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <div data-testid={`kit-${id}`} className="flex flex-col gap-3">
      <h3 className="font-pixel text-base leading-5 text-accent">{title}</h3>
      {children}
    </div>
  );
}

/** Dev-only: every shared piece of the pixel theme, to look at and screenshot. */
export function PixelKitSheet() {
  return (
    <section data-testid="pixel-kit" className="flex flex-col gap-8">
      <h2 className="font-pixel text-2xl leading-7">Pixel kit</h2>

      <Block id="type" title="Type">
        <GridMindLogo />
        <span className="pixel-logo font-pixel font-bold text-[2rem] leading-8">GridMind bold</span>
        <p data-testid="kit-glyphs" className="font-pixel text-base leading-5">
          ÁÉÍÓÚÜÑ áéíóúüñ ¿? ¡! 0123456789 – · … « » % + / ( ) : *
        </p>
        <p className="font-pixel text-2xl leading-7">Conquista el tablero 24</p>
        <p className="text-sm">Texto de tarea en monospace: «Leer cap. 6 y 7 de cálculo» → 0O 1lI</p>
        <p className="text-xs text-text-secondary">Secundario · <span className="text-text-muted">apagado</span></p>
      </Block>

      <Block id="boxes" title="Boxes">
        <div className="flex flex-wrap items-start gap-4">
          <PixelBox className="px-2 py-1 text-sm">pixel-border</PixelBox>
          <PixelBox tone="duo" className="px-2 py-1 text-sm">pixel-border-duo</PixelBox>
          <PixelBox tone="lavender" className="px-2 py-1 text-sm">pixel-border-lavender</PixelBox>
        </div>
        <div className="flex flex-wrap items-start gap-4">
          <div className="pixel-box px-3 py-2 text-sm">pixel-box</div>
          <div className="pixel-box pixel-box-white px-3 py-2 text-sm">white</div>
          <div className="pixel-box pixel-box-lavender px-3 py-2 text-sm">lavender</div>
          <div className="pixel-box pixel-box-violet pixel-box-panel px-3 py-2 text-sm">violet + panel</div>
          <div className="pixel-box pixel-box-danger px-3 py-2 text-sm">danger</div>
        </div>
      </Block>

      <Block id="buttons" title="Buttons: normal / hover / pressed / disabled">
        <div className="grid grid-cols-[repeat(2,max-content)] items-center gap-x-5 gap-y-4 sm:grid-cols-[repeat(4,max-content)]">
          {VARIANTS.map((variant) => (
            <div key={variant} className="contents">
              <PixelButton variant={variant}>{variant}</PixelButton>
              <PixelButton variant={variant} style={HOVER}>{variant}</PixelButton>
              <PixelButton variant={variant} style={PRESSED}>{variant}</PixelButton>
              <PixelButton variant={variant} disabled>{variant}</PixelButton>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <PixelButton size="sm">Small</PixelButton>
          <PixelButton size="sm" variant="quiet" brackets={false}>No brackets</PixelButton>
          <PixelButton variant="primary"><PixelIcon name="plus" />Agregar track</PixelButton>
          <PixelButton className="pixel-btn-selected" brackets={false}><PixelIcon name="arrowRight" className="text-accent" />Selected</PixelButton>
          <PixelButton data-testid="kit-focus">Focus me</PixelButton>
          <PixelButton wrap className="w-56">Wrap: a label in two lines</PixelButton>
        </div>
      </Block>

      <Block id="checks" title="Checkbox">
        <div className="flex flex-wrap items-center gap-5 text-sm">
          <span className="flex items-center gap-2"><PixelCheck checked={false} /> Pendiente</span>
          <span className="flex items-center gap-2"><PixelCheck checked /> <span className="pixel-strike text-text-muted">Hecha</span></span>
          <span className="flex items-center gap-2"><PixelCheck checked color="#10B981" /> Con color</span>
          <label className="flex items-center gap-2"><input type="checkbox" className="pixel-checkbox" /> Nativo</label>
          <label className="flex items-center gap-2"><input type="checkbox" defaultChecked className="pixel-checkbox" /> Nativo marcado</label>
        </div>
      </Block>

      <Block id="dialog" title="RPG dialog">
        <RpgDialog>Hoy toca conquistar el tablero.</RpgDialog>
        <RpgDialog arrow={false}>
          Un consejo más largo, que ocupa varias líneas en un teléfono, para ver cómo se parte el texto dentro del cuadro.
        </RpgDialog>
      </Block>

      <Block id="gems" title="Gems: optional / empty / in progress / done / left undone">
        {GEM_SIZES.map((size) => (
          <div key={size} className="flex flex-wrap items-center gap-3 *:shrink-0">
            <span className={`pixel-gem-empty ${size}`} />
            <span className={`pixel-gem-open ${size}`} />
            <span className={`pixel-gem-progress ${size}`} />
            <span className={`pixel-gem-done ${size}`} />
            <span className={`pixel-gem-ghost ${size}`} />
            <span className={`pixel-gem-progress ${size}`} style={{ "--gem": "#10B981" } as CSSProperties} />
            <span className={`pixel-gem-done ${size}`} style={{ "--gem": "#3B82F6" } as CSSProperties} />
            <span className={`pixel-gem-ghost ${size}`} style={{ "--gem": "#10B981" } as CSSProperties} />
            <span className="text-xs text-text-muted">{size === "size-9" ? "36px" : "40px"}</span>
          </div>
        ))}
      </Block>

      <Block id="emoji" title="Track icons: emoji / 16px grid ×1 / ×2 / 12px grid ×2 / TrackIcon 32 and 16">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          {EMOJIS.map((emoji) => (
            <span key={emoji} className="flex items-center gap-2">
              <span className="text-base leading-none">{emoji}</span>
              <PixelEmoji emoji={emoji} />
              <PixelEmoji emoji={emoji} scale={2} />
              <PixelEmoji emoji={emoji} grid={12} scale={2} />
              <TrackIcon emoji={emoji} />
              <TrackIcon emoji={emoji} size={16} />
            </span>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {TILES.map((name) => (
            <span key={name} className="flex items-end gap-2">
              <PixelTile name={name} />
              <PixelTile name={name} size={64} />
            </span>
          ))}
        </div>
      </Block>

      <Block id="track-icons" title="Track icons on their frame: emoji / 32 / 16">
        <div className="flex flex-wrap gap-x-4 gap-y-3">
          {TRACK_ICONS.map((emoji) => (
            <span key={emoji} className="flex w-[84px] items-center gap-2">
              <span className="w-5 text-base leading-none">{emoji}</span>
              <TrackIcon emoji={emoji} />
              <TrackIcon emoji={emoji} size={16} />
            </span>
          ))}
        </div>
      </Block>

      <Block id="meters" title="Meter">
        <div className="flex flex-col gap-2">
          {[
            [17, 17], [12, 17], [1, 17], [0, 17], [5, 7], [20, 30], [29, 30], [1, 60], [45, 60],
          ].map(([value, max]) => (
            <div key={`${value}/${max}`} className="flex items-center gap-3">
              <span className="font-pixel w-24 text-base leading-5 tabular-nums">
                <span className="text-danger">HP </span>
                {value}/{max}
              </span>
              <PixelMeter value={value} max={max} cap={248} />
            </div>
          ))}
          <PixelMeter value={3} max={5} tone="accent" />
        </div>
      </Block>

      <Block id="boss" title="Boss portrait: one tile, its tints, five states">
        <div className="flex flex-wrap gap-3">
          {LOOKS.map((look) => (
            <BossPortrait key={`${look.eyes}-${look.tint}`} look={look} />
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {STATES.map((state) => (
            <BossPortrait key={state} look={LOOKS[2]} state={state} />
          ))}
          <BossPortrait look={LOOKS[4]} size={128} />
        </div>
      </Block>

      <Block id="icons" title="Icons">
        <div className="flex flex-wrap items-center gap-4">
          {ICONS.map((name) => (
            <PixelIcon key={name} name={name} />
          ))}
          <PixelHeart />
          <PixelHeart scale={4} />
          <span className="text-accent"><PixelLoader /></span>
        </div>
      </Block>

      <Block id="fields" title="Fields">
        <div className="flex max-w-sm flex-col gap-3">
          <input type="text" placeholder="Añadir tarea para hoy..." aria-label="Campo de texto" className="pixel-input px-3 py-2" />
          <input type="text" defaultValue="Con error" aria-invalid="true" aria-label="Campo con error" className="pixel-input px-3 py-2" />
          <select aria-label="Lista" className="pixel-input pixel-select py-2 pl-2">
            <option>🎸 Guitarra</option>
            <option>💪 Gym</option>
          </select>
          <input type="range" min={1} max={7} defaultValue={4} aria-label="Rango" className="pixel-range w-full" />
        </div>
      </Block>
    </section>
  );
}
