-- ════════════════════════════════════════════════════════════════════════════
-- GridMind · 20261221_04 · cells: guardado atómico de la checklist
--
-- CUÁNDO: ANTES de fusionar perf/data-layer (el código nuevo llama a esta
-- función al guardar la lista de una celda; sin ella, esos guardados fallan).
-- Es segura con el `main` actual en producción: solo añade una función que
-- ese código no usa. Se puede ejecutar más de una vez.
--
-- QUÉ HACE: save_cell_items guarda la checklist de una celda en UNA sola
-- sentencia (insert … on conflict do update). Antes la app leía la fila y
-- luego hacía insert o update: dos guardados a la vez podían chocar en el
-- insert, o uno pisar al otro.
--   · Solo escribe items, status y completed_at: nunca session ni reflection.
--   · p_status lo calcula la app (regla de "hecho"); null = conservar el
--     estado guardado (tracks de sesiones). Una fila nueva empieza en 'empty'.
--   · Una celda que ya estaba 'done' conserva su primer completed_at.
--   · security invoker: corre con los permisos de quien llama, así que RLS
--     aplica igual que en un insert/update normal (cada usuario, sus filas).
--     El usuario sale del token de la petición (auth.uid()), no de un parámetro.
--   · Solo la puede ejecutar `authenticated` (no `anon` ni `public`).
--
-- CÓMO: Supabase → SQL Editor → New query → pega TODO este archivo → Run.
--
-- COMPROBAR:
--   select p.proname, p.prosecdef as security_definer, p.proconfig, p.proacl
--   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'public' and p.proname = 'save_cell_items';
--   → una fila, security_definer = false, proconfig = {search_path=""},
--     y en proacl aparece authenticated=X pero no anon ni =X (public).
-- ════════════════════════════════════════════════════════════════════════════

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
