-- ════════════════════════════════════════════════════════════════════════════
-- GridMind · migración 2026-12-21 · tabla `boss_results` (el jefe semanal real)
--
-- Cómo usarla: Supabase → SQL Editor → New query → pega TODO este archivo → Run.
-- Se puede ejecutar más de una vez sin romper nada. La misma sección está al final
-- de supabase/schema.sql, para que un proyecto nuevo tenga el esquema completo.
--
-- Una fila = el resultado YA CERRADO de una semana ISO terminada de un usuario. La
-- app lo calcula a partir de `cells` (app/lib/bossResults.ts) y lo escribe con upsert
-- en (user_id, week_id). Nunca guarda la semana en curso.
-- Las fechas (resolved_at, seen_at) son MILISEGUNDOS (Date.now()), como en el resto
-- del esquema.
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
