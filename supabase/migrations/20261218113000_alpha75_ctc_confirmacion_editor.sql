-- Apoyo a formularios 75.30 abiertos y guardado confirmado desde 75.31.
create table if not exists app_private.ctc_editor_autorizado75(
 registro uuid primary key, contexto jsonb not null, recuperacion uuid not null, version_rec integer not null,
 inicio timestamptz not null, fin timestamptz not null, caduca timestamptz not null, check(inicio<=fin));
revoke all on app_private.ctc_editor_autorizado75 from public,anon,authenticated;
alter table app_private.ctc_editor_autorizado75 enable row level security;
CREATE OR REPLACE FUNCTION app_private.ctc_etapa_alpha75()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app_private'
AS $function$
declare r public.registros_hotel%rowtype; v public.vehiculos%rowtype; d text; cerrado boolean;
begin
 if new.tipo_etapa is distinct from 'CTC' and coalesce(new.accion_sistema,'')<>'recuperar_y_liberar'
    and (tg_op='INSERT' or (old.tipo_etapa is distinct from 'CTC' and coalesce(old.accion_sistema,'')<>'recuperar_y_liberar')) then
    new.ctc_destino_id:=null; return new;
 end if;
 if tg_op='INSERT' and coalesce(current_setting('app.clonando_pizarra',true),'')='1' and new.tipo_etapa<>'CTC' then return new; end if;
 select * into strict r from public.registros_hotel where id=new.registro_hotel_id;
 select exists(select from app_private.ctc_rutas_alpha75 where seguimiento_id=r.seguimiento_id) into cerrado;
 if tg_op='UPDATE' and cerrado and not (
   new.estado='realizada' and not new.cancelado and not old.cancelado and old.estado<>'anulada'
   and (old.tipo_etapa,old.accion_sistema,old.nombre,old.registro_hotel_id,old.ctc_destino_id)
    is not distinct from (new.tipo_etapa,new.accion_sistema,new.nombre,new.registro_hotel_id,new.ctc_destino_id)
   and exists(select 1 from app_private.ctc_rutas_alpha75 k where k.registro_id=old.registro_hotel_id and k.confirmado_por=auth.uid() and k.xmin=pg_current_xact_id()::xid and (k.etapa_id=old.id or k.detalle->>'etapa_ctc'=old.id::text))
 ) and
   (old.tipo_etapa,old.accion_sistema,old.cancelado,old.estado,old.nombre,old.registro_hotel_id,old.ctc_destino_id)
   is distinct from (new.tipo_etapa,new.accion_sistema,new.cancelado,new.estado,new.nombre,new.registro_hotel_id,new.ctc_destino_id) then
   raise exception 'CTC ya confirmado. Revisar la baja y la asignación antes de rectificar.';
 end if;
 if new.tipo_etapa='CTC' and not new.cancelado and new.estado<>'anulada' then
   d:=substring(new.nombre from ' → ([0-9]{1,10})$');
   if d is null or d in (r.vehiculo_sustituido,r.vehiculo_reserva) or coalesce(new.accion_sistema,'')<>'' then
     raise exception 'CTC requiere una tractora entrante distinta de la saliente y de la reserva.';
   end if;
   if tg_op='UPDATE' and old.ctc_destino_id is not null and old.nombre=new.nombre then
     new.ctc_destino_id:=old.ctc_destino_id; return new;
   end if;
   select * into v from public.vehiculos where dfm=d;
   if not found then raise exception 'La tractora entrante no figura en Activos.'; end if;
   if not v.activo or v.reserva or v.clase_vehiculo is distinct from 'tractora' or v.categoria<>'DFM'
     or not exists(select from public.vehiculos where dfm=r.vehiculo_sustituido and clase_vehiculo='tractora' and activo)
     or coalesce(r.vehiculo_reserva,'')='' or r.tipo_sustituto is distinct from 'RESERVA' then
     raise exception 'Comprueba las dos tractoras activas y la reserva real de la CTC.';
   end if;
   new.ctc_destino_id:=v.id;
   new.nombre:='CTC · Cambio de tractora por caducidad → '||v.dfm;
 else
   new.ctc_destino_id:=null;
 end if;
 if new.accion_sistema='recuperar_y_liberar' and not new.cancelado then
   select a.dfm into d from public.etapas_hotel c join public.vehiculos a on a.id=c.ctc_destino_id
    where c.registro_hotel_id=r.id and not c.cancelado and c.tipo_etapa='CTC' and c.estado<>'anulada';
   if found then
     if new.estado='realizada' and not cerrado then raise exception 'Confirma la entrega y la recuperación CTC desde la Pizarra.'; end if;
     new.nombre:='Recuperar ruta con '||d||' y liberar '||r.vehiculo_reserva;
   end if;
 end if;
 return new;
