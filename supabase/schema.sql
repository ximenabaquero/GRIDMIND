-- ════════════════════════════════════════════════════════════════════════════
-- GridMind · esquema de Supabase: tablas `tracks` y `cells` + seguridad (RLS)
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pega TODO este archivo → Run.
-- Se puede ejecutar más de una vez sin romper nada.
--
-- Columnas deducidas de app/db/queries/tracks.ts y cells.ts. Las fechas
-- (created_at, archived_at, completed_at) son MILISEGUNDOS (Date.now()), no
-- timestamp, porque así las escribe y las lee el código.
-- ════════════════════════════════════════════════════════════════════════════

-- ─── tracks: las filas de la cuadrícula (Guitar, Gym…) ────────────────────────
create table if not exists public.tracks (
  id            text primary key,                         -- nanoid generado en el navegador
  user_id       uuid not null default auth.uid()
                  references auth.users (id) on delete cascade,
  name          text not null,
  type          text check (type in ('practice', 'habit', 'effort')),  -- opcional
  color         text not null,                            -- hex, p. ej. #8B5CF6
  icon          text not null,                            -- emoji
  weekly_target integer not null,
  config        jsonb not null,                           -- TrackConfig
  created_at    bigint not null,                          -- ms
  archived_at   bigint,                                   -- null = activo
  "order"       integer not null default 0,
  unique (user_id, id)                                    -- para la FK de cells
);

-- ─── cells: un cuadrito = un track × un día de una semana ISO ────────────────
create table if not exists public.cells (
  id            text primary key,                         -- `${trackId}_${weekId}_${dayIndex}`
  user_id       uuid not null default auth.uid()
                  references auth.users (id) on delete cascade,
  track_id      text not null,
  week_id       text not null,                            -- semana ISO, p. ej. 2026-W51
  day_index     smallint not null check (day_index between 0 and 6),  -- 0 = lunes
  status        text not null default 'empty'
                  check (status in ('empty', 'in-progress', 'done', 'ghost')),
  completed_at  bigint,                                   -- ms
  session       jsonb,                                    -- { duration, startedAt }
  items         jsonb,                                    -- checklist (la columna legada `tasks` ya no existe)
  reflection    jsonb,                                    -- { rating, feeling, notes, metric }
  -- La celda solo puede apuntar a un track del MISMO usuario.
  foreign key (user_id, track_id)
    references public.tracks (user_id, id) on delete cascade
);

-- ─── Índices para las consultas que hace la app ──────────────────────────────
create index if not exists tracks_user_order_idx on public.tracks (user_id, "order");
create index if not exists cells_user_week_idx   on public.cells  (user_id, week_id);
create index if not exists cells_user_track_idx  on public.cells  (user_id, track_id);

-- ─── Funciones ───────────────────────────────────────────────────────────────
-- save_cell_items: guarda la checklist de una celda en UNA sentencia (insert …
-- on conflict do update), sin leer la fila antes. Solo escribe items, status y
-- completed_at (nunca session ni reflection). p_status lo calcula la app;
-- null = conservar el estado guardado. Una celda que ya estaba 'done' conserva
-- su primer completed_at. security invoker: RLS aplica como en cualquier
-- insert/update del usuario. Ver supabase/migrations/20261221_04_cells_atomic_writes.sql.
create or replace function public.save_cell_items(
  p_id           text,
  p_track_id     text,
  p_week_id      text,
  p_day_index    smallint,
  p_items        jsonb,
  p_status       text,    -- null = conservar el estado guardado
  p_completed_at bigint   -- ms; solo cuenta si la celda pasa a 'done' sin fecha
)
returns public.cells
language sql
volatile
security invoker
set search_path = ''
as $$
  insert into public.cells as c
    (id, user_id, track_id, week_id, day_index, status, completed_at, items)
  values (
    p_id, auth.uid(), p_track_id, p_week_id, p_day_index,
    coalesce(p_status, 'empty'),
    case when p_status = 'done' then p_completed_at end,
    p_items
  )
  on conflict (id) do update set
    items = excluded.items,
    status = coalesce(p_status, c.status),
    completed_at = case
      when p_status is null then c.completed_at
      when p_status = 'done' then coalesce(c.completed_at, p_completed_at)
      else null
    end
  returning c.*;
$$;

revoke all on function public.save_cell_items(text, text, text, smallint, jsonb, text, bigint) from public, anon;
grant execute on function public.save_cell_items(text, text, text, smallint, jsonb, text, bigint) to authenticated;

-- ─── Seguridad: cada usuario solo ve y modifica sus propias filas ────────────
alter table public.tracks enable row level security;
alter table public.cells  enable row level security;

drop policy if exists "tracks_owner" on public.tracks;
create policy "tracks_owner" on public.tracks
  for all to authenticated
  using      ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "cells_owner" on public.cells;
create policy "cells_owner" on public.cells
  for all to authenticated
  using      ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Solo usuarios con sesión iniciada; los visitantes anónimos no tocan nada.
grant select, insert, update, delete on public.tracks, public.cells to authenticated;
revoke all on public.tracks, public.cells from anon;

-- ════════════════════════════════════════════════════════════════════════════
-- Jefe semanal · tabla `boss_results`
-- (= supabase/migrations/20261221_01_boss_results.sql: en un proyecto que ya tenía
-- `tracks` y `cells`, basta con ejecutar esa migración)
-- ════════════════════════════════════════════════════════════════════════════

-- ─── boss_results: resultado del jefe de cada semana terminada ───────────────
create table if not exists public.boss_results (
  user_id       uuid not null default auth.uid()
                  references auth.users (id) on delete cascade,
  week_id       text not null                             -- semana ISO, p. ej. 2026-W51
                  check (week_id ~ '^[0-9]{4}-W(0[1-9]|[1-4][0-9]|5[0-3])$'),
  pct           integer not null check (pct >= 0),        -- round(100 × done_cells / total_target); puede pasar de 100
  tier          text not null                             -- ≥100 victory · ≥70 wounded · <70 defeat (app/lib/bossTiers.ts)
                  check (tier in ('victory', 'wounded', 'defeat')),
  done_cells    integer not null check (done_cells >= 0), -- celdas "done" de los tracks de esa semana
  total_target  integer not null check (total_target > 0),  -- suma de weekly_target de esos tracks
  resolved_at   bigint not null,                          -- ms: cuándo se cerró la semana
  seen_at       bigint,                                   -- ms: cuándo se mostró el resultado; null = aún no
  primary key (user_id, week_id)                          -- una fila por usuario y semana (upsert)
);

-- ─── Seguridad: cada usuario solo ve y modifica sus propios resultados ───────
alter table public.boss_results enable row level security;

drop policy if exists "boss_results_owner" on public.boss_results;
create policy "boss_results_owner" on public.boss_results
  for all to authenticated
  using      ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Solo usuarios con sesión iniciada; los visitantes anónimos no tocan nada.
grant select, insert, update, delete on public.boss_results to authenticated;
revoke all on public.boss_results from anon;
