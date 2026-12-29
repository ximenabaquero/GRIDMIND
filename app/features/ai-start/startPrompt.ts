import { formatDayAndMonth, parseDateKey } from "@/app/features/calendar/dateLabels";
import { AI_APPROACHES, minutesOf, type AiApproach } from "@/app/lib/aiAssist";
import { cutText, wholeCharacters } from "@/app/lib/graphemes";

// The prompt of "Empezar con IA": written here, from what the app knows of a task, to be
// taken to an assistant. No model is asked for it, so it costs nothing and is there at once.
// It asks for help to start the task, not for the task done. Only what there is goes in it:
// a field nobody filled leaves no line, and nothing is made up.

/** What the app knows of the task. */
export interface StartPromptTask {
  trackName: string;
  /** What the track says of itself in its form (app/lib/aiAssist.ts). */
  trackGoal?: string;
  trackContext?: string;
  trackInstructions?: string;
  text: string;
  /** The day it is for and today, "YYYY-MM-DD". */
  dateKey: string;
  todayKey: string;
  /** The other tasks of its day in the same track. */
  others: readonly { text: string; done: boolean }[];
  /** The names of the files attached to it. */
  files: readonly string[];
  /** For a task en bucle, its days: "lun, mié y vie". */
  repeats?: string;
}

/** What the user says in the window, all of it optional. */
export interface StartPromptNotes {
  /** What they want to have when the task is done. */
  outcome: string;
  /** Context and resources: anything else the assistant should know. */
  context: string;
  /** The minutes they have now; none = no limit said. */
  minutes?: number;
}

const MAX_OUTCOME = 300;
const MAX_CONTEXT = 1500;
const MAX_TRACK_TEXT = 600;
/** Tasks and files named one by one; the rest are counted. */
const MAX_FILES_LISTED = 8;
const MAX_TASKS_LISTED = 5;
/** Up to here there is only time to act: the prompt asks for no questions first. */
const SHORT_TIME = 10;

/** The kinds of help where what else the day holds says something: they are about what to
 *  do and when. To understand a task or to review a piece of work, it is only noise. */
const WITH_OTHER_TASKS: ReadonlySet<AiApproach> = new Set(["first-step", "plan", "unblock"]);

/** One line, without the spaces around it. Cut between two characters, as every text here:
 *  half an emoji at the limit would stop the prompt from going in an address. */
function line(text: string, max = 500): string {
  return cutText(text.replace(/\s+/g, " ").trim(), max).trim();
}

/** Several lines, without empty ones in a row. */
function lines(text: string, max: number): string {
  const tidy = text
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
  return cutText(tidy, max).trim();
}

/** "- Contexto: una línea", or the lines under their title when there are several. */
function fact(title: string, text: string): string {
  return text.includes("\n") ? `- ${title}:\n${text.replace(/^/gm, "  ")}` : `- ${title}: ${text}`;
}

function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = parseDateKey(from);
  const [ty, tm, td] = parseDateKey(to);
  return Math.round((Date.UTC(ty, tm, td) - Date.UTC(fy, fm, fd)) / 86_400_000);
}

/** The day the task is for, as seen from today. */
function describeDay(dateKey: string, todayKey: string): string {
  const ahead = daysBetween(todayKey, dateKey);
  if (ahead === 0) return "hoy";
  if (ahead === 1) return "mañana";
  if (ahead === -1) return "ayer";
  return formatDayAndMonth(dateKey);
}

/** Where the task stands. Only a pending one is started, so what can differ is how late. */
function describeState(dateKey: string, todayKey: string): string {
  const late = daysBetween(dateKey, todayKey);
  if (late <= 0) return "pendiente";
  return `pendiente, con ${late === 1 ? "1 día" : `${late} días`} de retraso`;
}

/** "15 minutos", "1 hora", "1 hora y 30 minutos". */
export function timeWords(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const hoursWords = hours === 1 ? "1 hora" : `${hours} horas`;
  const restWords = rest === 1 ? "1 minuto" : `${rest} minutos`;
  if (hours === 0) return restWords;
  return rest === 0 ? hoursWords : `${hoursWords} y ${restWords}`;
}

/** "«A», «B» y 3 más" */
function listed(names: readonly string[], max: number): string {
  const shown = names.slice(0, max);
  const more = names.length - shown.length;
  return more > 0 ? `${shown.join(", ")} y ${more} más` : shown.join(", ");
}

interface Request {
  /** What is being asked for, in one sentence: the first line of the prompt. */
  opening: string;
  /** What the assistant is to do, in order. */
  steps: string[];
  /** The line that closes the prompt: what is not wanted. */
  close: string;
}