end $function$
;
CREATE OR REPLACE FUNCTION app_private.ctc_guardia_alpha75()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app_private'
AS $function$
begin
 if old.estado is distinct from new.estado or old.vehiculo_sustituido is distinct from new.vehiculo_sustituido
   or old.vehiculo_reserva is distinct from new.vehiculo_reserva or old.retirado_hotel_activo is distinct from new.retirado_hotel_activo then
   if exists(select from app_private.ctc_rutas_alpha75 where seguimiento_id=old.seguimiento_id) then
     if (new.estado<>'recuperado' or old.vehiculo_sustituido is distinct from new.vehiculo_sustituido or old.vehiculo_reserva is distinct from new.vehiculo_reserva or not new.retirado_hotel_activo) and not (
       old.vehiculo_sustituido is not distinct from new.vehiculo_sustituido and old.vehiculo_reserva is not distinct from new.vehiculo_reserva
       and not new.cancelado and exists(select from app_private.ctc_rutas_alpha75 k where k.registro_id=old.id and k.confirmado_por=auth.uid() and k.xmin=pg_current_xact_id()::xid)
     ) then
       raise exception 'Revisión necesaria antes de reabrir una CTC confirmada.';
     end if;
   elsif exists(select from public.etapas_hotel where registro_hotel_id=new.id and ctc_destino_id is not null and not cancelado)
    and (new.estado in ('recuperado','reserva_liberada') or (not new.cancelado and new.retirado_hotel_activo)
      or old.vehiculo_sustituido is distinct from new.vehiculo_sustituido or old.vehiculo_reserva is distinct from new.vehiculo_reserva) then
     raise exception 'CTC pendiente. Confirma la recuperación con la tractora entrante.';
   end if;
 end if;
 return new;
