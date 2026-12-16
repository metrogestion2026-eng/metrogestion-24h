-- Alpha75.28. La PA y su historial siempre pertenecen a la saliente.
insert into public.catalogo_tipos_etapa_hotel(codigo,nombre,orden,activo)
select 'CTC','CTC · Cambio de tractora por caducidad',coalesce(max(orden),0)+10,true
from public.catalogo_tipos_etapa_hotel;

alter table public.etapas_hotel add column ctc_destino_id uuid references public.vehiculos(id);
create unique index etapa_ctc_unica on public.etapas_hotel(registro_hotel_id)
where tipo_etapa='CTC' and not cancelado and estado <> 'anulada';

create table app_private.ctc_rutas_alpha75 (
 seguimiento_id uuid primary key, registro_id uuid not null, etapa_id uuid not null,
 saliente uuid not null, entrante uuid not null, reserva text not null,
 detalle jsonb not null, confirmado_por uuid not null, confirmado_en timestamptz not null default clock_timestamp(),
 solicitud text not null unique, check(saliente<>entrante)
);
revoke all on app_private.ctc_rutas_alpha75 from public,anon,authenticated;
alter table app_private.ctc_rutas_alpha75 enable row level security;

-- El editor y la copia diaria transmiten el DFM visible. Se valida contra Activos y se conserva la identidad por UUID.
create function app_private.ctc_etapa_alpha75() returns trigger language plpgsql security definer
set search_path=pg_catalog,public,app_private as $$
declare r public.registros_hotel%rowtype; v public.vehiculos%rowtype; d text; cerrado boolean;
begin
 if new.tipo_etapa is distinct from 'CTC' and coalesce(new.accion_sistema,'')<>'recuperar_y_liberar'
    and (tg_op='INSERT' or (old.tipo_etapa is distinct from 'CTC' and coalesce(old.accion_sistema,'')<>'recuperar_y_liberar')) then
    new.ctc_destino_id:=null; return new;
 end if;
 if tg_op='INSERT' and coalesce(current_setting('app.clonando_pizarra',true),'')='1' and new.tipo_etapa<>'CTC' then return new; end if;
 select * into strict r from public.registros_hotel where id=new.registro_hotel_id;
 select exists(select from app_private.ctc_rutas_alpha75 where seguimiento_id=r.seguimiento_id) into cerrado;
 if tg_op='UPDATE' and cerrado and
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
end $$;
revoke all on function app_private.ctc_etapa_alpha75() from public,anon,authenticated;
create trigger zz_ctc_etapa_alpha75 before insert or update on public.etapas_hotel
 for each row execute function app_private.ctc_etapa_alpha75();

create function app_private.ctc_rotulo_alpha75() returns trigger language plpgsql security definer
set search_path=pg_catalog,public,app_private as $$
begin
 if coalesce(current_setting('app.clonando_pizarra',true),'')='1' then return new; end if;
 if new.ctc_destino_id is not null or (tg_op='UPDATE' and old.ctc_destino_id is not null) then
   if tg_op='INSERT' or old.ctc_destino_id is distinct from new.ctc_destino_id then
     update public.etapas_hotel set nombre='Recuperar ruta y liberar reserva'
     where registro_hotel_id=new.registro_hotel_id and accion_sistema='recuperar_y_liberar'
       and not cancelado and estado not in ('realizada','anulada');
   end if;
 end if;
 return new;
end $$;
revoke all on function app_private.ctc_rotulo_alpha75() from public,anon,authenticated;
create trigger zz_ctc_rotulo_alpha75 after insert or update on public.etapas_hotel for each row execute function app_private.ctc_rotulo_alpha75();

