"use client";
import { useId, useRef, useState, type ChangeEvent, type CSSProperties } from "react";
import type { Track, TrackConfig } from "@/app/lib/types";
import { useTrackStore } from "@/app/store/trackStore";
import { useUIStore } from "@/app/store/uiStore";
import { useGymStore } from "@/app/store/gymStore";
import { toast } from "@/app/store/toastStore";
import { isSingleGrapheme, pickSingleGrapheme } from "@/app/lib/graphemes";
import { keepRepeats } from "@/app/lib/repeats";
import { gymTracksOf, withGymLink } from "@/app/lib/gymTrack";
import { MAX_ZOOM, MIN_ZOOM, imageOf, withImage } from "@/app/lib/trackImage";
import { PictureError, UNREADABLE, iconFrom, readPicture } from "./pickImage";
import { TrackIcon } from "@/app/components/pixel/TrackIcon";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";
import { withAiAssist } from "@/app/lib/aiAssist";
import { AiAssistFields, aiDraftOf } from "@/app/features/ai-start/AiAssistFields";
import { ModalFooter } from "@/app/components/Modal";

const PRESET_COLORS = [
  { hex: "#8B5CF6", name: "morado" },
  { hex: "#3B82F6", name: "azul" },
  { hex: "#10B981", name: "verde" },
  { hex: "#F59E0B", name: "ámbar" },
  { hex: "#EF4444", name: "rojo" },
  { hex: "#EC4899", name: "rosa" },
  { hex: "#06B6D4", name: "cian" },
  { hex: "#F97316", name: "naranja" },
];

/** A checkbox with its text: tall enough to tap on a touch screen. */
const checkLabelClass = "flex items-center gap-2 cursor-pointer pointer-coarse:min-h-10";

const PRESET_ICONS = ["🎸", "💪", "📚", "🏃", "🎨", "🎯", "📖", "🧘", "💻", "🎵", "🏋️", "🌱"];

type TrackTypePreset = "task-simple" | "task-gym" | "session-guitar";

const TRACK_PRESETS: Record<TrackTypePreset, { name: string; config: TrackConfig }> = {
  "task-simple": {
    name: "Lista simple",
    config: {
      kind: "task-based",
      reflectionLevel: "none",
      reflectionFields: {},
      taskMode: { mustHaveItems: false },
    },
  },
  "task-gym": {
    name: "Sesión de rutina",
    config: {
      kind: "task-based",
      reflectionLevel: "optional",
      reflectionFields: { hasRating: true, hasNotes: true },
      taskMode: { mustHaveItems: true },
    },
  },
  "session-guitar": {
    name: "Sesión con cronómetro",
    config: {
      kind: "session-based",
      reflectionLevel: "optional",
      reflectionFields: { hasRating: true, hasMetric: true, metricLabel: "BPM" },
      sessionMode: { hasTimer: true, minDuration: 300 },
    },
  },
};

/** Maps a saved config back to the preset it was built from, so editing a
 *  track doesn't silently turn it into a "Lista simple". */
function presetFromConfig(config?: TrackConfig): TrackTypePreset {
  if (!config) return "task-simple";
  // Legacy configs may still say kind "practice" (see ActivityModal).
  const kind: string = config.kind;
  if (kind === "session-based" || kind === "practice") return "session-guitar";
  if (config.taskMode?.mustHaveItems || config.reflectionLevel !== "none") return "task-gym";
  return "task-simple";
}

interface TrackFormProps {
  existing?: Track;
}