/** What each kind of help asks of the assistant. The time the user has changes what is
 *  asked: with a few minutes there is room to act, not to answer questions first. */
function request(approach: AiApproach, hasOutcome: boolean, minutes: number | undefined): Request {
  const time = minutes === undefined ? "" : timeWords(minutes);
  const short = minutes !== undefined && minutes <= SHORT_TIME;
  const only = (...steps: (string | false)[]) => steps.filter((step): step is string => !!step);
  switch (approach) {
    case "plan":
      return {
        opening: "Quiero un plan para ejecutar una tarea. No la hagas por mí: el plan es para ejecutarlo yo.",
        steps: only(
          !hasOutcome && "Empieza por decir en una frase qué significa terminar esta tarea; si no está claro, pregúntamelo.",
          "Divide la tarea en pasos accionables, entre 3 y 7, en orden, cada uno con su tiempo estimado.",
          time
            ? `Solo tengo ${time} ahora: marca qué pasos caben en ese tiempo y cuáles quedan para otra sesión. Sé realista con las estimaciones.`
            : "Señala por cuál empiezo y qué necesito tener a mano.",
          "Avísame en qué paso es más fácil atascarse y cómo evitarlo."
        ),
        close: "No desarrolles los pasos: solo el plan. Lo que cambie lo decido yo.",
      };
    case "learn":
      return {
        opening: "Antes de hacer una tarea quiero entender lo que necesito saber para abordarla. No la resuelvas por mí.",
        steps: only(
          "Dime qué conceptos o conocimientos necesito para esta tarea, del más básico al más específico.",
          "Explícame cada uno en pocas líneas, con un ejemplo corto parecido a mi caso. Si usas un término que quizá no conozca, defínelo.",
          !!time && `Solo tengo ${time}: quédate con lo imprescindible para ese tiempo y dime qué dejar para después.`,
          "Termina con una o dos preguntas para comprobar que lo entendí y con un primer paso pequeño para que lo haga yo."
        ),
        close: "No resuelvas la tarea ni sus ejercicios: quiero entenderla y hacerla yo.",
      };
    case "unblock":
      return {
        opening: "No consigo arrancar o avanzar con una tarea y quiero desbloquearme. No la resuelvas por mí.",
        steps: only(
          !short &&
            "Hazme primero hasta tres preguntas cortas para ubicar el bloqueo: si no sé por dónde empezar, me falta algo, es demasiado grande o la estoy evitando.",
          "Nombra los obstáculos más probables en esta tarea, tres como mucho, y para cada uno una o dos formas concretas de superarlo.",
          time
            ? `Propón la acción más pequeña que me ponga en movimiento dentro del tiempo que tengo (${time}).`
            : "Propón la acción más pequeña que me ponga en movimiento hoy: algo de diez minutos o menos.",
          "Si la tarea es demasiado grande o está mal planteada, dime cómo la partirías o la reformularías."
        ),
        close: "Sé práctico y directo. Qué alternativa tomo lo decido yo.",
      };
    case "review":
      return {
        opening: "Tengo un trabajo hecho o avanzado para esta tarea y quiero una revisión crítica, no que lo rehagas.",
        steps: only(
          "Si todavía no te lo he pasado, pídemelo antes de opinar: lo pego o lo adjunto en esta conversación.",
          hasOutcome
            ? "Evalúalo contra el resultado esperado: qué funciona bien y qué no."
            : "Evalúalo contra lo que pide la tarea: qué funciona bien y qué no.",
          "Enumera las oportunidades de mejora por orden de impacto, cada una con un ejemplo concreto de cómo aplicarla.",
          time ? `Solo tengo ${time}: dime cuáles de esas mejoras caben en ese tiempo y por cuál empezar.` : "Dime por cuál empezarías."
        ),
        close: "No reescribas el trabajo completo: señala y explica. Los cambios los hago yo.",
      };
    default:
      return {
        opening: "Voy a empezar una tarea y quiero tu ayuda para arrancar, no para que la resuelvas por mí.",
        steps: only(
          // Without a result in mind, the first thing is to say what "done" means.
          !hasOutcome && !short && "Ayúdame a decir en una frase qué significa terminar esta tarea.",
          !short && "Si te falta algo para ayudarme bien, hazme antes hasta tres preguntas cortas.",
          time
            ? `Dime el primer paso concreto: una acción que pueda empezar ya y terminar en el tiempo que tengo (${time}), y cómo sabré que la terminé.`
            : "Dime el primer paso concreto: una acción que pueda empezar ya y terminar en 15 a 25 minutos, y cómo sabré que la terminé.",
          short
            ? "Después, en una línea, por dónde seguiría cuando tenga más tiempo."
            : "Después, los dos o tres pasos siguientes, en una línea cada uno."
        ),
        close: "No hagas la tarea completa: quiero empezarla yo. Responde corto y directo.",
      };
  }
}

