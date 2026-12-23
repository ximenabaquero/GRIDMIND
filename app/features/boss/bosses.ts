import type { Boss } from "@/app/lib/types";
import type { MonsterId } from "./MonsterSprite";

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

/** The creature of each boss, in the order of BOSSES: a clock that never rings, a phone
 *  with a crown, a melted thing, a sloth, a whirlwind, a cloud, a crystal, a brain, a sofa
 *  and a ghost. Their art is in monsterArt.ts. */
const MONSTERS: MonsterId[] = [
  "procrastinador",
  "distraccion",
  "agotamiento",
  "pereza",
  "caos",
  "duda",
  "perfeccionismo",
  "olvido",
  "comodidad",
  "miedo",
];

function bossIndex(weekId: string): number {
  const weekNum = parseInt(weekId.split("-W")[1]);
  return weekNum % BOSSES.length;
}

export function getBossForWeek(weekId: string): Boss {
  return BOSSES[bossIndex(weekId)];
}

export function getMonsterForWeek(weekId: string): MonsterId {
  return MONSTERS[bossIndex(weekId)];
}
