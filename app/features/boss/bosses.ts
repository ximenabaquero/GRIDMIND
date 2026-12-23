import type { Boss } from "@/app/lib/types";

const BOSSES: Boss[] = [
  { name: "El Procrastinador", emoji: "😴", flavor: "Señor del tiempo perdido" },
  { name: "La Distracción",     emoji: "📱", flavor: "Reina del scroll infinito" },
  { name: "El Agotamiento",     emoji: "🧟", flavor: "Drena tu energía lentamente" },
  { name: "La Pereza",          emoji: "🦥", flavor: "Campeón del mañana lo hago" },
  { name: "El Caos",            emoji: "🌪️", flavor: "Todo a la vez, nada terminado" },
  { name: "La Duda",            emoji: "🌫️", flavor: "¿Para qué hacerlo?" },
  { name: "El Perfeccionismo",  emoji: "🔮", flavor: "Si no es perfecto, no empieza" },
  { name: "El Olvido",          emoji: "🧠", flavor: "¿Cuál era el plan?" },
  { name: "La Comodidad",       emoji: "🛋️", flavor: "El sofá siempre llama más fuerte" },
  { name: "El Miedo",           emoji: "👻", flavor: "¿Y si no puedo?" },
];

export type BossEyes = "sleepy" | "uneven" | "droopy" | "content" | "angry" | "round" | "cyclops" | "hollow" | "wide";
export type BossTint = "violet" | "deep" | "bright";

/** What tells one boss from another: every boss is the same portrait (BossPortrait), with
 *  its own tint. `eyes` belonged to the sprite drawn in code and isn't shown by the tile. */
export interface BossLook {
  eyes: BossEyes;
  tint: BossTint;
  /** Drawn in red. */
  fierce?: boolean;
}

/** In the order of BOSSES. */
const LOOKS: BossLook[] = [
  { eyes: "sleepy", tint: "violet" },
  { eyes: "uneven", tint: "bright" },
  { eyes: "droopy", tint: "deep" },
  { eyes: "content", tint: "violet" },
  { eyes: "angry", tint: "deep", fierce: true },
  { eyes: "round", tint: "bright" },
  { eyes: "cyclops", tint: "violet" },
  { eyes: "hollow", tint: "deep" },
  { eyes: "sleepy", tint: "bright" },
  { eyes: "wide", tint: "violet", fierce: true },
];

function bossIndex(weekId: string): number {
  const weekNum = parseInt(weekId.split("-W")[1]);
  return weekNum % BOSSES.length;
}

export function getBossForWeek(weekId: string): Boss {
  return BOSSES[bossIndex(weekId)];
}

export function getBossLookForWeek(weekId: string): BossLook {
  return LOOKS[bossIndex(weekId)];
}
