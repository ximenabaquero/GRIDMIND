# GridMind — Contexto del proyecto (fuente única de verdad)

> Este archivo **no es un agente**. Es la descripción canónica de GridMind que leen los
> subagentes `gridmind-*`. Para "mejorar los agentes en el futuro", edita **este archivo**:
> todos se benefician sin duplicar conocimiento.

## Qué es GridMind

Tracker **gamificado** de hábitos y práctica. El usuario define *tracks* (cosas que quiere
construir: Guitarra 🎸, Gym 💪, Universidad 📚) y cada semana llena un **grid** de celdas
(una por track por día). Elementos de juego: rachas (streaks), "jefes" semanales (batalla
según % de cumplimiento) y vista de calendario mensual con las tareas y hábitos completados de
cada día.

## Stack

- **Next.js 16** (App Router) · **React 19** · **TypeScript 5** (estricto)
- **Zustand 5** para estado · **Supabase** (`@supabase/supabase-js`, `@supabase/ssr`) como backend
- **Tailwind CSS v4** (tema inline en `app/globals.css` vía `@theme`, sin `tailwind.config`)
- **Framer Motion 12** para animaciones
- Alias de import: `@/*` → raíz del repo. Todo vive bajo `app/` (no hay `src/`).
- Scripts: `dev`, `build`, `start`, `lint`, `test` (Vitest, una pasada), `test:watch`.
- Tests unitarios (Vitest 4) de la lógica y los stores, en carpetas `__tests__/` junto al código
  (`app/lib/`, `app/store/`, `app/features/*/`), con la zona horaria fijada a `America/Bogota` en
  `vitest.config.mts`. CI con Node 22 en `.github/workflows/ci.yml`.

## Layout

- `app/components/` — UI genérica compartida: `Modal`, `ModalController`, `Toaster`, `AuthGate`.
- `app/features/<dominio>/` — módulos por feature: `grid`, `activity`, `boss`, `calendar`,
  `dashboard`, `tasks`, `tracks`.
- `app/store/` — stores Zustand: `gridStore` (celdas de la semana visible, navegación y guardado,
  con la cola de `cellWrites`),
  `trackStore` (CRUD de tracks), `uiStore` (máquina de estado de modales), `bossStore` (resultados
  del jefe), `activeSessionStore` (sesión con cronómetro en curso), `toastStore` (avisos).
- `app/db/queries/` — capa de acceso a Supabase: `cells.ts`, `tracks.ts`, `bossResults.ts`,
  `_auth.ts` (`getUserId`).
- `app/lib/` — `types.ts` (tipos de dominio + helpers de semana), `today.ts` (`getTodayLocal`),
  `cellStatus.ts` (regla de «hecho»), `cellOverlay.ts`, `streaks.ts`, `bossResults.ts`,
  `bossTiers.ts`, `graphemes.ts`, `nanoid.ts` (IDs), `supabase.ts` (cliente).
- Raíz de `app/`: `layout.tsx`, `page.tsx` (toggle grid/calendario + Dashboard + ModalController),
  `globals.css`.

## Modelo de dominio (ver `app/lib/types.ts`)

- **`Track`**: `weeklyTarget` (celdas por semana), `color` (hex), `icon` (emoji), `order`,
  `config: TrackConfig`. La config define el comportamiento:
  - `kind`: `"task-based"` (checklist de `Item[]`, `taskMode.mustHaveItems`) vs
    `"session-based"` (timer, `sessionMode.minDuration`).
  - `reflectionLevel`: `"none" | "optional" | "required"` con `reflectionFields`
    (rating, métrica tipo "BPM"/"pages"/"km", notas).
- **`Cell`**: `id = ${trackId}_${weekId}_${dayIndex}`. `status: "empty" | "in-progress" | "done" | "ghost"`.
  Puede llevar `items` (task-based), `session` (session-based) y `reflection`.
  Las celdas vacías de semanas pasadas se "fantasmizan" (`ghost`) automáticamente.
- **Jefes semanales**: `app/features/boss/bosses.ts` mapea cada semana ISO a un jefe temático.
  Al cargar, `bossStore.sync()` cierra las semanas **terminadas** a partir de `cells`
  (`app/lib/bossResults.ts`; victoria ≥100%, herido ≥70%, derrota <70%) y las guarda en la tabla
  `boss_results`. `BossResultModal` se muestra una sola vez por semana, en cualquier dispositivo.
- **Regla de «hecho»** (`app/lib/cellStatus.ts`): una sola para toda la app. Con lista de tareas, la
  celda está hecha cuando todas están marcadas; sin lista, cuando el usuario pulsa «Marcar día como
  hecho» (no en un día futuro, ni en un track con `mustHaveItems`); en los tracks de sesión, al
  guardar la sesión. Con alguna tarea sin marcar (o ninguna marcada) está en curso (`in-progress`):
  agregar una tarea a un día hecho lo reabre, y dejarlo sin tareas lo vacía. Nada marca por su cuenta
  las tareas pendientes. «Desmarcar día» (`gridStore.unmarkCell`) solo borra la sesión y las notas de
  un día de sesión si el usuario lo confirma.
- **Track del gimnasio**: un entreno completado en el gym tracker marca solo el día de ese track
  (`app/features/gym/gymSync.ts`; qué track y qué días, en `app/lib/gymTrack.ts`). Es la única vez que
  la app marca un día sin que el usuario lo pida, también con `mustHaveItems`, y solo si el día no
  tiene fila en `cells`: por eso nunca deshace nada, tampoco un «Desmarcar día».
