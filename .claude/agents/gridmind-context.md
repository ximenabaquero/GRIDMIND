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
- Tests unitarios (Vitest 4) de la lógica pura en `app/lib/__tests__/`, con la zona horaria fijada
  a `America/Bogota` en `vitest.config.ts`. CI en `.github/workflows/ci.yml`.

## Layout

- `app/components/` — UI genérica compartida: `Modal`, `ModalController`, `ActionButton`,
  `ActionButtonGroup`, `AuthGate`.
- `app/features/<dominio>/` — módulos por feature: `grid`, `activity`, `boss`, `calendar`,
  `dashboard`, `tasks`, `tracks`.
- `app/store/` — stores Zustand: `gridStore` (celdas + navegación de semana + trigger de jefe),
  `trackStore` (CRUD de tracks), `uiStore` (máquina de estado de modales).
- `app/db/queries/` — capa de acceso a Supabase: `cells.ts`, `tracks.ts`, `_auth.ts` (`getUserId`).
- `app/lib/` — `types.ts` (tipos de dominio + helpers de fecha), `supabase.ts` (cliente),
  `nanoid.ts` (IDs), `streaks.ts`.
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
  Al salir de la semana actual, `gridStore` calcula % de cumplimiento y muestra `BossResultModal`
  (victoria ≥100%, herido ≥70%, derrota <70%), persistido en `localStorage` por semana.
- **Calendario mensual** (`app/features/calendar/`): por día muestra las tareas (`items`) de las
  celdas y una marca de color por cada track completado; `DayModal` permite añadir/marcar tareas.
  No hay registro de estado de ánimo.

### Convenciones de tiempo
- Semana ISO como string `"YYYY-Www"` (p.ej. `"2026-W11"`). Ordena correctamente como string
  (incluso cruzando años).
- `dayIndex`: `0=Lunes … 6=Domingo`.
- Timestamps: **números** (`Date.now()`), no objetos `Date`.

## Reglas — reutilizar SIEMPRE

- **Helpers de semana ISO** en `app/lib/types.ts`: `getWeekId`, `getMondayOfWeek`, `getWeekDates`,
  `offsetWeek`, `isWeekBefore`, `getWeekIdUTC`, `getDayIndexUTC`, `DAY_LABELS`. Son **UTC-sensibles
  y sutiles** — NO reimplementar aritmética de fechas a mano; usar estos.
- **IDs**: `nanoid()` desde `@/app/lib/nanoid`.
- **Cliente Supabase**: `import { supabase } from "@/app/lib/supabase"`.
- **Flujo de datos**: componente → store Zustand → `app/db/queries` → Supabase. La UI **no** llama
  a Supabase directamente; pasa por la capa de queries.

## Deuda técnica

### Resuelta (no reintroducir)
- `Track.type` ya está declarado en `types.ts` como `type?: TrackType` (opcional; solo los tracks
  sembrados lo llevan). `getUserId` está centralizado en `app/db/queries/_auth.ts` (versión endurecida
  con fallback a `getSession()`); no vuelvas a definir una local. El cast `(track.config as any)` de
  `GridCell.tsx` se eliminó. `openTrackTasksModal` ya está cableado (uiStore → ModalController →
  WeeklyGrid); clic en el track abre `TrackTasksModal`.
- `Item` es el tipo de checklist; `Cell.items` la propiedad. `Task` es solo un **alias
  de compatibilidad** (`export type Task = Item`) — para código nuevo usa `Item`/`items`.

### Pendiente (no propagar)
- `ActivityModal.tsx` normaliza configs legacy (`"practice"/"habit"/"effort"`, campos planos)
  dentro de la vista (memoizado por `track.config`), tipadas con la interfaz `LegacyTrackConfig`
  definida en ese mismo archivo. Idealmente el normalizador viviría en la capa de queries.
- `DayMood` / `MoodEmoji` siguen declarados en `types.ts` pero no se usan en ningún sitio (no hay
  feature de ánimo).
- Los `// eslint-disable-next-line react-hooks/exhaustive-deps` de `WeeklyGrid.tsx` y
  `useStreaks.ts` hacen que el React Compiler (y sus reglas de lint, p. ej.
  `set-state-in-effect`) se salte ese componente/hook entero.
- Copy de UI mezcla español/inglés.

Al tocar código cercano, prefiere **corregir** estos puntos (o al menos no empeorarlos).

## Verificación

- `npm run lint` — ESLint 9 + `eslint-config-next` (incluye las reglas del React Compiler). Está en
  0 errores / 0 avisos: mantenlo así y no uses `eslint-disable` para esconder errores.
- `npx tsc --noEmit` — comprobación de tipos (incluye los tests).
- `npm test` — tests unitarios de `app/lib/__tests__/` (semanas ISO, `getTodayLocal`, rachas,
  `deriveItemStatus`, umbrales del jefe). Si tocas esa lógica, añade o ajusta su test.
- `npm run build` — compila Next.js/TypeScript.
- CI (GitHub Actions) ejecuta eslint, tsc, tests y build en cada PR y push a `main`.
- Prueba manual: `npm run dev` en http://localhost:3000.

## Docs de diseño a respetar

- `ACTIONBUTTON_GUIDE.md` — spec del sistema `ActionButton`/`ActionButtonGroup`
  (tipos `primary`/`secondary`/`destructive`/`hidden`, estados `idle`/`loading`/`success`/`error`,
  `disabledReason` obligatorio). Úsalo para cualquier botón de acción.
- `REDESIGN_BEFORE_AFTER.md` — racional UX (una acción primaria obvia por fase, constraints visibles).
