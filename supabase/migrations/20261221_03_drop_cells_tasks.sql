-- ════════════════════════════════════════════════════════════════════════════
-- GridMind · 20261221_03 · cells: borrar la columna legada `tasks`
--
-- ⚠️  EJECUTAR SOLO DESPUÉS DE DESPLEGAR perf/data-layer EN PRODUCCIÓN.  ⚠️
--
-- Hasta ese despliegue, el `main` de producción sigue escribiendo `tasks` en
-- cada guardado de una celda: si la columna ya no existe, esos guardados
-- fallan. El código nuevo ya no escribe `tasks`, y su lectura de respaldo
-- (`items ?? tasks`, con select *) funciona con la columna y sin ella.
--
-- ORDEN COMPLETO: 02 y 04 (antes de fusionar) → fusionar y desplegar →
--                 comprobar la app → 03 (este archivo).
--
-- QUÉ HACE: repite por seguridad el relleno de 02 (copiar `tasks` a `items`
-- donde `items` está vacío, sin pisar nada) y después borra la columna. Se
-- puede ejecutar más de una vez: si `tasks` ya no existe, no hace nada.
--
-- CÓMO: Supabase → SQL Editor → New query → pega TODO este archivo → Run.
--
-- COMPROBAR (debe dar 0 filas):
--   select column_name from information_schema.columns
--   where table_schema = 'public' and table_name = 'cells' and column_name = 'tasks';
-- ════════════════════════════════════════════════════════════════════════════

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public' and table_name = 'cells' and column_name = 'tasks'
  ) then
    execute 'update public.cells set items = tasks where items is null and tasks is not null';
  end if;
end
$$;

alter table public.cells drop column if exists tasks;