/** The prompt for a task, asked one way. The same task, notes and way always give the same
 *  text. In order: what is asked, the project, the task, the steps, what the track always
 *  asks of the assistant, and what is not wanted. */
export function buildStartPrompt(task: StartPromptTask, notes: StartPromptNotes, approach: AiApproach): string {
  const goal = line(task.trackGoal ?? "", 300);
  const trackContext = lines(task.trackContext ?? "", MAX_TRACK_TEXT);
  const instructions = lines(task.trackInstructions ?? "", MAX_TRACK_TEXT);
  const outcome = line(notes.outcome, MAX_OUTCOME);
  const context = lines(notes.context, MAX_CONTEXT);
  const minutes = minutesOf(notes.minutes);
  const others = WITH_OTHER_TASKS.has(approach)
    ? task.others
        .map((other) => ({ text: line(other.text, 200), done: other.done }))
        .filter((other) => other.text)
        .map((other) => `«${other.text}»${other.done ? " (hecha)" : ""}`)
    : [];
  const files = task.files.map((name) => line(name, 120)).filter(Boolean);
  const { opening, steps, close } = request(approach, outcome !== "", minutes);
  const name = AI_APPROACHES.find((one) => one.id === approach)?.name ?? "";

  const project = [
    `Proyecto: «${line(task.trackName, 120)}»`,
    goal && `- Objetivo: ${goal}`,
    trackContext && fact("Contexto", trackContext),
  ];
  const about = [
    `Tarea: «${line(task.text)}»`,
    `- Fecha programada: ${describeDay(task.dateKey, task.todayKey)}`,
    `- Estado: ${describeState(task.dateKey, task.todayKey)}`,
    task.repeats && `- Se repite cada semana (${line(task.repeats, 60)})`,
    outcome && `- Resultado esperado: ${outcome}`,
    context && fact("Contexto y recursos", context),
    files.length > 0 && `- Archivos que tengo a mano: ${listed(files, MAX_FILES_LISTED)}`,
    minutes !== undefined && `- Tiempo disponible ahora: ${timeWords(minutes)}`,
    others.length > 0 && `- Otras tareas de ese día en este proyecto: ${listed(others, MAX_TASKS_LISTED)}`,
  ];
  // The user's own words for this track weigh more than the template's.
  const always = instructions
    ? ["Instrucciones que valen siempre en este proyecto:", instructions, "Si algo de lo anterior choca con ellas, sigue estas."]
    : [];

  // Each block is its lines; one with nothing to say is left out, and so is its gap.
  const blocks: (string | false | undefined)[][] = [
    [opening],
    project,
    about,
    [`Lo que necesito (${name}):`, ...steps.map((step, i) => `${i + 1}. ${step}`)],
    always,
    [close],
  ];
  return blocks
    .map((block) => block.filter((row): row is string => !!row))
    .filter((block) => block.length > 0)
    .map((block) => block.join("\n"))
    .join("\n\n");
}

/** The assistants the prompt can be taken to. */
export const ASSISTANTS = {
  chatgpt: { name: "ChatGPT", url: "https://chatgpt.com/" },
  claude: { name: "Claude", url: "https://claude.ai/new" },
} as const;

export type AssistantId = keyof typeof ASSISTANTS;

/** The longest address that carries the prompt. */
export const MAX_ASSISTANT_URL = 8000;

/** Where an assistant opens with the prompt already typed in its field (`?q=`). Both take it
 *  today, but neither promises to, and a prompt too long for an address goes without it: the
 *  prompt is copied before opening either way, so it can always be pasted.
 *
 *  In the address the prompt reaches that site as the tab opens, and stays in the browser's
 *  history: the window says so next to the buttons that open it (AiStartModal). */
export function assistantUrl(id: AssistantId, prompt: string): string {
  const { url } = ASSISTANTS[id];
  // Whole characters only: half of one (a text edited by hand, cut somewhere) can't be
  // written in an address, and the button would do nothing.
  const text = wholeCharacters(prompt).trim();
  const withPrompt = `${url}?q=${encodeURIComponent(text)}`;
  return text && withPrompt.length <= MAX_ASSISTANT_URL ? withPrompt : url;
}
