begin;

insert into public.catalogo_tipos_etapa_hotel (codigo, nombre, orden, activo)
values ('recuperar_ruta', 'Recuperar ruta y liberar reserva', 40, true)
on conflict (codigo) do update set nombre = excluded.nombre, activo = true;

create function app_private.clasificar_t_recuperacion_alpha75()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  if new.accion_sistema is distinct from 'recuperar_y_liberar'
     or new.cancelado or new.estado = 'anulada'
     or current_setting('app.clonando_pizarra', true) = '1' then
    return new;
  end if;

  -- Clasificar en la propia escritura. No reescribir fichas históricas
  -- ni reclasificar una T antigua por cambiarle una nota o la posición.
  if tg_op = 'INSERT'
     or old.accion_sistema is distinct from new.accion_sistema
     or old.tipo_etapa is distinct from new.tipo_etapa
     or (new.estado = 'realizada' and old.estado is distinct from new.estado) then
    new.tipo_etapa := 'recuperar_ruta';
  end if;
  return new;
end;
$function$;

revoke all on function app_private.clasificar_t_recuperacion_alpha75()
  from public, anon, authenticated;

-- Se ejecuta después de etapas_hotel_accion_sistema, que resuelve la
-- acción operativa, y antes de las comprobaciones y el guardado de la fila.
create trigger etapas_hotel_clasificar_recuperacion_alpha75
before insert or update of nombre, accion_sistema, tipo_etapa, estado
on public.etapas_hotel
for each row execute function app_private.clasificar_t_recuperacion_alpha75();

commit;
