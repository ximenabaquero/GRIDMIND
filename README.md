# GridMind

Tracker **gamificado** de hábitos y práctica. Defines *tracks* (cosas que quieres construir:
Guitarra 🎸, Gym 💪, Universidad 📚…) y cada semana llenas un **grid** con una celda por track y
por día.

- **Tracks configurables**: cada track tiene objetivo semanal (días), color, icono y un tipo:
  - *task-based*: checklist de ítems por día (opcionalmente obligatorio tener al menos uno). Cada
    cambio se guarda al instante, y el día queda hecho cuando todos están marcados.
  - *session-based*: sesión con temporizador y duración mínima opcional.
  - Reflexión opcional, al terminar una sesión o cuando quieras en un día de tareas: sensación
    (Difícil / Bien / En flow), métrica (BPM, páginas, km…) y notas.
- **Grid semanal** con navegación entre semanas. Las celdas vacías de semanas pasadas se marcan
  como "fantasma".
- **Gamificación**: rachas por track y un "jefe" semanal cuyo resultado (victoria, herido o
  derrota) depende del % de celdas completadas. Cada semana terminada se cierra en Supabase y su
  resultado se muestra una sola vez, en cualquier dispositivo.
- **Calendario mensual** con las tareas y los hábitos completados de cada día.
- Login con **Google** (Supabase Auth). Al cargar, si el usuario no tiene ningún track, se crean
  tres de ejemplo (Guitarra, Gym, Universidad).

## Stack