create function app_private.ctc_guardia_alpha75() returns trigger language plpgsql security definer
set search_path=pg_catalog,public,app_private as $$
begin
 if old.estado is distinct from new.estado or old.vehiculo_sustituido is distinct from new.vehiculo_sustituido
   or old.vehiculo_reserva is distinct from new.vehiculo_reserva or old.retirado_hotel_activo is distinct from new.retirado_hotel_activo then
   if exists(select from app_private.ctc_rutas_alpha75 where seguimiento_id=old.seguimiento_id) then
     if new.estado<>'recuperado' or old.vehiculo_sustituido is distinct from new.vehiculo_sustituido or old.vehiculo_reserva is distinct from new.vehiculo_reserva or not new.retirado_hotel_activo then
       raise exception 'Revisión necesaria antes de reabrir una CTC confirmada.';
     end if;
   elsif exists(select from public.etapas_hotel where registro_hotel_id=new.id and ctc_destino_id is not null and not cancelado)
    and (new.estado in ('recuperado','reserva_liberada') or (not new.cancelado and new.retirado_hotel_activo)
      or old.vehiculo_sustituido is distinct from new.vehiculo_sustituido or old.vehiculo_reserva is distinct from new.vehiculo_reserva) then
     raise exception 'CTC pendiente. Confirma la recuperación con la tractora entrante.';
   end if;
 end if;
 return new;
end $$;
revoke all on function app_private.ctc_guardia_alpha75() from public,anon,authenticated;
create trigger zz_ctc_guardia_alpha75 before update on public.registros_hotel for each row execute function app_private.ctc_guardia_alpha75();
create function app_private.ctc_contexto_alpha75(p_registro uuid) returns jsonb language sql stable security definer
set search_path=pg_catalog,public,app_private as $$
 select jsonb_build_object('saliente',r.vehiculo_sustituido,'reserva',r.vehiculo_reserva,'entrante',v.dfm,
  'matricula',v.matricula,'version_ficha',r.version,'version_ctc',c.version,'etapa_ctc',c.id,
  'version_entrante',v.version,'version_saliente',s.version,'estado',c.estado,'pa',r.numero_parada)
 from public.registros_hotel r join public.etapas_hotel c on c.registro_hotel_id=r.id
 join public.vehiculos v on v.id=c.ctc_destino_id
 left join public.vehiculos s on s.dfm=r.vehiculo_sustituido
 where r.id=p_registro and c.tipo_etapa='CTC' and not c.cancelado and c.estado<>'anulada'
$$;
revoke all on function app_private.ctc_contexto_alpha75(uuid) from public,anon,authenticated;

-- Conservar las demás reglas de situación y el contexto de los hitos ya instalados.
do $patch$
declare f text;
begin
 f:=pg_get_functiondef('app_private.estado_t_pendiente_por_orden_alpha75(uuid)'::regprocedure);
 if strpos(f,'elsif v_tipo=''tramite'' then')=0 then raise exception 'Revisar el cálculo de estado'; end if;
 execute replace(f,'elsif v_tipo=''tramite'' then','elsif v_tipo in (''tramite'',''ctc'') then');
 f:=pg_get_functiondef('app_private.contexto_etapa_taller_alpha75(uuid)'::regprocedure);
 if strpos(f,'''nombre'',e.nombre,')=0 then raise exception 'Revisar el contexto de T'; end if;
 execute replace(f,'''nombre'',e.nombre,',$new$'nombre',e.nombre,
   'ctc',case when e.accion_sistema='recuperar_y_liberar' then app_private.ctc_contexto_alpha75(e.registro_hotel_id) end,$new$);
end $patch$;