end $function$
;
create or replace function app_private.hora_ctc_editor75(valor text)
returns timestamptz language sql stable strict set search_path='pg_catalog' set timezone='Europe/Madrid'
as $$ select case when valor ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[Tt ][0-9]{2}:[0-9]{2}(:[0-9]{2}([.][0-9]+)?)?([Zz]|[+-][0-9]{2}(:?[0-9]{2})?)?$' then valor::timestamptz end $$;
revoke all on function app_private.hora_ctc_editor75(text) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION app_private.obtener_ficha_hotel_edicion_alpha72(p_registro_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app_private'
AS $function$
declare
  v_detail jsonb;
  v_seguimiento_id uuid;
  v_modelo text;
  v_recovery boolean;
  v_complete boolean:=false;
  v_conflict text;
begin
  v_detail := app_private.obtener_ficha_hotel_edicion_alpha71(p_registro_id);
  v_seguimiento_id := nullif(v_detail #>> '{ficha,seguimiento_id}', '')::uuid;
  select m.modelo into v_modelo from app_private.hotel_flujo_modelo m where m.seguimiento_id=v_seguimiento_id;
  v_detail := jsonb_set(v_detail, '{ficha,modelo_flujo_taller}', to_jsonb(coalesce(v_modelo,'legacy')), true);
  v_detail := jsonb_set(v_detail, '{catalogos,modalidades_operativas}', coalesce((
    select jsonb_agg(jsonb_build_object(
      'codigo', c.codigo,
      'nombre', c.nombre,
      'comportamiento', c.comportamiento,
      'orden', c.orden
    ) order by c.orden, c.nombre)
    from public.catalogo_modalidades_operativas_hotel c
    where c.activo = true
  ), '[]'::jsonb), true);
  begin
    v_recovery:=app_private.modalidad_hotel_requiere_recuperacion(p_registro_id);
    if not v_recovery then v_complete:=app_private.cierre_sin_recuperacion_completo_rec001(p_registro_id); end if;
  exception when check_violation then v_recovery:=null; v_conflict:=sqlerrm;
  end;
  v_detail:=jsonb_set(v_detail,'{ficha,rec001}',jsonb_build_object('regla','REC-001','registro_id',p_registro_id,'modalidad',v_detail#>>'{ficha,modalidad_operativa}','requiere_recuperacion',v_recovery,'cierre_confirmable',v_complete,'conflicto',v_conflict),true);
  if exists(select from public.etapas_hotel where registro_hotel_id=p_registro_id and ctc_destino_id is not null and not cancelado) then
    v_detail:=v_detail||jsonb_build_object('ctc_editor',app_private.ctc_contexto_alpha75(p_registro_id));
  end if;
  return jsonb_set(
    v_detail,
    '{anotaciones_manuales}',
    app_private.anotaciones_manuales_hotel_json(v_seguimiento_id),
    true
  );
end;
$function$
;
CREATE OR REPLACE FUNCTION app_private.guardar_ficha_hotel_edicion_alpha73(p_registro_id uuid, p_version integer, p_ficha jsonb, p_etapas jsonb, p_identidad jsonb, p_request_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app_private'
AS $function$
declare
  v_actual public.registros_hotel%rowtype;
  v_etapa jsonb;
  v_trabajo jsonb;
  firma_ctc jsonb:=p_ficha->'confirmacion_ctc';
  v_saved jsonb; a app_private.ctc_editor_autorizado75%rowtype; rec jsonb; cierre boolean:=false;
  r public.registros_hotel%rowtype; e public.etapas_hotel%rowtype; v public.vehiculos%rowtype;
 s public.vehiculos%rowtype; ctx jsonb; resultado jsonb; motivo text;
begin
  if auth.uid() is null
    or not public.usuario_activo()
    or not public.dispositivo_autorizado()
    or not public.puede_editar_modulo('hotel') then
    raise exception 'No tienes permiso para modificar Hotel'
      using errcode = '42501';
  end if;

  if jsonb_typeof(p_identidad) <> 'object'
    or octet_length(p_identidad::text) > 4000 then
    raise exception 'La identidad de la ficha no es válida'
      using errcode = '22023';
  end if;
  if jsonb_typeof(p_etapas) <> 'array' then
    raise exception 'La lista de T no es válida'
      using errcode = '22023';
  end if;

  select reg_base.* into v_actual
  from public.registros_hotel reg_base
  where reg_base.id = p_registro_id
  for update;
  if not found then
    raise exception 'Ficha de Hotel no encontrada'
      using errcode = 'P0002';
  end if;

  if coalesce(p_identidad->>'registro_id', '') <> v_actual.id::text
    or coalesce(p_identidad->>'seguimiento_id', '') <> v_actual.seguimiento_id::text
    or coalesce(p_identidad->>'pizarra_id', '') <> v_actual.pizarra_id::text
    or btrim(coalesce(p_identidad->>'numero_parada', ''))
         <> btrim(coalesce(v_actual.numero_parada, ''))
    or upper(btrim(coalesce(p_identidad->>'vehiculo_sustituido', '')))
         <> upper(btrim(coalesce(v_actual.vehiculo_sustituido, '')))
    or upper(btrim(coalesce(p_identidad->>'matricula_sustituido', '')))
         <> upper(btrim(coalesce(v_actual.matricula_sustituido, ''))) then
    raise exception 'La identidad de la ficha ha cambiado. Cierra y vuelve a abrirla antes de guardar.'
      using errcode = '40001';
  end if;

  for v_etapa in select value from jsonb_array_elements(p_etapas) loop
    if nullif(v_etapa->>'id', '') is not null
      and not exists (
        select 1
        from public.etapas_hotel eta_base
        where eta_base.id::text = v_etapa->>'id'
          and eta_base.registro_hotel_id = p_registro_id
      ) then
      raise exception 'Una T no pertenece a la ficha abierta. Recarga antes de guardar.'
        using errcode = '40001';
    end if;

    if jsonb_typeof(coalesce(v_etapa->'trabajos', '[]'::jsonb)) <> 'array' then
      raise exception 'La lista de trabajos de una T no es válida'
        using errcode = '22023';
    end if;
    for v_trabajo in
      select value
      from jsonb_array_elements(coalesce(v_etapa->'trabajos', '[]'::jsonb))
    loop
      if nullif(v_trabajo->>'id', '') is not null
        and not exists (
          select 1
          from public.trabajos_etapa_hotel t
          join public.etapas_hotel eta_base on eta_base.id = t.etapa_hotel_id
          where t.id::text = v_trabajo->>'id'
            and t.etapa_hotel_id::text = v_etapa->>'id'
            and eta_base.registro_hotel_id = p_registro_id
        ) then
        raise exception 'Un trabajo no pertenece a la T y ficha abiertas. Recarga antes de guardar.'
          using errcode = '40001';
      end if;
    end loop;
  end loop;

  if firma_ctc is not null then
    p_ficha:=p_ficha-'confirmacion_ctc';
    if firma_ctc->>'accion' is distinct from 'entregar_recuperar_liberar'
       or jsonb_typeof(firma_ctc->'contexto') is distinct from 'object' then
      raise exception 'Confirma la entrega y la recuperación CTC antes de guardar.';
    end if;
    a.contexto:=firma_ctc->'contexto';
    a.recuperacion:=(firma_ctc->>'id')::uuid;
    a.version_rec:=(firma_ctc->>'version')::integer;
    select value into strict rec from jsonb_array_elements(p_etapas) where value->>'id'=a.recuperacion::text;
    if rec->>'estado' is distinct from 'realizada' or (rec->>'cancelado')::boolean is not false
       or rec->>'fecha_inicio_real' is distinct from firma_ctc->>'inicio'
       or rec->>'fecha_fin_real' is distinct from firma_ctc->>'fin'
       or rec->>'fecha_real' is distinct from firma_ctc->>'realizada' then
      raise exception 'Ha cambiado la recuperación CTC. Revisa las fechas.';
    end if;
    a.inicio:=app_private.hora_ctc_editor75(rec->>'fecha_inicio_real');
    a.fin:=app_private.hora_ctc_editor75(rec->>'fecha_fin_real');
    if a.inicio is null or a.fin is null or a.inicio>a.fin or a.fin>clock_timestamp()
       or app_private.hora_ctc_editor75(rec->>'fecha_real') is distinct from a.fin then
      raise exception 'Revisa el inicio y fin reales de la recuperación CTC. Fin y fecha realizada deben coincidir.';
    end if;
    cierre:=true;
  else
  select * into a from app_private.ctc_editor_autorizado75 where registro=p_registro_id and caduca>clock_timestamp() for update;
  if found then
    select value into rec from jsonb_array_elements(p_etapas) where value->>'id'=a.recuperacion::text;
    cierre:=coalesce(rec->>'estado'='realizada',false);
  end if;
  end if;
  if cierre then
    if public.es_administrador_principal() is not true or public.puede_editar_modulo('activos') is not true then raise exception 'Se requiere autorización de Pizarra y Activos.'; end if;
    r:=v_actual;
    select * into strict e from public.etapas_hotel where id=a.recuperacion and registro_hotel_id=r.id for update;
    if r.version is distinct from p_version or e.version is distinct from a.version_rec or (rec->>'version')::integer is distinct from a.version_rec
    or e.accion_sistema is distinct from 'recuperar_y_liberar' or e.cancelado or e.estado in ('realizada','anulada')
    or r.cancelado or r.retirado_hotel_activo or r.tipo_sustituto is distinct from 'RESERVA'
    or not exists(select from public.pizarras where id=r.pizarra_id and estado='en_curso')
    or app_private.es_titular_continuidad_alpha75(r.seguimiento_id) is not true then raise exception 'La ficha o su recuperación han cambiado.'; end if;
    perform 1 from public.etapas_hotel where registro_hotel_id=r.id order by id for update;
    perform 1 from public.vehiculos where dfm=r.vehiculo_sustituido or id in
   (select ctc_destino_id from public.etapas_hotel where registro_hotel_id=r.id and ctc_destino_id is not null) order by id for update;
 ctx:=app_private.ctc_contexto_alpha75(r.id);

    if ctx is null or ctx is distinct from a.contexto or not exists(select from jsonb_array_elements(p_etapas) t where t->>'id'=ctx->>'etapa_ctc' and t->>'estado'='realizada' and t->>'tipo_etapa'='CTC' and not (t->>'cancelado')::boolean) then raise exception 'Comprueba que la T de cambio está realizada y que se mantienen los vehículos confirmados.'; end if;
    select * into strict s from public.vehiculos where dfm=r.vehiculo_sustituido;
 select * into strict v from public.vehiculos where dfm=ctx->>'entrante';
 if not s.activo or not v.activo or s.reserva or v.reserva or s.clase_vehiculo is distinct from 'tractora'
   or v.clase_vehiculo is distinct from 'tractora' or v.dfm in (s.dfm,r.vehiculo_reserva)
   or btrim(s.matricula) is distinct from btrim(r.matricula_sustituido)
   or exists(select from public.registros_hotel z where z.pizarra_id=r.pizarra_id and z.id<>r.id and not z.cancelado
     and not z.retirado_hotel_activo and (v.dfm in (z.vehiculo_sustituido,z.vehiculo_reserva) or z.vehiculo_reserva=r.vehiculo_reserva))
   or exists(select from public.activaciones_24h where dfm=v.dfm and estado not in ('cerrada','anulada')) then
   raise exception 'Las tractoras o la reserva no están disponibles para este cambio.';
 end if;
 perform 1 from public.reservas_hotel where vehiculo_codigo=r.vehiculo_reserva and activo and estado='ocupada'
   and btrim(matricula)=btrim(r.matricula_reserva) for update;
 if not found then raise exception 'Revisa la reserva ocupada y su matrícula.'; end if;
 insert into app_private.ctc_rutas_alpha75(seguimiento_id,registro_id,etapa_id,saliente,entrante,reserva,detalle,confirmado_por,solicitud)
 values(r.seguimiento_id,r.id,e.id,s.id,v.id,r.vehiculo_reserva,ctx||jsonb_build_object('inicio_recuperacion',a.inicio,'fin_recuperacion',a.fin,'origen','editor'),auth.uid(),p_request_id);

  end if;
  v_saved := app_private.guardar_ficha_hotel_edicion_alpha72(
    p_registro_id,
    p_version,
    p_ficha,
    p_etapas,
    p_request_id
  );
  if cierre then
   if not exists(select from public.etapas_hotel where id=e.id and registro_hotel_id=r.id and estado='realizada' and not cancelado
      and fecha_inicio_real=a.inicio and fecha_fin_real=a.fin and fecha_real=a.fin)
   or not exists(select from public.etapas_hotel where id=(ctx->>'etapa_ctc')::uuid and registro_hotel_id=r.id and estado='realizada' and not cancelado and ctc_destino_id=v.id and coalesce(fecha_real,fecha_fin_real)<=a.fin)
   or exists(select from public.etapas_hotel where registro_hotel_id=r.id and not cancelado and estado not in ('realizada','anulada'))
   or not exists(select from public.registros_hotel where id=r.id and seguimiento_id=r.seguimiento_id and estado='recuperado' and retirado_hotel_activo and not cancelado and vehiculo_sustituido=s.dfm and vehiculo_reserva=r.vehiculo_reserva and numero_parada=r.numero_parada)
   or not exists(select from public.reservas_hotel where vehiculo_codigo=r.vehiculo_reserva and activo and estado in ('libre','disponible_con_pendientes')) then
    raise exception 'CTC sin cerrar. Verifica las fechas reales de ambas T y la liberación. No se guardaron cambios.';
   end if;
   motivo:=format('CTC · PA-%s · La ruta del %s pasa al %s (%s)',r.numero_parada,s.dfm,v.dfm,v.matricula);
 perform app_private.cambiar_estado_activo(s.id,s.version,false,motivo,p_request_id);
 if not exists(select from public.vehiculos where id=s.id and not activo and baja_manual_bloquea_sync) then raise exception 'Baja sin confirmar'; end if;

   delete from app_private.ctc_editor_autorizado75 where registro=r.id;
  end if;
  return v_saved || jsonb_build_object('identidad_validada', true);
end;
$function$
;