- [Next.js 16](https://nextjs.org) (App Router, Turbopack) · React 19 · TypeScript 5 (`strict`)
- [Zustand 5](https://zustand.docs.pmnd.rs) para el estado
- [Supabase](https://supabase.com) (`@supabase/supabase-js` + `@supabase/ssr`): base de datos
  Postgres y autenticación con Google
- [Tailwind CSS v4](https://tailwindcss.com) (tema en `app/globals.css`, sin `tailwind.config`)
- [Framer Motion 12](https://motion.dev) para animaciones
- ESLint 9 con `eslint-config-next`
- [Vitest 4](https://vitest.dev) para los tests unitarios de la lógica y los stores (carpetas
  `__tests__/` dentro de `app/`)

## Requisitos

- **Node.js 22** (≥ 22.12) y npm: es la versión que usa el CI. También sirve Node 20 desde la 20.19
  (Next.js 16 pide ≥ 20.9; Vitest 4, con Vite 8, pide ^20.19 o ≥ 22.12).
- Un proyecto de **Supabase** con:
  - El proveedor **Google** activado en *Authentication → Providers*.
  - La URL de la app (p. ej. `http://localhost:3000`) permitida en *Authentication → URL
    Configuration*: tras el login, Supabase redirige a `window.location.origin`.
  - Las tablas `tracks`, `cells` y `boss_results`, creadas con `supabase/schema.sql` (ver
    [Base de datos](#base-de-datos)).

## Configuración

```bash
git clone <url-del-repo> gridmind
cd gridmind
npm ci
cp .env.example .env.local   # en PowerShell: Copy-Item .env.example .env.local
```

Rellena `.env.local` con los datos de tu proyecto (panel de Supabase → *Project Settings → API Keys*):

| Variable | Valor |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto, `https://<ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Clave pública del proyecto: la *publishable* (`sb_publishable_…`) o la *anon* legacy |
| `ANTHROPIC_API_KEY` | Opcional. Clave de la API de Claude ([Claude Console](https://platform.claude.com/)) para escanear tareas desde fotos, para «Ordenar día con Claude» y para el informe semanal del jefe |
| `ANTHROPIC_MODEL` | Opcional. Modelo de Claude que usan esas funciones; por defecto, `claude-haiku-4-5-20251001` |

El botón de la cámara del encabezado envía la foto de un cuaderno o un pantallazo, con los nombres
de los tracks, a `app/api/scan-tasks`, que la lee con Claude (la API de Anthropic) y devuelve las
tareas para revisarlas antes de guardarlas. `ANTHROPIC_API_KEY` vive **solo en el servidor** (nunca
con el prefijo `NEXT_PUBLIC_`): en producción, añádela también a las variables de entorno del
hosting. Sin ella, el resto de la app funciona igual. La API de Claude se paga por uso y no tiene
plan gratuito: la cuenta necesita saldo. Según su documentación, Anthropic no usa las imágenes
enviadas a la API para entrenar sus modelos.

El mismo botón tiene una segunda pestaña, «Word / Texto», para sacar las tareas de la minuta o la
transcripción de una reunión: un `.docx`, un `.txt` o un `.md` de hasta 2 MB, o el texto pegado. El
archivo se lee en el navegador (los `.docx`, con [`mammoth`](https://github.com/mwilliamson/mammoth.js))
y nunca sale del dispositivo. Solo cuando pulsas «Extraer tareas» se envía a `app/api/import-tasks`
el texto que ves en el cuadro (como máximo los primeros 25.000 caracteres), con los nombres de los
tracks y, si lo escribiste, el nombre de «Solo tareas de:». Claude devuelve solo las tareas
concretas, hasta 20 por lectura (cada respuesta está limitada a 1.200 tokens), y pasan por la misma
revisión y el mismo aviso de repetidas que las de una foto. El track destino y ese nombre se
recuerdan en el dispositivo (`localStorage`); el texto no se guarda.

El botón «Ordenar día con Claude» del panel «Hoy y Pendientes» usa la misma clave y el mismo modelo.
Aparece debajo de tus tareas cuando hay al menos dos sin marcar. Solo
cuando lo pulsas, envía a `app/api/order-day` el texto de tus tareas sin hacer de hoy y de los días
pasados, con el nombre de su track, y Claude devuelve un orden sugerido con una razón corta para
cada una. Nunca se llama solo (ni al cargar la página ni al editar tareas) y cada respuesta está
limitada a 600 tokens.

El botón «Pedir informe a Claude» de la ventana «Batalla semanal» (el resultado de una semana ya
terminada; se vuelve a abrir con «Ver batalla» al navegar a esa semana) usa la misma clave y el
mismo modelo. Solo cuando lo pulsas, envía a `app/api/week-review` los nombres de tus tracks y los
números de esa semana: días hechos, metas, rachas y, si el gimnasio está conectado, su resumen.
**No envía el texto de tus tareas.** Claude devuelve qué salió mejor, qué se cayó, un ajuste para
la semana siguiente y una frase del jefe. Se pide una sola vez por semana: el informe queda guardado
en ese dispositivo (`localStorage`), y cada respuesta está limitada a 400 tokens.

Las otras dos variables, las de Supabase, son públicas:

Ambas se leen en `app/lib/supabase.ts`. Llevan el prefijo `NEXT_PUBLIC_` porque las usa el
navegador; nunca pongas aquí la clave `service_role`. `.env.local` está en `.gitignore`.

> `next build` también necesita estas variables (prerenderiza las páginas). Para comprobar que
> el proyecto compila basta con valores de ejemplo; para usar la app necesitas los reales.

### Windows: clona en una ruta corta

En Windows, Turbopack falla (por ejemplo en `next build`) cuando alguna ruta del proyecto supera
los 260 caracteres, algo fácil de alcanzar dentro de `node_modules` y `.next` si el repo está en
una carpeta profunda. Clona el repo en una ruta corta, por ejemplo `C:\dev\gridmind`.

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo en http://localhost:3000 |
| `npm run build` | Build de producción; también comprueba los tipos (es la principal red de seguridad) |
| `npm run start` | Sirve el build de producción |
| `npm run lint` | ESLint (`eslint-config-next`, incluidas las reglas de React Compiler) |
| `npx tsc --noEmit` | Solo comprobación de tipos |
| `npm test` | Tests unitarios con Vitest (una pasada) |
| `npm run test:watch` | Vitest en modo watch |

Los tests fijan la zona horaria a `America/Bogota` (UTC-5) en `vitest.config.mts`, así que dan el
mismo resultado en cualquier máquina.

**CI** (`.github/workflows/ci.yml`): en cada pull request y en cada push a `main`, GitHub Actions
ejecuta con Node 22 `npx eslint .`, `npx tsc --noEmit`, `npm test` y `npx next build` (este con
valores de ejemplo para las variables de Supabase).

### Service worker (solo en builds de producción)

`public/sw.js` hace que la app abra más rápido y muestra una página propia, `/offline`, cuando no
hay conexión. No usa ninguna librería.

- Responde desde su caché los archivos de `/_next/static/`, `/icons/` y `/sprites/`. Las páginas
  se piden siempre primero a la red; si la red falla, redirige a `/offline`.
- No toca nada más: ni las peticiones que no son `GET`, ni `/api/*`, ni `/auth/*`, ni lo que va a
  Supabase o a Google. La app sigue necesitando conexión para leer y guardar datos.
- Solo se registra en un build de producción (`npm run build` y `npm run start`, y en Vercel).
  Con `npm run dev` no se registra, y se quita el que haya dejado un build de producción en la
  misma dirección.
- Cada build tiene su propio caché (`gridmind-static-v1-<id del build>`) y borra los anteriores,
  así que un deploy nunca sirve archivos viejos. Si cambias las reglas de `sw.js`, sube
  `CACHE_VERSION`.

### Herramientas de QA (solo desarrollo)

- **`/preview`**: arnés que renderiza los componentes reales (filas del grid y modales) con datos
  de prueba, sin Supabase. Con `npm run dev` no pide login. No está pensado para producción.
- **`scripts/screenshots.mjs`**: recorre `/preview` con Playwright y guarda capturas de los
  flujos principales. Requiere el servidor de desarrollo en `:3000` y Chromium de Playwright
  (`npx playwright install chromium`):

  ```bash
  node scripts/screenshots.mjs [carpetaDeSalida]   # por defecto: screenshots/
  ```

  La URL se puede cambiar con la variable de entorno `PREVIEW_URL`.

## Base de datos

El esquema está en [`supabase/schema.sql`](supabase/schema.sql): crea las tablas, los índices y
las políticas RLS. En un proyecto nuevo, ábrelo en el panel de Supabase → *SQL Editor* → *New
query*, pega todo el archivo y pulsa *Run*. Se puede ejecutar más de una vez sin romper nada.

Estas son las columnas que lee y escribe el código (`app/db/queries/`):

**`tracks`**: `id` (texto, generado en el cliente), `user_id`, `name`, `type` (opcional:
`practice` / `habit` / `effort`, solo en los tracks de ejemplo), `color`, `icon`, `weekly_target`,
`config` (JSON con la configuración del track), `created_at`, `archived_at` (nulo si está activo)
y `order`.

**`cells`**: `id` (`${trackId}_${weekId}_${dayIndex}`), `user_id`, `track_id`, `week_id`
(semana ISO, p. ej. `2026-W11`), `day_index` (0 = lunes … 6 = domingo), `status` (`empty`,
`in-progress`, `done` o `ghost`), `completed_at`, `session`, `items` y `reflection` (los tres
últimos en JSON). La columna legada `tasks` ya no se escribe: la migración
[`20261221_02`](supabase/migrations/20261221_02_cells_items_backfill.sql) copia su contenido a
`items` y [`20261221_03`](supabase/migrations/20261221_03_drop_cells_tasks.sql) la borra (solo
después de desplegar el código que ya no la usa).

**`boss_results`** (el jefe semanal): `user_id`, `week_id`, `pct`, `tier` (`victory`, `wounded` o
`defeat`), `done_cells`, `total_target`, `resolved_at` y `seen_at` (nulo hasta que se muestra el
resultado). Una fila por usuario y semana ISO **terminada**, clave primaria `(user_id, week_id)`. La
app la calcula a partir de `cells` al cargar (`app/lib/bossResults.ts`) y nunca guarda la semana en
curso; si la tabla aún no existe, la app sigue funcionando sin el historial.

Un proyecto nuevo solo necesita `schema.sql`, que ya incluye las migraciones. En uno que ya existe,
ejecuta en el *SQL Editor* las de [`supabase/migrations/`](supabase/migrations/) que le falten.
Todas se pueden ejecutar más de una vez:

| Migración | Qué hace |
| --- | --- |
| `20261221_01_boss_results.sql` | Crea la tabla `boss_results` |
| `20261221_02_cells_items_backfill.sql` | Copia a `items` las listas que solo estaban en `tasks` |
| `20261221_04_cells_atomic_writes.sql` | Crea la función `save_cell_items`. Sin ella no se guardan las listas de tareas |
| `20261221_03_drop_cells_tasks.sql` | Borra la columna `tasks`. Va la última, con el código actual ya desplegado |

Notas:

- Las fechas (`created_at`, `archived_at`, `completed_at`, `resolved_at`, `seen_at`) se guardan
  como **milisegundos** (`Date.now()`), no como `timestamp`.
- **RLS** está activo en todas las tablas: cada usuario solo puede leer y escribir sus propias filas
  (`user_id = auth.uid()`), y los visitantes sin sesión no tienen acceso. No dependas solo de los
  filtros que hace el cliente.
- Una celda solo puede apuntar a un track del mismo usuario (clave foránea `(user_id, track_id)`).

### Gimnasio (opcional)

La tarjeta «Gimnasio» de la página principal (junto al panel «Hoy y Pendientes» en un computador,
debajo de la grilla en el teléfono y debajo del calendario) muestra cómo va la semana de entrenos:
días frente a la meta, racha de semanas, volumen y récords. Esos datos no son de GridMind: los escribe el
[gym tracker](https://github.com/ximenabaquero/gym-tracker) en la tabla **`gym_week_summaries`**
cuando comparte este mismo proyecto de Supabase, con una fila por usuario y semana. GridMind solo
la **lee** (`app/db/queries/gymSummaries.ts`), con la sesión del usuario y su misma RLS, y no guarda
ninguna copia. El SQL que crea esa tabla vive en el repositorio del gym tracker, no en este.

- Si la tabla no existe, la tarjeta no se dibuja y el resto de la app funciona igual (en la consola
  del navegador queda un 404 de esa lectura; es inofensivo).
- Si existe y aún no hay filas de esa cuenta, en su lugar queda una nota que indica cómo sincronizar.
- Las dos apps cortan la semana en el lunes del calendario local, así que hablan de los mismos días.

## Estructura

```
app/
  components/      UI compartida: Modal, ModalController, Toaster, AuthGate,
                   ServiceWorkerRegister
  features/        Módulos por dominio: grid, activity, boss, calendar, dashboard, gym, tasks, tracks
  store/           Stores de Zustand: gridStore, trackStore, uiStore, bossStore, gymStore,
                   activeSessionStore, toastStore
  db/queries/      Acceso a Supabase (cells, tracks, bossResults, gymSummaries, weekReview, _auth)
  lib/             Tipos de dominio y helpers de semana ISO, cliente Supabase, nanoid, rachas,
                   regla de «hecho», resultados del jefe
  offline/         Página sin conexión que muestra el service worker
  preview/         Arnés de QA (solo desarrollo)
public/            sw.js (service worker) e iconos
scripts/           screenshots.mjs (Playwright)
supabase/          schema.sql y migraciones
```

Flujo de datos: componentes y hooks → stores de Zustand / `app/db/queries` → Supabase. Las
consultas a la base de datos pasan siempre por `app/db/queries`.

## Más documentación

- `.claude/agents/`: contexto del proyecto y subagentes para Claude Code
  (`gridmind-context.md` es la descripción canónica).