create function app_private.confirmar_ctc_alpha75(p_etapa_id uuid,p_version integer,p_request_id text,p_confirmacion jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,app_private as $$
declare r public.registros_hotel%rowtype; e public.etapas_hotel%rowtype; v public.vehiculos%rowtype;
 s public.vehiculos%rowtype; ctx jsonb; resultado jsonb; motivo text;
begin
 if auth.uid() is null or public.dispositivo_autorizado() is not true or public.es_administrador_principal() is not true
  or public.puede_editar_modulo('activos') is not true then raise exception 'Se requiere autorización de Pizarra y Activos.'; end if;
 select * into strict e from public.etapas_hotel where id=p_etapa_id for update;
 select * into strict r from public.registros_hotel where id=e.registro_hotel_id for update;
 if e.accion_sistema is distinct from 'recuperar_y_liberar' or e.cancelado or e.estado in ('realizada','anulada')
   or e.version is distinct from p_version or r.cancelado or r.retirado_hotel_activo or r.tipo_sustituto is distinct from 'RESERVA'
   or not exists(select from public.pizarras where id=r.pizarra_id and estado='en_curso')
   or app_private.es_titular_continuidad_alpha75(r.seguimiento_id) is not true then
  raise exception 'La recuperación cambió o no pertenece a la Pizarra actual. Actualiza la ficha.';
 end if;
 perform 1 from public.etapas_hotel where registro_hotel_id=r.id order by id for update;
 if exists(select from public.etapas_hotel where registro_hotel_id=r.id and id<>e.id and not cancelado and estado not in ('realizada','anulada')) then
  raise exception 'Completa la CTC y las demás T pendientes antes de recuperar.';
 end if;
 perform 1 from public.vehiculos where dfm=r.vehiculo_sustituido or id in
   (select ctc_destino_id from public.etapas_hotel where registro_hotel_id=r.id and ctc_destino_id is not null) order by id for update;
 ctx:=app_private.ctc_contexto_alpha75(r.id);
 if ctx is null or ctx->>'estado' is distinct from 'realizada' or p_confirmacion is distinct from ctx then
   raise exception 'Ha cambiado la CTC. Verifica la entrega y vuelve a confirmar.';
 end if;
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
 values(r.seguimiento_id,r.id,e.id,s.id,v.id,r.vehiculo_reserva,ctx,auth.uid(),p_request_id);
 resultado:=app_private.marcar_t_realizada_rapida(e.id,p_version,p_request_id);
 if (resultado->>'ok') is distinct from 'true' or not exists(select from public.registros_hotel where id=r.id and estado='recuperado' and retirado_hotel_activo)
   or not exists(select from public.reservas_hotel where vehiculo_codigo=r.vehiculo_reserva and activo and estado in ('libre','disponible_con_pendientes')) then
   raise exception 'No se confirmó el cierre con liberación de la reserva. Se revierte la operación.';
 end if;
 motivo:=format('CTC · PA-%s · La ruta del %s pasa al %s (%s)',r.numero_parada,s.dfm,v.dfm,v.matricula);
 perform app_private.cambiar_estado_activo(s.id,s.version,false,motivo,p_request_id);
 if not exists(select from public.vehiculos where id=s.id and not activo and baja_manual_bloquea_sync) then raise exception 'Baja sin confirmar'; end if;
 return resultado||jsonb_build_object('efecto',format('Ruta recuperada con %s · %s liberado · %s en inactivos',v.dfm,r.vehiculo_reserva,s.dfm));
end $$;
revoke all on function app_private.confirmar_ctc_alpha75(uuid,integer,text,jsonb) from public,anon;
grant execute on function app_private.confirmar_ctc_alpha75(uuid,integer,text,jsonb) to authenticated;
create function public.confirmar_ctc_alpha75(p_etapa_id uuid,p_version integer,p_request_id text,p_confirmacion jsonb)
returns jsonb language sql security invoker set search_path=pg_catalog,app_private as $$
 select app_private.confirmar_ctc_alpha75(p_etapa_id,p_version,p_request_id,p_confirmacion)
$$;
revoke all on function public.confirmar_ctc_alpha75(uuid,integer,text,jsonb) from public,anon;
grant execute on function public.confirmar_ctc_alpha75(uuid,integer,text,jsonb) to authenticated;
notify pgrst,'reload schema';