- **Guardado de las tareas**: no hay botón de guardar. Cada acción se ve al instante y se guarda sola
  por una cola por celda (`app/store/cellWrites.ts`, dentro de `gridStore`): una escritura a la vez,
  después solo la lista más nueva, y si falla se vuelve a lo último guardado y la promesa se rechaza
  (quien llama avisa con un toast). Cambia un día siempre con las acciones de `gridStore`
  (`editTasks`, `saveTasks`, `saveTasksForWeek`, `markDayDone`, `saveReflection`, `unmarkCell`). El
  modal de actividad pasa por `app/features/activity/taskDay.ts`. La nota y la calificación de un día
  de tareas son opcionales y no cambian su estado.
- **Sesión en curso** (`activeSessionStore`): como máximo una a la vez. Se guarda en `localStorage`
  ligada al usuario, calcula el tiempo con marcas de tiempo (no con un intervalo) y se pausa sola a
  las 4 h.
- **Calendario mensual** (`app/features/calendar/`): por día muestra las tareas (`items`) de las
  celdas y una marca de color por cada track completado; `DayModal` permite añadir/marcar tareas.
  No hay registro de estado de ánimo.

### Convenciones de tiempo
- Semana ISO como string `"YYYY-Www"` (p.ej. `"2026-W11"`). Ordena correctamente como string
  (incluso cruzando años).
- `dayIndex`: `0=Lunes … 6=Domingo`.
- «Hoy» es la fecha **local** del usuario: usa `getTodayLocal()` de `app/lib/today.ts`.
- Timestamps: **números** (`Date.now()`), no objetos `Date`.

## Reglas — reutilizar SIEMPRE

- **Helpers de semana ISO** en `app/lib/types.ts`: `getWeekId`, `getMondayOfWeek`, `getWeekDates`,
  `offsetWeek`, `isWeekBefore`, `getWeekIdUTC`, `getDayIndexUTC`. Son **UTC-sensibles y sutiles** —
  NO reimplementar aritmética de fechas a mano; usar estos.
- **Nombres de días y meses en español**: `app/features/calendar/dateLabels.ts` y
  `app/features/grid/gridLabels.ts`.
- **IDs**: `nanoid()` desde `@/app/lib/nanoid`.
- **Cliente Supabase**: `import { supabase } from "@/app/lib/supabase"`.
- **Flujo de datos**: componente → store Zustand → `app/db/queries` → Supabase. La UI **no** llama
  a Supabase directamente; pasa por la capa de queries.
- **Datos sin cargar ≠ datos vacíos.** Las listas de tareas se guardan enteras: guardar desde una
  semana o un mes que no ha cargado (o que falló) borra lo que había. No dejes abrir ni editar una
  celda hasta que su carga termine bien (`loading`/`loadError` en `gridStore`, `ready` en
  `useCalendarCells`), y ofrece «Reintentar» si falla.
- **Textos de la UI en español**, tuteando, con letra de 11 px o más. «Track» se queda en inglés.
  Los comentarios del código van en inglés.

## Deuda técnica

### Resuelta (no reintroducir)
- `Track.type` ya está declarado en `types.ts` como `type?: TrackType` (opcional; solo los tracks
  sembrados lo llevan). `getUserId` está centralizado en `app/db/queries/_auth.ts` (lee la sesión
  guardada con `getSession()`, sin ir a la red); no vuelvas a definir una local. El cast
  `(track.config as any)` de `GridCell.tsx` se eliminó. `openTrackTasksModal` ya está cableado
  (uiStore → ModalController → WeeklyGrid); clic en el track abre `TrackTasksModal`.
- `Item` es el tipo de checklist; `Cell.items` la propiedad. `Task` es solo un **alias
  de compatibilidad** (`export type Task = Item`) — para código nuevo usa `Item`/`items`.
- El cálculo de la semana ISO vive en una sola función privada de `types.ts` (`isoWeekId`), que usan
  `getWeekId`, `offsetWeek` y `getWeekIdUTC`.
- No queda ningún `eslint-disable` en `app/`.

### Pendiente (no propagar)
- Las configs legacy (`"practice"/"habit"/"effort"`, campos planos) se normalizan en la vista:
  `ActivityModal.tsx` llama a `normalizeTrackConfig` (`app/features/activity/activityLogic.ts`), y
  `gridStore`, `TrackForm` y `gridLabels` las contemplan por su cuenta. Idealmente el normalizador
  viviría en la capa de queries.
- `DAY_LABELS` (`types.ts`, días en inglés) ya no se usa en ningún sitio: se puede borrar.
- `scripts/screenshots.mjs` busca textos en inglés del modal de actividad antiguo (`Add a task...`,
  `Start`, `Done`), así que falla en las capturas de ese modal.

Al tocar código cercano, prefiere **corregir** estos puntos (o al menos no empeorarlos).

## Verificación

- `npm run lint` — ESLint 9 + `eslint-config-next` (incluye las reglas del React Compiler). Está en
  0 errores / 0 avisos: mantenlo así y no uses `eslint-disable` para esconder errores.
- `npx tsc --noEmit` — comprobación de tipos (incluye los tests).
- `npm test` — tests unitarios de `app/lib/`, `app/store/` y `app/features/*/` (semanas ISO, rachas,
  regla de «hecho», jefe, stores, etiquetas). Si tocas esa lógica, añade o ajusta su test.
- `npm run build` — compila Next.js/TypeScript.
- CI (GitHub Actions, Node 22) ejecuta eslint, tsc, tests y build en cada PR y push a `main`. `main`
  está protegida: solo se entra por PR y con el CI en verde.
- Prueba manual: `npm run dev` en http://localhost:3000.

## Botones de acción

- Una sola acción principal por fase, con un texto que diga qué hace.
- En el modal de actividad, los botones de abajo van con `ActionRow`
  (`app/features/activity/ActionRow.tsx`; variantes `primary`, `secondary` y `success`) y las
  confirmaciones con `ConfirmPanel`.
