-- ════════════════════════════════════════════════════════════════════════════
-- GridMind · 20261221_02 · cells: copiar la lista legada `tasks` a `items`
--
-- CUÁNDO: ANTES de fusionar perf/data-layer. Es segura en cualquier momento,
-- también con el `main` actual en producción (que escribe las dos columnas).
--
-- QUÉ HACE: el código nuevo lee y escribe solo `items`. Las filas que tienen
-- la lista únicamente en `tasks` (items vacío = null) la copian a `items`.
--   · Nunca pisa un `items` que ya tenga valor.
--   · Se puede ejecutar las veces que haga falta: la segunda vez no cambia nada.
--   · Si la columna `tasks` ya no existe (20261221_03), no hace nada.
--   · Crea `items` si un esquema muy antiguo no la tuviera.
--
-- CÓMO: Supabase → SQL Editor → New query → pega TODO este archivo → Run.
--
-- COMPROBAR (debe dar 0 mientras exista `tasks`):
--   select count(*) from public.cells where items is null and tasks is not null;
-- ════════════════════════════════════════════════════════════════════════════

alter table public.cells add column if not exists items jsonb;

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public' and table_name = 'cells' and column_name = 'tasks'
  ) then
    -- SQL dinámico: así el bloque no depende de que `tasks` exista.
    execute 'update public.cells set items = tasks where items is null and tasks is not null';
  end if;
end
$$;