export function TrackForm({ existing }: TrackFormProps) {
  const { tracks, addTrack, editTrack, removeTrack } = useTrackStore();
  const { closeModal } = useUIStore();
  const id = useId();

  const [name, setName] = useState(existing?.name ?? "");
  const [preset, setPreset] = useState<TrackTypePreset>(() => presetFromConfig(existing?.config));
  const [color, setColor] = useState(existing?.color ?? PRESET_COLORS[0].hex);
  const [icon, setIcon] = useState(existing?.icon ?? "🎯");
  // The user's own picture as the icon, and whether it is the one chosen (an emoji picked
  // after it takes its place). `picture` is the file just picked, kept to bring it closer:
  // a picture saved before has none, so it is only kept or replaced.
  const [image, setImage] = useState<string | undefined>(() => (existing ? imageOf(existing) : undefined));
  const [imageChosen, setImageChosen] = useState(image !== undefined);
  const [picture, setPicture] = useState<HTMLCanvasElement | null>(null);
  // A picture is being read: saving waits for it. `picks` tells the newest one from an older
  // one that takes longer to read.
  const [reading, setReading] = useState(false);
  const picks = useRef(0);
  const [zoom, setZoom] = useState(MIN_ZOOM);
  const [imageError, setImageError] = useState<string | null>(null);
  const shownImage = imageChosen ? image : undefined;
  const [weeklyTarget, setWeeklyTarget] = useState(existing?.weeklyTarget ?? 5);
  // Whether a workout of the gym tracker marks this track: what the user chose or, until
  // they do, what the name says (app/lib/gymTrack.ts), which may change as it is typed.
  const [followsGym, setFollowsGym] = useState(existing?.config.followsGym);
  const gymConnected = useGymStore((s) => s.status === "ready");
  const draft = {
    id: existing?.id ?? "",
    name,
    config: withGymLink(existing?.config ?? TRACK_PRESETS[preset].config, followsGym),
  };
  const marksGym = gymTracksOf([...tracks.filter((t) => t.id !== existing?.id), draft]).includes(draft);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // A request in flight: the actions are disabled so a double click doesn't
  // send it twice. On error the form stays open, with what was typed.
  const [busy, setBusy] = useState(false);

  // Advanced config for session-based
  const [minDurationMinutes, setMinDurationMinutes] = useState(
    existing?.config.kind === "session-based" && existing.config.sessionMode?.minDuration
      ? Math.floor(existing.config.sessionMode.minDuration / 60)
      : 5
  );
  const [metricLabel, setMetricLabel] = useState(
    existing?.config.kind === "session-based" && existing.config.reflectionFields.hasMetric
      ? existing.config.reflectionFields.metricLabel ?? ""
      : "BPM"
  );
  // Initial values of the two fields above (they show defaults the saved
  // config may not have), to tell what the user actually changed when editing.
  const [initialMinDurationMinutes] = useState(minDurationMinutes);
  const [initialMetricLabel] = useState(metricLabel);

  // Advanced config for task-based
  const [mustHaveItems, setMustHaveItems] = useState(
    existing?.config.kind === "task-based" ? existing.config.taskMode?.mustHaveItems ?? false : false
  );
  const [includeRating, setIncludeRating] = useState(
    existing?.config.reflectionFields.hasRating ?? false
  );
  const [includeNotes, setIncludeNotes] = useState(
    existing?.config.reflectionFields.hasNotes ?? false
  );

  // Help with AI for its tasks ("Empezar con IA"), and what the track is for: it goes in
  // the prompts.
  const [ai, setAi] = useState(() => aiDraftOf(existing));

  const buildTypeConfig = (): TrackConfig => {
    // Editing without switching type: start from the saved config and only
    // layer the form's fields on top, so whatever the form doesn't expose
    // (hasNotes, hasRating, hasMetric, reflectionLevel, timer, minimum…)
    // survives. A new track, or a type switch, starts from the preset.
    const editingSameType = !!existing && presetFromConfig(existing.config) === preset;
    const baseConfig: TrackConfig =
      existing && editingSameType ? existing.config : TRACK_PRESETS[preset].config;

    if (preset === "task-gym") {
      return {
        ...baseConfig,
        reflectionFields: {
          ...baseConfig.reflectionFields,
          hasRating: includeRating,
          hasNotes: includeNotes,
        },
        taskMode: { ...baseConfig.taskMode, mustHaveItems },
      };
    }

    if (preset === "session-guitar") {
      const minDurationChanged = !editingSameType || minDurationMinutes !== initialMinDurationMinutes;
      const metricLabelChanged = !editingSameType || metricLabel !== initialMetricLabel;
      return {
        ...baseConfig,
        reflectionFields: {
          ...baseConfig.reflectionFields,
          ...(metricLabelChanged ? { metricLabel } : {}),
        },
        sessionMode: {
          hasTimer: true,
          ...baseConfig.sessionMode,
          ...(minDurationChanged ? { minDuration: minDurationMinutes * 60 } : {}),
        },
      };
    }

    return { ...baseConfig };
  };

  // The help with AI is for the tasks of a track: one of sessions has none to start.
  const buildConfig = (): TrackConfig =>
    preset === "session-guitar" ? buildTypeConfig() : withAiAssist(buildTypeConfig(), ai.on, ai);

  // The icon must be a single grapheme. The input below always keeps one, but
  // an icon saved before (cut by the old maxLength) may not be.
  const iconValid = isSingleGrapheme(icon);

  const pickImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Emptied, so that picking the same file again is a change too.
    event.target.value = "";
    if (!file) return;
    const pick = ++picks.current;
    setImageError(null);
    setReading(true);
    try {
      const next = await readPicture(file);
      if (pick !== picks.current) return;
      setImage(iconFrom(next, MIN_ZOOM));
      setPicture(next);
      setZoom(MIN_ZOOM);
      setImageChosen(true);
    } catch (err) {
      // What there was stays as it was.
      if (pick === picks.current) setImageError(err instanceof PictureError ? err.message : UNREADABLE);
    } finally {
      if (pick === picks.current) setReading(false);
    }
  };

  const changeZoom = (next: number) => {
    setZoom(next);
    if (!picture) return;
    try {
      setImage(iconFrom(picture, next));
    } catch (err) {
      setImageError(err instanceof PictureError ? err.message : UNREADABLE);
    }
  };

  const handleSave = async () => {
    if (!name.trim() || !iconValid || busy || reading) return;
    const data = {
      name: name.trim(),
      color,
      icon,
      weeklyTarget,
      // The tasks "en bucle" aren't edited here, and may have changed since the form opened.
      // The picture is the form's: the one chosen, or none when an emoji took its place.
      config: withGymLink(
        withImage(
          keepRepeats(
            buildConfig(),
            useTrackStore.getState().tracks.find((t) => t.id === existing?.id)?.config ?? existing?.config
          ),
          shownImage
        ),
        followsGym
      ),
    };
    setBusy(true);
    try {
      if (existing) {
        await editTrack(existing.id, data);
      } else {
        await addTrack(data);
      }
    } catch (err) {
      console.error(existing ? "[TrackForm] update track failed" : "[TrackForm] create track failed", err);
      toast.error(
        existing
          ? "No se pudieron guardar los cambios del track. Inténtalo de nuevo."
          : "No se pudo crear el track. Inténtalo de nuevo."
      );
      setBusy(false);
      return;
    }
    closeModal();
  };

  const handleDelete = async () => {
    if (!existing || busy) return;
    setBusy(true);
    try {
      await removeTrack(existing.id);
    } catch (err) {
      console.error("[TrackForm] archive track failed", err);
      toast.error("No se pudo archivar el track. Inténtalo de nuevo.");
      setBusy(false);
      return;
    }
    closeModal();
  };

  return (
    // The scroll margin keeps the focused field above the actions, which cover the end of the form.
    <div className="flex flex-col gap-4 **:scroll-mb-24">
      {/* Name + Icon */}
      <div className="flex gap-2">
        <div className="relative shrink-0">
          {/* Shows the icon; the transparent input on top receives the typing. */}
          <span
            aria-hidden="true"
            className="pixel-input size-11 flex items-center justify-center has-[+input:focus-visible]:outline-2 has-[+input:focus-visible]:outline-offset-2 has-[+input:focus-visible]:outline-white"
            style={iconValid ? undefined : { borderColor: "var(--danger)" }}
          >
            {iconValid ? <TrackIcon emoji={icon} image={shownImage} /> : <span className="text-xl">{icon}</span>}
          </span>
          {/* No maxLength: it counts UTF-16 units and cuts compound emojis
              (🏋️‍♀️, 😵‍💫, flags). Typing or pasting keeps the newest grapheme. */}
          <input
            type="text"
            value={icon}
            onChange={(e) => {
              const next = pickSingleGrapheme(e.target.value, icon);
              if (next) {
                setIcon(next);
                setImageChosen(false);
                setImageError(null);
              }
            }}
            aria-label="Ícono (escribe o pega un emoji)"
            aria-invalid={!iconValid}
            className="absolute inset-0 opacity-0 cursor-pointer"
          />
        </div>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nombre del track…"
          aria-label="Nombre del track"
          autoFocus
          className="pixel-input min-w-0 flex-1 px-3 py-2 text-sm"
        />
      </div>

      {/* Quick icon picker */}
      <div>
        <p className="text-xs font-bold text-text-secondary mb-1.5">Ícono</p>
        {!iconValid && (
          <p className="text-xs text-danger mb-1.5">Elige un solo emoji para el ícono.</p>
        )}
        <div className="flex flex-wrap gap-1">
          {PRESET_ICONS.map((e) => (
            <button
              key={e}
              onClick={() => {
                setIcon(e);
                setImageChosen(false);
                setImageError(null);
              }}
              aria-label={`Ícono ${e}`}
              aria-pressed={!imageChosen && icon === e}
              className={`flex size-10 items-center justify-center ${
                !imageChosen && icon === e
                  ? "pixel-box [--box-frame:var(--accent)] [--box-fill:var(--accent-shadow)]"
                  : "hover:bg-dim"
              }`}
            >
              <TrackIcon emoji={e} />
            </button>
          ))}
          {/* The user's own picture, one more to choose from, and where to pick it. */}
          {image && (
            <button
              onClick={() => setImageChosen(true)}
              aria-label="Tu imagen"
              aria-pressed={imageChosen}
              className={`flex size-10 items-center justify-center ${
                imageChosen
                  ? "pixel-box [--box-frame:var(--accent)] [--box-fill:var(--accent-shadow)]"
                  : "hover:bg-dim"
              }`}
            >
              <TrackIcon emoji={icon} image={image} />
            </button>
          )}
          <label className="relative flex h-10 cursor-pointer items-center gap-1.5 px-2 text-xs leading-4 text-text-secondary hover:bg-dim has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-white">
            <PixelIcon name="camera" />
            {image ? "Cambiar imagen" : "Subir imagen"}
            <input
              type="file"
              accept="image/*"
              onChange={pickImage}
              aria-label={image ? "Cambiar imagen" : "Subir imagen"}
              className="sr-only"
            />
          </label>
        </div>
        {imageChosen && picture && (
          <label className="mt-1.5 flex items-center gap-2 text-xs leading-4 text-text-secondary pointer-coarse:min-h-10">
            Acercar
            <input
              type="range"
              min={MIN_ZOOM}
              max={MAX_ZOOM}
              step={0.1}
              value={zoom}
              onChange={(e) => changeZoom(Number(e.target.value))}
              aria-label="Acercar la imagen"
              className="w-40 accent-accent"
            />
          </label>
        )}
        {imageError && (
          <p role="alert" className="mt-1.5 text-xs text-danger">
            {imageError}
          </p>
        )}
      </div>

      {/* Track type presets */}
      <div>
        <p className="text-xs font-bold text-text-secondary mb-1.5">Tipo</p>
        <div className="flex flex-col gap-3 pr-1 pb-1">
          {(Object.entries(TRACK_PRESETS) as [TrackTypePreset, (typeof TRACK_PRESETS)[TrackTypePreset]][]).map(([key, { name: presetName }]) => (
            <button
              key={key}
              onClick={() => setPreset(key)}
              aria-pressed={preset === key}
              className={`pixel-btn justify-start text-left ${
                preset === key ? "pixel-btn-selected" : "pixel-btn-quiet"
              }`}
            >
              <PixelIcon name="arrowRight" className={preset === key ? "text-accent" : "invisible"} />
              {presetName}
            </button>
          ))}
        </div>
      </div>

      {/* Color */}
      <div>
        <p className="text-xs font-bold text-text-secondary mb-1.5">Color</p>
        <div className="flex gap-3 flex-wrap p-1">
          {PRESET_COLORS.map(({ hex: c, name: colorName }) => (
            <button
              key={c}
              onClick={() => setColor(c)}
              aria-label={`Color ${colorName}`}
              aria-pressed={color === c}
              // The chosen one: a white frame around it and a check inside. The focus ring goes outside that frame.
              className={`flex size-7 items-center justify-center text-black pointer-coarse:size-10 focus-visible:outline-offset-[6px]! ${
                color === c ? "shadow-[0_0_0_2px_#000000,0_0_0_4px_#FFFFFF]" : ""
              }`}
              style={{ backgroundColor: c }}
            >
              {color === c && <PixelIcon name="check" />}
            </button>
          ))}
        </div>
      </div>

      {/* Weekly target */}
      <div>
        <p className="text-xs font-bold text-text-secondary mb-1.5">
          Meta semanal:{" "}
          <span className="text-text-primary">
            {weeklyTarget} {weeklyTarget === 1 ? "día" : "días"}
          </span>
        </p>
        <input
          type="range"
          min={1}
          max={7}
          value={weeklyTarget}
          onChange={(e) => setWeeklyTarget(Number(e.target.value))}
          aria-label="Meta semanal"
          aria-valuetext={`${weeklyTarget} ${weeklyTarget === 1 ? "día" : "días"}`}
          className="pixel-range w-full"
          style={{ "--range-color": color } as CSSProperties}
        />
      </div>

      {/* The gym's track. Only once the gym tracker is connected, or to undo that choice. */}
      {(gymConnected || followsGym !== undefined) && (
        <div className="pixel-box pixel-box-panel flex flex-col gap-1 p-3">
          <label className={checkLabelClass}>
            <input
              type="checkbox"
              checked={marksGym}
              onChange={(e) => setFollowsGym(e.target.checked)}
              aria-describedby={`${id}-gym`}
              className="pixel-checkbox"
            />
            <span className="text-xs text-accent-soft">Marcar el día al completar un entreno</span>
          </label>
          <p id={`${id}-gym`} className="text-xs leading-4 text-text-secondary">
            Lo hace tu app de gimnasio. Los días con tareas y los que desmarques se quedan como están.
          </p>
        </div>
      )}

      {/* Advanced task-based config */}
      {preset === "task-gym" && (
        <div className="pixel-box pixel-box-panel flex flex-col gap-2 p-3">
          <p className="text-xs text-text-secondary font-bold">Lista de tareas</p>

          <label className={checkLabelClass}>
            <input
              type="checkbox"
              checked={mustHaveItems}
              onChange={(e) => setMustHaveItems(e.target.checked)}
              className="pixel-checkbox"
            />
            <span className="text-xs text-accent-soft">Exigir al menos una tarea</span>
          </label>

          <p className="text-xs text-text-secondary font-bold">Reflexión al terminar</p>
          <label className={checkLabelClass}>
            <input
              type="checkbox"
              checked={includeRating}
              onChange={(e) => setIncludeRating(e.target.checked)}
              className="pixel-checkbox"
            />
            <span className="text-xs text-accent-soft">Preguntar «¿Cómo te fue?»</span>
          </label>

          <label className={checkLabelClass}>
            <input
              type="checkbox"
              checked={includeNotes}
              onChange={(e) => setIncludeNotes(e.target.checked)}
              className="pixel-checkbox"
            />
            <span className="text-xs text-accent-soft">Permitir notas</span>
          </label>
        </div>
      )}

      {/* Advanced session-based config */}
      {preset === "session-guitar" && (
        <div className="pixel-box pixel-box-panel flex flex-col gap-3 p-3">
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-min`} className="text-xs font-bold text-text-secondary">Sesión mínima (minutos)</label>
            <input
              id={`${id}-min`}
              type="number"
              value={minDurationMinutes}
              min={1}
              max={120}
              onChange={(e) => setMinDurationMinutes(Number(e.target.value))}
              className="pixel-input bg-black! px-3 py-2 text-sm"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-metric`} className="text-xs font-bold text-text-secondary">Etiqueta de métrica (ej. BPM, páginas, km)</label>
            <input
              id={`${id}-metric`}
              type="text"
              value={metricLabel}
              onChange={(e) => setMetricLabel(e.target.value)}
              placeholder="BPM…"
              className="pixel-input bg-black! px-3 py-2 text-sm"
            />
          </div>
        </div>
      )}

      {/* Help with AI. Only for a track with tasks: they are what it helps to start. */}
      {preset !== "session-guitar" && <AiAssistFields value={ai} onChange={setAi} />}

      {/* Actions. They stay at the foot of the modal, under what scrolls when the window is
          short, so the main one is always at hand and no field ends up behind them. They wrap:
          with a long track name, the archive question takes its own row. */}
      <ModalFooter>
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={handleSave}
            disabled={!name.trim() || !iconValid || busy || reading}
            className="pixel-btn pixel-btn-primary pixel-brackets flex-[2_1_auto]"
          >
            {existing ? "Guardar cambios" : "Agregar track"}
          </button>
          {existing && (
            confirmDelete ? (
              <div className="flex flex-wrap items-center gap-3 flex-[1_1_100%]">
                <span className="text-xs text-text-secondary flex-1 min-w-[8rem] break-words">¿Archivar «{existing.name}»?</span>
                <button
                  onClick={handleDelete}
                  disabled={busy}
                  className="pixel-btn pixel-btn-danger pixel-brackets"
                >
                  Sí
                </button>
                <button
                  onClick={() => setConfirmDelete(false)}
                  disabled={busy}
                  className="pixel-btn pixel-btn-quiet pixel-brackets"
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <button
                onClick={() => setConfirmDelete(true)}
                disabled={busy}
                className="pixel-btn pixel-btn-danger pixel-brackets flex-[1_1_auto]"
              >
                Archivar
              </button>
            )
          )}
        </div>
      </ModalFooter>
    </div>
  );
}
