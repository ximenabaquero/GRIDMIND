"use client";
import { useId, useState } from "react";
import type { Track, TrackConfig } from "@/app/lib/types";
import { useTrackStore } from "@/app/store/trackStore";
import { useUIStore } from "@/app/store/uiStore";
import { toast } from "@/app/store/toastStore";
import { isSingleGrapheme, pickSingleGrapheme } from "@/app/lib/graphemes";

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
  const { addTrack, editTrack, removeTrack } = useTrackStore();
  const { closeModal } = useUIStore();
  const id = useId();

  const [name, setName] = useState(existing?.name ?? "");
  const [preset, setPreset] = useState<TrackTypePreset>(() => presetFromConfig(existing?.config));
  const [color, setColor] = useState(existing?.color ?? PRESET_COLORS[0].hex);
  const [icon, setIcon] = useState(existing?.icon ?? "🎯");
  const [weeklyTarget, setWeeklyTarget] = useState(existing?.weeklyTarget ?? 5);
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

  const buildConfig = (): TrackConfig => {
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

  // The icon must be a single grapheme. The input below always keeps one, but
  // an icon saved before (cut by the old maxLength) may not be.
  const iconValid = isSingleGrapheme(icon);

  const handleSave = async () => {
    if (!name.trim() || !iconValid || busy) return;
    const data = {
      name: name.trim(),
      color,
      icon,
      weeklyTarget,
      config: buildConfig(),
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
    <div className="flex flex-col gap-4">
      {/* Name + Icon */}
      <div className="flex gap-2">
        <div className="relative">
          {/* Shows the icon; the transparent input on top receives the typing. */}
          <span
            aria-hidden="true"
            className={`w-10 h-10 flex items-center justify-center text-xl bg-bg-elevated border rounded-md ${iconValid ? "border-border" : "border-red-400/60"}`}
          >
            {icon}
          </span>
          {/* No maxLength: it counts UTF-16 units and cuts compound emojis
              (🏋️‍♀️, 😵‍💫, flags). Typing or pasting keeps the newest grapheme. */}
          <input
            type="text"
            value={icon}
            onChange={(e) => {
              const next = pickSingleGrapheme(e.target.value, icon);
              if (next) setIcon(next);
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
          className="min-w-0 flex-1 bg-bg-elevated border border-border rounded-md px-3 py-2 text-sm text-text-primary placeholder:text-text-muted outline-none focus:border-white/25 transition-colors"
        />
      </div>

      {/* Quick icon picker */}
      <div>
        <p className="text-xs text-text-muted mb-1.5">Ícono</p>
        {!iconValid && (
          <p className="text-xs text-red-400 mb-1.5">Elige un solo emoji para el ícono.</p>
        )}
        <div className="flex flex-wrap gap-1.5">
          {PRESET_ICONS.map((e) => (
            <button
              key={e}
              onClick={() => setIcon(e)}
              aria-label={`Ícono ${e}`}
              aria-pressed={icon === e}
              className={`text-lg p-1 rounded-md transition-colors ${icon === e ? "bg-white/12" : "hover:bg-white/6"}`}
            >
              {e}
            </button>
          ))}
        </div>
      </div>

      {/* Track type presets */}
      <div>
        <p className="text-xs text-text-muted mb-1.5">Tipo</p>
        <div className="flex flex-col gap-2">
          {(Object.entries(TRACK_PRESETS) as [TrackTypePreset, (typeof TRACK_PRESETS)[TrackTypePreset]][]).map(([key, { name: presetName }]) => (
            <button
              key={key}
              onClick={() => setPreset(key)}
              aria-pressed={preset === key}
              className={`py-2 px-3 rounded-md text-xs font-medium text-left transition-colors ${
                preset === key
                  ? "bg-white/12 text-text-primary"
                  : "bg-white/4 text-text-muted hover:bg-white/8"
              }`}
            >
              {presetName}
            </button>
          ))}
        </div>
      </div>

      {/* Color */}
      <div>
        <p className="text-xs text-text-muted mb-1.5">Color</p>
        <div className="flex gap-2 flex-wrap">
          {PRESET_COLORS.map(({ hex: c, name: colorName }) => (
            <button
              key={c}
              onClick={() => setColor(c)}
              aria-label={`Color ${colorName}`}
              aria-pressed={color === c}
              className="w-7 h-7 rounded-full transition-transform"
              style={{
                backgroundColor: c,
                transform: color === c ? "scale(1.25)" : "scale(1)",
                outline: color === c ? `2px solid ${c}` : "none",
                outlineOffset: "2px",
              }}
            />
          ))}
        </div>
      </div>

      {/* Weekly target */}
      <div>
        <p className="text-xs text-text-muted mb-1.5">
          Meta semanal:{" "}
          <span className="text-text-primary font-medium">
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
          className="w-full accent-current"
          style={{ accentColor: color }}
        />
      </div>

      {/* Advanced task-based config */}
      {preset === "task-gym" && (
        <div className="flex flex-col gap-3 bg-white/4 p-3 rounded-md">
          <p className="text-xs text-text-muted font-medium">Lista de tareas</p>
          
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={mustHaveItems}
              onChange={(e) => setMustHaveItems(e.target.checked)}
              className="w-4 h-4"
            />
            <span className="text-xs text-text-muted">Exigir al menos una tarea</span>
          </label>

          <p className="text-xs text-text-muted font-medium">Reflexión al terminar</p>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={includeRating}
              onChange={(e) => setIncludeRating(e.target.checked)}
              className="w-4 h-4"
            />
            <span className="text-xs text-text-muted">Preguntar «¿Cómo te fue?»</span>
          </label>

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={includeNotes}
              onChange={(e) => setIncludeNotes(e.target.checked)}
              className="w-4 h-4"
            />
            <span className="text-xs text-text-muted">Permitir notas</span>
          </label>
        </div>
      )}

      {/* Advanced session-based config */}
      {preset === "session-guitar" && (
        <div className="flex flex-col gap-3 bg-white/4 p-3 rounded-md">
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-min`} className="text-xs text-text-muted">Sesión mínima (minutos)</label>
            <input
              id={`${id}-min`}
              type="number"
              value={minDurationMinutes}
              min={1}
              max={120}
              onChange={(e) => setMinDurationMinutes(Number(e.target.value))}
              className="bg-bg-elevated border border-border rounded-md px-3 py-2 text-sm text-text-primary outline-none focus:border-white/20"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-metric`} className="text-xs text-text-muted">Etiqueta de métrica (ej. BPM, páginas, km)</label>
            <input
              id={`${id}-metric`}
              type="text"
              value={metricLabel}
              onChange={(e) => setMetricLabel(e.target.value)}
              placeholder="BPM…"
              className="bg-bg-elevated border border-border rounded-md px-3 py-2 text-sm text-text-primary placeholder:text-text-muted outline-none focus:border-white/20"
            />
          </div>
        </div>
      )}

      {/* Actions. They wrap: with a long track name, the archive question takes its own row. */}
      <div className="flex flex-wrap gap-2 pt-1">
        <button
          onClick={handleSave}
          disabled={!name.trim() || !iconValid || busy}
          className="flex-1 py-2.5 rounded-md text-sm font-semibold text-white transition-opacity disabled:opacity-40"
          style={{ backgroundColor: color }}
        >
          {existing ? "Guardar cambios" : "Agregar track"}
        </button>
        {existing && (
          confirmDelete ? (
            <div className="flex items-center gap-2 flex-1">
              <span className="text-xs text-text-muted flex-1">¿Archivar «{existing.name}»?</span>
              <button
                onClick={handleDelete}
                disabled={busy}
                className="px-3 py-2 rounded-md text-sm font-medium bg-red-500/15 hover:bg-red-500/25 text-red-400 transition-colors disabled:opacity-40"
              >
                Sí
              </button>
              <button
                onClick={() => setConfirmDelete(false)}
                disabled={busy}
                className="px-3 py-2 rounded-md text-sm font-medium bg-white/5 hover:bg-white/10 text-text-muted transition-colors disabled:opacity-40"
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button
              onClick={() => setConfirmDelete(true)}
              disabled={busy}
              className="px-4 py-2.5 rounded-md text-sm font-medium bg-red-500/10 hover:bg-red-500/20 text-red-400 transition-colors disabled:opacity-40"
            >
              Archivar
            </button>
          )
        )}
      </div>
    </div>
  );
}
