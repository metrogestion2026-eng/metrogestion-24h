-- Alpha75.29. El taller posterior requiere su propia PA. Se conserva la reserva
-- de la cabecera hasta recuperación o continuidad explícita. Incluye la corrección
-- de movimiento y la copia diaria aplicada al cierre 24H de Alpha75.28.
CREATE OR REPLACE FUNCTION app_private.actualizar_fecha_movimiento_hotel_alpha75()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app_private'
AS $function$
declare
  v_registro_id uuid;
  v_movimiento timestamptz;
  v_actual timestamptz;
  v_prev_guard text;
  v_prev_origin text;
begin
  if tg_op = 'DELETE' then
    return null;
  end if;

  -- El fin del auxilio no cambia la fecha de entrada de la PA.
  if tg_op = 'UPDATE' and new.estado = 'realizada'
     and current_setting('app.sit24h_cierre_controlado',true) = '1'
     and current_setting('app.reconciliando_etapas',true) = '1'
     and (lower(btrim(new.tipo_etapa)) = '24h' or
          (lower(btrim(new.tipo_etapa)) = 'otro' and
          regexp_replace(upper(translate(coalesce(new.nombre,''),'ÁÉÍÓÚÜÑáéíóúüñ','AEIOUUNaeiouun')),'[^A-Z0-9]+','','g')
          in ('24H','24HAVERIA','AVERIA24H','ASISTENCIA24H'))) then
    return null;
  end if;

  v_registro_id := new.registro_hotel_id;
  if v_registro_id is null then
    return null;
  end if;

  select max(m.ts)
  into v_movimiento
  from public.etapas_hotel e
  cross join lateral (
    values (e.fecha_inicio_real), (e.fecha_fin_real), (e.fecha_real)
  ) as m(ts)
  where e.registro_hotel_id = v_registro_id
    and not e.cancelado
    and m.ts is not null;

  if v_movimiento is null then
    return null;
  end if;

  select r.fecha_entrada
  into v_actual
  from public.registros_hotel r
  where r.id = v_registro_id;

  if not found
     or (v_actual is not null and v_actual >= v_movimiento) then
    return null;
  end if;

  v_prev_guard := current_setting('app.situacion_operativa_hotel', true);
  v_prev_origin := current_setting('app.audit_origin', true);

  perform set_config('app.situacion_operativa_hotel','1',true);
  if nullif(v_prev_origin,'') is null then
    perform set_config(
      'app.audit_origin',
      'metrogestion-r1-movimiento-hotel',
      true
    );
  end if;

  update public.registros_hotel
  set fecha_entrada = v_movimiento,
      modificado_por = coalesce(auth.uid(), modificado_por, creado_por)
  where id = v_registro_id
    and (fecha_entrada is null or fecha_entrada < v_movimiento);

  perform set_config(
    'app.situacion_operativa_hotel',
    coalesce(v_prev_guard,''),
    true
  );
  perform set_config(
    'app.audit_origin',
    coalesce(v_prev_origin,''),
    true
  );

  return null;
end;
$function$
;

CREATE OR REPLACE FUNCTION app_private.proteger_cierre_24h_paradas002()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app_private'
AS $function$
BEGIN
  IF NEW.resultado='taller_otro_expediente' AND NEW.estado='cerrada'
    AND (NEW.reparado_carretera OR NEW.estado_operativo_confirmado OR NEW.trasladado_taller) THEN
    RAISE EXCEPTION 'El cierre con otro expediente no acredita reparación ni traslado en grúa';
  END IF;
  IF NEW.estado<>'cerrada' THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND ROW(NEW.estado,NEW.resultado,NEW.fecha_activacion,NEW.hora_activacion,
      NEW.fecha_fin_reparacion,NEW.hora_fin_reparacion,NEW.estado_operativo_confirmado)
      IS NOT DISTINCT FROM ROW(OLD.estado,OLD.resultado,OLD.fecha_activacion,OLD.hora_activacion,
      OLD.fecha_fin_reparacion,OLD.hora_fin_reparacion,OLD.estado_operativo_confirmado) THEN RETURN NEW; END IF;
  IF NEW.resultado NOT IN ('operativo_reparado','trasladado_taller','necesita_sustitucion','taller_otro_expediente')
     OR NEW.fecha_activacion IS NULL OR NEW.hora_activacion IS NULL
     OR NEW.fecha_fin_reparacion IS NULL OR NEW.hora_fin_reparacion IS NULL THEN
    RAISE EXCEPTION 'PARADAS-002: un cierre 24H necesita resultado y fechas reales completos' USING ERRCODE='23514';
  END IF;
  IF ((NEW.fecha_fin_reparacion+NEW.hora_fin_reparacion) AT TIME ZONE 'Europe/Madrid')
      < ((NEW.fecha_activacion+NEW.hora_activacion) AT TIME ZONE 'Europe/Madrid') THEN
    RAISE EXCEPTION 'PARADAS-002: el fin real no puede preceder a la activación' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END
$function$
;

CREATE OR REPLACE FUNCTION app_private.asistencia_24h_finalizada_sit001(p_registro_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'app_private'
AS $function$
SELECT EXISTS(SELECT 1 FROM public.activaciones_24h a
  WHERE (a.registro_hotel_id=p_registro_id OR a.seguimiento_hotel_id=(SELECT r.seguimiento_id FROM public.registros_hotel r WHERE r.id=p_registro_id))
    AND a.estado='cerrada' AND a.estado_seguimiento='realizada'
    AND a.resultado IN ('operativo_reparado','trasladado_taller','necesita_sustitucion','taller_otro_expediente')
    AND a.fecha_activacion IS NOT NULL AND a.hora_activacion IS NOT NULL
    AND a.fecha_fin_reparacion IS NOT NULL AND a.hora_fin_reparacion IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM public.activaciones_24h a
  WHERE (a.registro_hotel_id=p_registro_id OR a.seguimiento_hotel_id=(SELECT r.seguimiento_id FROM public.registros_hotel r WHERE r.id=p_registro_id))
    AND a.estado='abierta');
$function$
;

CREATE OR REPLACE FUNCTION app_private.guardar_activacion_24h(p_id uuid, p_payload jsonb, p_request_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app_private'
AS $function$
declare
  v_actor uuid := auth.uid();
  v_id uuid;
  v_version integer;
  v_dfm text := btrim(coalesce(p_payload->>'dfm',''));
  v_matricula text := upper(btrim(coalesce(p_payload->>'matricula','')));
  v_vehicle uuid;
  v_existing public.activaciones_24h%rowtype;
  v_primary boolean := public.es_administrador_principal();
  v_resultado text := coalesce(nullif(btrim(p_payload->>'resultado'),''),'seguimiento_abierto');
  v_operativo boolean := coalesce((p_payload->>'estado_operativo_confirmado')::boolean,false);
  v_fecha_activacion date := coalesce(
    nullif(p_payload->>'fecha_activacion','')::date,
    (clock_timestamp() at time zone 'Europe/Madrid')::date
  );
  v_fecha_fin_reparacion date := nullif(p_payload->>'fecha_fin_reparacion','')::date;
  v_hora_fin_reparacion time := nullif(p_payload->>'hora_fin_reparacion','')::time;
  v_estado text;
  v_completada boolean := v_resultado='operativo_reparado'
    or coalesce(p_payload->>'estado_seguimiento','')='realizada';
  v_hora_activacion time := nullif(p_payload->>'hora_activacion','')::time;
  v_peticion app_private.activacion_24h_peticion_paradas002%rowtype;
begin
  if v_actor is null
     or not public.dispositivo_autorizado()
     or not public.puede_editar_modulo('activar24h') then
    raise exception 'No tienes permiso para activar 24H';
  end if;
  if p_request_id is null or p_request_id !~ '^[A-Za-z0-9_-]{8,80}$' then
    raise exception 'Identificador de guardado no válido';
  end if;
  if p_id is null then
    perform pg_advisory_xact_lock(hashtextextended('MG75-PARADAS-002:request:'||v_actor::text||':'||p_request_id,0));
    select * into v_peticion from app_private.activacion_24h_peticion_paradas002
      where actor_id=v_actor and request_id=p_request_id;
    if found then
      if v_peticion.payload_sha256<>encode(sha256(convert_to(p_payload::text,'UTF8')),'hex') then
        raise exception 'PARADAS-002: la petición de alta ya existe con otros datos; revisa la asistencia creada';
      end if;
      select * into strict v_existing from public.activaciones_24h where id=v_peticion.activacion_id;
      return jsonb_build_object('ok',true,'id',v_existing.id,'version',v_existing.version,
        'estado',v_existing.estado,'estado_seguimiento',v_existing.estado_seguimiento,
        'resultado',v_existing.resultado,'reutilizada',true);
    end if;
  end if;
  if v_dfm = '' then raise exception 'Debes indicar el DFM'; end if;
  if btrim(coalesce(p_payload->>'averia','')) = '' then raise exception 'Debes describir la avería'; end if;

  if v_resultado='taller_otro_expediente' and (not v_completada or p_id is null) then
    raise exception 'Selecciona una asistencia abierta para cerrarla con otro expediente';
  end if;
  if v_completada then
    if v_resultado not in ('operativo_reparado','trasladado_taller','necesita_sustitucion','taller_otro_expediente') then
      raise exception 'PARADAS-002: indica el resultado real antes de finalizar la asistencia';
    end if;
    if nullif(p_payload->>'fecha_activacion','') is null or v_hora_activacion is null
       or v_fecha_fin_reparacion is null or v_hora_fin_reparacion is null then
      raise exception 'PARADAS-002: indica las fechas y horas reales de activación y fin de asistencia';
    end if;
    if ((v_fecha_fin_reparacion+v_hora_fin_reparacion) at time zone 'Europe/Madrid')
       < ((v_fecha_activacion+v_hora_activacion) at time zone 'Europe/Madrid') then
      raise exception 'PARADAS-002: el fin real no puede preceder a la activación';
    end if;
    if v_resultado='trasladado_taller' and btrim(coalesce(p_payload->>'taller_traslado',''))='' then
      raise exception 'PARADAS-002: indica el taller del traslado realizado';
    end if;
  end if;

  if v_resultado = 'operativo_reparado' then
    if not v_operativo then
      raise exception 'Debes confirmar que el vehículo está operativo y reparado';
    end if;
    if v_fecha_fin_reparacion is null then
      raise exception 'Debes indicar la fecha de fin de reparación';
    end if;
    if v_hora_fin_reparacion is null then
      raise exception 'Debes indicar la hora de fin de reparación';
    end if;
    v_estado := 'cerrada';
  else
    v_estado := case when v_completada then 'cerrada' else 'abierta' end;
  end if;

  select id into v_vehicle
  from public.vehiculos
  where dfm = v_dfm
  limit 1;

  perform set_config('app.request_id', p_request_id, true);
  perform set_config('app.audit_origin', 'metrogestion-r1-activar-24h', true);

  if p_id is null then
    if v_fecha_fin_reparacion is not null and v_fecha_fin_reparacion < v_fecha_activacion then
      raise exception 'La fecha de fin no puede ser anterior a la activación';
    end if;

    insert into public.activaciones_24h(
      dfm,matricula,vehiculo_id,marca,modelo,bastidor,upc,km_actual,contrato_km,fin_contrato_fecha,cobertura_ok,
      conductor,telefono_conductor,ubicacion_tipo,ubicacion_referencia,carretera,punto_km,sentido,averia,codigo_alarma,color_alarma,semirremolque,carga,
      numero_caso,fecha_activacion,hora_activacion,eta_tecnico,proveedor,tecnico_llegado,hora_llegada,diagnostico_confirmado,diagnostico,reparado_carretera,trasladado_taller,taller_traslado,estado_operativo_confirmado,fecha_fin_reparacion,hora_fin_reparacion,resultado,estado,
      creado_por,modificado_por
    ) values(
      v_dfm,v_matricula,v_vehicle,upper(btrim(coalesce(p_payload->>'marca',''))),btrim(coalesce(p_payload->>'modelo','')),upper(btrim(coalesce(p_payload->>'bastidor',''))),upper(btrim(coalesce(p_payload->>'upc',''))),
      nullif(p_payload->>'km_actual','')::integer,nullif(p_payload->>'contrato_km','')::integer,nullif(p_payload->>'fin_contrato_fecha','')::date,coalesce((p_payload->>'cobertura_ok')::boolean,false),
      btrim(coalesce(p_payload->>'conductor','')),btrim(coalesce(p_payload->>'telefono_conductor','')),btrim(coalesce(p_payload->>'ubicacion_tipo','')),btrim(coalesce(p_payload->>'ubicacion_referencia','')),btrim(coalesce(p_payload->>'carretera','')),btrim(coalesce(p_payload->>'punto_km','')),btrim(coalesce(p_payload->>'sentido','')),btrim(coalesce(p_payload->>'averia','')),btrim(coalesce(p_payload->>'codigo_alarma','')),btrim(coalesce(p_payload->>'color_alarma','')),upper(btrim(coalesce(p_payload->>'semirremolque',''))),btrim(coalesce(p_payload->>'carga','')),
      btrim(coalesce(p_payload->>'numero_caso','')),v_fecha_activacion,nullif(p_payload->>'hora_activacion','')::time,nullif(p_payload->>'eta_tecnico','')::time,btrim(coalesce(p_payload->>'proveedor','')),coalesce((p_payload->>'tecnico_llegado')::boolean,false),nullif(p_payload->>'hora_llegada','')::time,coalesce((p_payload->>'diagnostico_confirmado')::boolean,false),btrim(coalesce(p_payload->>'diagnostico','')),v_resultado='operativo_reparado',coalesce((p_payload->>'trasladado_taller')::boolean,false),btrim(coalesce(p_payload->>'taller_traslado','')),v_operativo,v_fecha_fin_reparacion,v_hora_fin_reparacion,v_resultado,v_estado,
      v_actor,v_actor
    ) returning id,version into v_id,v_version;
    insert into app_private.activacion_24h_peticion_paradas002(actor_id,request_id,payload_sha256,activacion_id)
      values(v_actor,p_request_id,encode(sha256(convert_to(p_payload::text,'UTF8')),'hex'),v_id);
  else
    select * into v_existing
    from public.activaciones_24h
    where id = p_id
    for update;

    if v_existing.id is null then
      raise exception 'Activación 24H no encontrada';
    end if;
    if not v_primary and v_existing.creado_por is distinct from v_actor then
      raise exception 'Solo puedes modificar tus propias incidencias';
    end if;
    if v_resultado='taller_otro_expediente' and
       (v_existing.estado <> 'abierta' or v_existing.version is distinct from (p_payload->>'version_24h')::integer
        or v_existing.dfm is distinct from v_dfm or v_existing.numero_caso is distinct from p_payload->>'numero_caso'
        or v_existing.trasladado_taller or v_existing.reparado_carretera) then
      raise exception 'La asistencia cambió o ya tiene un traslado o reparación. Actualiza la ficha y revisa el resultado.';
    end if;
    if v_existing.estado = 'anulada' then
      raise exception 'La incidencia está anulada. Restáurala antes de modificarla';
    end if;
    if v_fecha_fin_reparacion is not null
       and v_fecha_fin_reparacion < (case when p_payload ? 'fecha_activacion'
         then v_fecha_activacion else v_existing.fecha_activacion end) then
      raise exception 'La fecha de fin no puede ser anterior a la activación';
    end if;

    update public.activaciones_24h a
    set numero_caso=btrim(coalesce(p_payload->>'numero_caso',a.numero_caso)),
        fecha_activacion=case when p_payload ? 'fecha_activacion' then v_fecha_activacion else a.fecha_activacion end,
        hora_activacion=case when p_payload ? 'hora_activacion' then v_hora_activacion else a.hora_activacion end,
        eta_tecnico=case when p_payload ? 'eta_tecnico' then nullif(p_payload->>'eta_tecnico','')::time else a.eta_tecnico end,
        proveedor=btrim(coalesce(p_payload->>'proveedor',a.proveedor)),
        tecnico_llegado=coalesce((p_payload->>'tecnico_llegado')::boolean,a.tecnico_llegado),
        hora_llegada=case when p_payload ? 'hora_llegada' then nullif(p_payload->>'hora_llegada','')::time else a.hora_llegada end,
        diagnostico_confirmado=coalesce((p_payload->>'diagnostico_confirmado')::boolean,a.diagnostico_confirmado),
        diagnostico=btrim(coalesce(p_payload->>'diagnostico',a.diagnostico)),
        reparado_carretera=(v_resultado='operativo_reparado'),
        trasladado_taller=coalesce((p_payload->>'trasladado_taller')::boolean,a.trasladado_taller),
        taller_traslado=btrim(coalesce(p_payload->>'taller_traslado',a.taller_traslado)),
        estado_operativo_confirmado=v_operativo,
        fecha_fin_reparacion=v_fecha_fin_reparacion,
        hora_fin_reparacion=v_hora_fin_reparacion,
        resultado=v_resultado,
        estado=v_estado,
        modificado_por=v_actor,
        actualizado_en=now(),
        version=a.version+1
    where a.id=p_id
    returning id,version into v_id,v_version;
  end if;

  return jsonb_build_object('ok',true,'id',v_id,'version',v_version,'estado',v_estado,'resultado',v_resultado);
end;
$function$
;

CREATE OR REPLACE FUNCTION app_private.sincronizar_cierre_24h_sit001(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app_private'
AS $function$
DECLARE
  a public.activaciones_24h%ROWTYPE; r public.registros_hotel%ROWTYPE;
  e public.etapas_hotel%ROWTYPE; ids uuid[]; t0 timestamptz; t1 timestamptz;
  prev_scope text:=current_setting('app.sit24h_cierre_controlado',true);
  prev_recon text:=current_setting('app.reconciliando_etapas',true);
  others_before jsonb; others_after jsonb; r_before jsonb; r_after jsonb;
BEGIN
  SELECT x.* INTO a FROM public.activaciones_24h x WHERE x.id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PARADAS-002: no existe la asistencia solicitada'; END IF;
  IF a.estado<>'cerrada' OR a.resultado NOT IN ('operativo_reparado','trasladado_taller','necesita_sustitucion','taller_otro_expediente') THEN
    RAISE EXCEPTION 'PARADAS-002: finalizar requiere un resultado real de la asistencia';
  END IF;
  IF a.resultado='operativo_reparado' AND (NOT coalesce(a.estado_operativo_confirmado,false) OR NOT coalesce(a.reparado_carretera,false)) THEN
    RAISE EXCEPTION 'PARADAS-002: el resultado reparado requiere operatividad confirmada';
  END IF;
  IF a.resultado='trasladado_taller' AND btrim(coalesce(a.taller_traslado,''))='' THEN
    RAISE EXCEPTION 'PARADAS-002: indica el taller del traslado realizado';
  END IF;
  IF a.fecha_activacion IS NULL OR a.hora_activacion IS NULL OR a.fecha_fin_reparacion IS NULL OR a.hora_fin_reparacion IS NULL THEN
    RAISE EXCEPTION 'PARADAS-002: indica las fechas y horas reales de activación y fin de asistencia';
  END IF;
  t0:=(a.fecha_activacion+a.hora_activacion) AT TIME ZONE 'Europe/Madrid';
  t1:=(a.fecha_fin_reparacion+a.hora_fin_reparacion) AT TIME ZONE 'Europe/Madrid';
  IF t1<t0 THEN RAISE EXCEPTION 'PARADAS-002: el fin real no puede preceder a la activación'; END IF;
  SELECT x.* INTO r FROM public.registros_hotel x WHERE x.id=a.registro_hotel_id AND NOT x.cancelado FOR UPDATE;
  IF NOT FOUND OR r.seguimiento_id IS DISTINCT FROM a.seguimiento_hotel_id
     OR upper(btrim(coalesce(r.vehiculo_sustituido,'')))<>upper(btrim(coalesce(a.dfm,''))) THEN
    RAISE EXCEPTION 'PARADAS-002: el vínculo asistencia/ficha no es inequívoco; no se modifica ninguna T';
  END IF;
  IF (SELECT count(*) FROM public.activaciones_24h x WHERE x.estado<>'anulada'
      AND (x.registro_hotel_id=r.id OR x.seguimiento_hotel_id=r.seguimiento_id))<>1 THEN
    RAISE EXCEPTION 'PARADAS-002: hay varias asistencias vinculadas; se requiere revisar la T exacta';
  END IF;
  PERFORM 1 FROM public.etapas_hotel x WHERE x.registro_hotel_id=r.id FOR UPDATE;
  SELECT array_agg(x.id ORDER BY x.id) INTO ids FROM public.etapas_hotel x
  WHERE x.registro_hotel_id=r.id AND NOT x.cancelado AND x.estado<>'anulada'
    AND NOT app_private.es_recuperacion_rec001(to_jsonb(x))
    AND (lower(btrim(coalesce(x.tipo_etapa,'')))='24h' OR
      (lower(btrim(coalesce(x.tipo_etapa,'')))='otro' AND
       regexp_replace(upper(translate(coalesce(x.nombre,''),'ÁÉÍÓÚÜÑáéíóúüñ','AEIOUUNaeiouun')),'[^A-Z0-9]+','','g')
       IN ('24H','24HAVERIA','AVERIA24H','ASISTENCIA24H')));
  IF coalesce(cardinality(ids),0)<>1 THEN
    RAISE EXCEPTION 'PARADAS-002: no se identifica una única T de asistencia (encontradas: %); no se elige por posición',coalesce(cardinality(ids),0);
  END IF;
  SELECT x.* INTO STRICT e FROM public.etapas_hotel x WHERE x.id=ids[1];
  IF (e.fecha_inicio_real IS NOT NULL AND e.fecha_inicio_real<>t0)
     OR (e.fecha_fin_real IS NOT NULL AND e.fecha_fin_real<>t1)
     OR (e.fecha_real IS NOT NULL AND e.fecha_real<>t1) THEN
    RAISE EXCEPTION 'PARADAS-002: la T ya contiene fechas distintas; se conservan para revisión';
  END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id),'[]') INTO others_before
    FROM public.etapas_hotel x WHERE x.registro_hotel_id=r.id AND x.id<>e.id;
  r_before:=to_jsonb(r)-ARRAY['estado','modificado_por','actualizado_en','version'];
  PERFORM set_config('app.sit24h_cierre_controlado','1',true);
  PERFORM set_config('app.reconciliando_etapas','1',true);
  UPDATE public.activaciones_24h x SET estado_seguimiento='realizada',modificado_por=coalesce(auth.uid(),x.modificado_por)
    WHERE x.id=a.id AND x.estado_seguimiento IS DISTINCT FROM 'realizada';
  UPDATE public.etapas_hotel x SET estado='realizada',
    estado_catalogo_codigo=CASE WHEN x.estado='realizada' THEN x.estado_catalogo_codigo ELSE 'realizada' END,
    fecha_inicio_real=t0,fecha_fin_real=t1,fecha_real=t1,modificado_por=coalesce(auth.uid(),x.modificado_por)
    WHERE x.id=e.id AND (x.estado<>'realizada' OR x.fecha_inicio_real IS DISTINCT FROM t0
      OR x.fecha_fin_real IS DISTINCT FROM t1 OR x.fecha_real IS DISTINCT FROM t1);
  -- Realizada describe la asistencia. No equivale a Recuperado ni a retirada
  -- de la PA y no certifica el fin de una sustitución que continúa.
  IF NOT r.retirado_hotel_activo AND r.estado NOT IN ('recuperado','reserva_liberada','anulado')
     AND NOT EXISTS (SELECT 1 FROM public.etapas_hotel x WHERE x.registro_hotel_id=r.id
       AND x.id<>e.id AND NOT x.cancelado AND x.estado<>'anulada'
       AND (x.estado<>'realizada' OR (x.tipo_etapa='entrada_taller'
         AND (x.fecha_inicio_real IS NULL OR x.fecha_fin_real IS NULL OR x.fecha_real IS NULL)))) THEN
    UPDATE public.registros_hotel x SET estado='realizada',modificado_por=coalesce(auth.uid(),x.modificado_por)
      WHERE x.id=r.id AND x.estado IS DISTINCT FROM 'realizada';
  ELSIF NOT r.retirado_hotel_activo AND r.estado='asistencia_24h' THEN
    -- La asistencia acabó; una T distinta pendiente conserva sus hechos y pasa
    -- a ser el motivo visible. Solo se sustituye el estado derivado 24H activa.
    UPDATE public.registros_hotel x SET estado=CASE
      WHEN EXISTS(SELECT 1 FROM public.etapas_hotel p WHERE p.registro_hotel_id=r.id
        AND NOT p.cancelado AND p.estado<>'anulada' AND p.tipo_etapa='entrada_taller' AND p.fecha_inicio_real IS NOT NULL
        AND p.fecha_real IS NULL AND p.fecha_fin_real IS NULL) THEN 'en_taller'
      WHEN EXISTS(SELECT 1 FROM public.etapas_hotel p WHERE p.registro_hotel_id=r.id
        AND NOT p.cancelado AND p.estado<>'anulada' AND p.tipo_etapa='entrada_taller' AND p.fecha_inicio_real IS NOT NULL
        AND p.fecha_real IS NULL AND p.fecha_fin_real IS NOT NULL) THEN 'terminado_pendiente_recogida'
      WHEN EXISTS(SELECT 1 FROM public.etapas_hotel p WHERE p.registro_hotel_id=r.id
        AND NOT p.cancelado AND p.estado NOT IN ('realizada','anulada') AND p.tipo_etapa='entrada_taller') THEN 'pendiente_taller'
      ELSE 't_pendientes' END,modificado_por=coalesce(auth.uid(),x.modificado_por)
      WHERE x.id=r.id AND x.estado='asistencia_24h';
  END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id),'[]') INTO others_after
    FROM public.etapas_hotel x WHERE x.registro_hotel_id=r.id AND x.id<>e.id;
  SELECT to_jsonb(x)-ARRAY['estado','modificado_por','actualizado_en','version'] INTO r_after
    FROM public.registros_hotel x WHERE x.id=r.id;
  IF others_after IS DISTINCT FROM others_before OR r_after IS DISTINCT FROM r_before THEN
    RAISE EXCEPTION 'PARADAS-002: una cascada alteró otra T, la identidad o la sustitución; guardado revertido';
  END IF;
  -- Replicar solo la misma T en su copia diaria activa, sin cambiar la PA original.
  DECLARE
    copia public.registros_hotel%ROWTYPE;
    copia_t public.etapas_hotel%ROWTYPE;
    previo jsonb;
  BEGIN
    SELECT x.* INTO STRICT copia FROM public.registros_hotel x JOIN public.pizarras p ON p.id=x.pizarra_id
    WHERE x.seguimiento_id=r.seguimiento_id AND x.id<>r.id AND NOT x.cancelado AND NOT x.retirado_hotel_activo
      AND p.origen='copia_diaria' AND p.estado='en_curso' AND p.fecha=(now() AT TIME ZONE 'Europe/Madrid')::date
      AND p.fecha>(SELECT fecha FROM public.pizarras WHERE id=r.pizarra_id) FOR UPDATE OF x;
    IF copia.numero_parada IS DISTINCT FROM r.numero_parada OR copia.vehiculo_sustituido IS DISTINCT FROM r.vehiculo_sustituido
      OR copia.tipo_movimiento IS DISTINCT FROM r.tipo_movimiento THEN RAISE EXCEPTION '24H: revisar identidad de la copia diaria'; END IF;
    PERFORM 1 FROM public.etapas_hotel WHERE registro_hotel_id=copia.id FOR UPDATE;
    SELECT x.* INTO STRICT copia_t FROM public.etapas_hotel x
      WHERE x.registro_hotel_id=copia.id AND x.seguimiento_id=e.seguimiento_id AND x.tipo_etapa=e.tipo_etapa
        AND NOT x.cancelado AND x.estado<>'anulada';
    IF copia_t.fecha_inicio_real IS DISTINCT FROM t0 OR (copia_t.fecha_fin_real IS NOT NULL AND copia_t.fecha_fin_real<>t1)
      OR (copia_t.fecha_real IS NOT NULL AND copia_t.fecha_real<>t1) OR copia_t.reaperturas IS DISTINCT FROM e.reaperturas THEN
      RAISE EXCEPTION '24H: revisar las fechas o reapertura de la copia diaria'; END IF;
    previo:=to_jsonb(copia)-ARRAY['estado','modificado_por','actualizado_en','version'];
    SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id),'[]') INTO others_before FROM public.etapas_hotel x
      WHERE x.registro_hotel_id=copia.id AND x.id<>copia_t.id;
    UPDATE public.etapas_hotel SET estado='realizada',estado_catalogo_codigo='realizada',fecha_fin_real=t1,fecha_real=t1,
      modificado_por=coalesce(auth.uid(),modificado_por) WHERE id=copia_t.id
      AND (estado<>'realizada' OR fecha_fin_real IS NULL OR fecha_real IS NULL);
    IF copia.estado='asistencia_24h' AND NOT EXISTS(SELECT 1 FROM public.etapas_hotel x WHERE x.registro_hotel_id=copia.id
      AND x.id<>copia_t.id AND NOT x.cancelado AND x.estado NOT IN ('anulada','realizada')) THEN
      UPDATE public.registros_hotel SET estado='realizada',modificado_por=coalesce(auth.uid(),modificado_por) WHERE id=copia.id;
    END IF;
    SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id),'[]') INTO others_after FROM public.etapas_hotel x
      WHERE x.registro_hotel_id=copia.id AND x.id<>copia_t.id;
    IF others_after IS DISTINCT FROM others_before OR previo IS DISTINCT FROM (SELECT to_jsonb(x)-ARRAY['estado','modificado_por','actualizado_en','version'] FROM public.registros_hotel x WHERE x.id=copia.id) THEN
      RAISE EXCEPTION '24H: se conserva la sustitución y las demás T de la copia diaria'; END IF;
  EXCEPTION WHEN no_data_found THEN
    IF copia.id IS NOT NULL THEN RAISE EXCEPTION '24H: no se encuentra la T original en la copia diaria'; END IF;
  END;
  PERFORM set_config('app.reconciliando_etapas',coalesce(prev_recon,''),true);
  PERFORM set_config('app.sit24h_cierre_controlado',coalesce(prev_scope,''),true);
  RETURN jsonb_build_object('regla','MG75-24H-PARADAS-SEPARADAS-002','etapa_id',e.id,
    'estado','cerrada','resultado',a.resultado,'estado_t','realizada','fecha_inicio_real',t0,'fecha_fin_real',t1,
    'estado_seguimiento','realizada','estado_hotel',(SELECT x.estado FROM public.registros_hotel x WHERE x.id=r.id),
    'retirado_hotel',(SELECT x.retirado_hotel_activo FROM public.registros_hotel x WHERE x.id=r.id),
    'version',(SELECT x.version FROM public.activaciones_24h x WHERE x.id=a.id));
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('app.reconciliando_etapas',coalesce(prev_recon,''),true);
  PERFORM set_config('app.sit24h_cierre_controlado',coalesce(prev_scope,''),true);
  RAISE;
END
$function$
;

CREATE OR REPLACE FUNCTION app_private.evidencia_sustitucion_vigente_alpha75(p_registro_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app_private'
AS $function$
declare
  v_r public.registros_hotel%rowtype;
  v_estado_pizarra text;
  v_cabecera_con_sustituto boolean := false;
  v_activacion_abierta boolean := false;
  v_recuperacion_abierta boolean := false;
  v_recuperacion_realizada_actual boolean := false;
  v_continuidad_entrada boolean := false;
  v_continuidad_salida boolean := false;
  v_continuidad_confirmada_en timestamptz;
  v_recuperacion_realizada_en timestamptz;
begin
  select r.*
  into v_r
  from public.registros_hotel r
  where r.id = p_registro_id;

  if not found then
    return '';
  end if;

  select p.estado
  into v_estado_pizarra
  from public.pizarras p
  where p.id = v_r.pizarra_id;

  if v_estado_pizarra <> 'en_curso'
     or v_r.cancelado
     or v_r.retirado_hotel_activo
     or v_r.estado in ('recuperado', 'reserva_liberada', 'anulado') then
    return '';
  end if;

  v_cabecera_con_sustituto :=
    nullif(btrim(coalesce(v_r.vehiculo_reserva, '')), '') is not null
    or nullif(btrim(coalesce(v_r.matricula_reserva, '')), '') is not null;

  select
    exists (
      select 1
      from app_private.sustitucion_continuidades_alpha75 c
      where c.destino_seguimiento_id = v_r.seguimiento_id
    ),
    exists (
      select 1
      from app_private.sustitucion_continuidades_alpha75 c
      where c.origen_seguimiento_id = v_r.seguimiento_id
    ),
    (
      select max(c.confirmado_en)
      from app_private.sustitucion_continuidades_alpha75 c
      where c.destino_seguimiento_id = v_r.seguimiento_id
    )
  into
    v_continuidad_entrada,
    v_continuidad_salida,
    v_continuidad_confirmada_en;

  -- Una PA que ya cedió el sustituto conserva la historia, pero no su vigencia.
  if v_continuidad_salida then
    return '';
  end if;

  select exists (
    select 1
    from public.etapas_hotel e
    where e.registro_hotel_id = v_r.id
      and not e.cancelado
      and app_private.es_recuperacion_rec001(to_jsonb(e))
      and (
        e.estado = 'realizada'
        or e.fecha_fin_real is not null
        or e.fecha_real is not null
        or coalesce(e.marcado_rapido, false)
      )
  ) into v_recuperacion_realizada_actual;

  -- Un hecho físico de recuperación en la ficha actual siempre cierra la
  -- sustitución, aunque la cabecera conserve el DFM y la matrícula.
  if v_recuperacion_realizada_actual then
    return '';
  end if;

  select exists (
    select 1
    from public.etapas_hotel e
    where e.registro_hotel_id = v_r.id
      and not e.cancelado
      and app_private.es_recuperacion_rec001(to_jsonb(e))
      and e.estado in ('pendiente', 'programada', 'en_curso')
      and e.fecha_fin_real is null
      and e.fecha_real is null
      and not coalesce(e.marcado_rapido, false)
  ) into v_recuperacion_abierta;

  select exists (
    select 1
    from public.activaciones_24h a
    where (
      a.registro_hotel_id = v_r.id
      or a.seguimiento_hotel_id = v_r.seguimiento_id
    )
      and a.estado = 'abierta'
      and (
        nullif(btrim(coalesce(a.vehiculo_sustituto, '')), '') is not null
        or nullif(btrim(coalesce(a.matricula_sustituto, '')), '') is not null
      )
  ) into v_activacion_abierta;

  if v_recuperacion_abierta
     and (
       v_cabecera_con_sustituto
       or v_activacion_abierta
       or v_continuidad_entrada
     ) then
    return 'recuperacion_o_liberacion_pendiente';
  end if;

  if v_activacion_abierta then
    return '24h_abierta_con_sustituto';
  end if;

  -- Una asistencia finalizada con sustitución acreditada mantiene la reserva
  -- hasta recuperación efectiva o cesión de la PA. Nunca basta la cabecera.
  if not v_continuidad_entrada and v_cabecera_con_sustituto and exists (
    select 1 from public.activaciones_24h a
    where a.seguimiento_hotel_id=v_r.seguimiento_id and a.estado='cerrada'
      and a.estado_seguimiento='realizada' and a.resultado in ('necesita_sustitucion','taller_otro_expediente')
      and a.fecha_fin_reparacion is not null and a.hora_fin_reparacion is not null
      and upper(btrim(a.dfm))=upper(btrim(v_r.vehiculo_sustituido))
      and (a.resultado='taller_otro_expediente' or
        (nullif(btrim(a.vehiculo_sustituto),'') is not null
         and upper(btrim(a.vehiculo_sustituto))=upper(btrim(v_r.vehiculo_reserva))
         and upper(btrim(a.matricula_sustituto))=upper(btrim(v_r.matricula_reserva))))
      and not a.estado_operativo_confirmado and not a.reparado_carretera
  ) and not exists (
    select 1 from public.registros_hotel h join public.etapas_hotel x on x.registro_hotel_id=h.id
    where h.seguimiento_id=v_r.seguimiento_id and not h.cancelado and not x.cancelado
      and app_private.es_recuperacion_rec001(to_jsonb(x))
      and (x.estado='realizada' or x.fecha_real is not null or x.fecha_fin_real is not null or x.marcado_rapido)
  ) then
    return '24h_finalizada_con_sustitucion_pendiente';
  end if;

  if v_continuidad_entrada then
    select max(
      coalesce(
        e.fecha_real,
        e.fecha_fin_real,
        e.actualizado_en
      )
    )
    into v_recuperacion_realizada_en
    from public.registros_hotel h
    join public.etapas_hotel e on e.registro_hotel_id = h.id
    where h.seguimiento_id = v_r.seguimiento_id
      and not h.cancelado
      and not e.cancelado
      and app_private.es_recuperacion_rec001(to_jsonb(e))
      and (
        e.estado = 'realizada'
        or e.fecha_fin_real is not null
        or e.fecha_real is not null
        or coalesce(e.marcado_rapido, false)
      );

    -- Una recuperación anterior a la continuidad no cierra el nuevo tramo.
    if v_recuperacion_realizada_en is null
       or v_continuidad_confirmada_en is null
       or v_recuperacion_realizada_en < v_continuidad_confirmada_en then
      return 'continuidad_confirmada_sin_recuperacion';
    end if;
  end if;

  return '';
end;
$function$
;

CREATE OR REPLACE FUNCTION app_private.cronologia_activacion_24h_alpha74(p_activacion activaciones_24h)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'app_private'
AS $function$
declare
  v_fecha date := coalesce(
    p_activacion.fecha_activacion,
    (p_activacion.creado_en at time zone 'Europe/Madrid')::date
  );
  v_ubicacion text;
  v_resultado text;
begin
  v_ubicacion := concat_ws(' · ',
    nullif(btrim(p_activacion.ubicacion_referencia), ''),
    nullif(btrim(concat_ws(' ', nullif(btrim(p_activacion.carretera), ''), nullif(btrim(p_activacion.punto_km), ''))), ''),
    nullif(btrim(p_activacion.sentido), '')
  );

  v_resultado := case p_activacion.resultado
    when 'operativo_reparado' then 'Reparación finalizada'
    when 'taller_otro_expediente' then 'Entrada a taller con otro expediente'
    when 'trasladado_taller' then 'Trasladado en grúa a taller'
    when 'seguimiento_abierto' then 'Seguimiento abierto'
    else nullif(btrim(replace(p_activacion.resultado, '_', ' ')), '')
  end;

  return concat_ws(E'\n',
    nullif('AVERÍA: ' || btrim(p_activacion.averia), 'AVERÍA: '),
    case when p_activacion.hora_activacion is not null
      then 'ACTIVACIÓN 24H: ' || to_char(v_fecha, 'DD/MM/YYYY') || ' ' || to_char(p_activacion.hora_activacion, 'HH24:MI') end,
    case when nullif(btrim(p_activacion.numero_caso), '') is not null
      then 'CASO: ' || btrim(p_activacion.numero_caso) end,
    case when v_ubicacion <> '' then 'UBICACIÓN: ' || v_ubicacion end,
    case when nullif(btrim(p_activacion.proveedor), '') is not null
      then 'PROVEEDOR: ' || btrim(p_activacion.proveedor) end,
    case when p_activacion.eta_tecnico is not null
      then 'LLEGADA PREVISTA DEL MECÁNICO: ' || to_char(p_activacion.eta_tecnico, 'HH24:MI') end,
    case when p_activacion.hora_llegada is not null
      then 'LLEGADA REAL DEL MECÁNICO: ' || to_char(p_activacion.hora_llegada, 'HH24:MI') end,
    case when nullif(btrim(p_activacion.diagnostico), '') is not null
      then 'DIAGNÓSTICO: ' || btrim(p_activacion.diagnostico) end,
    case when p_activacion.fecha_fin_reparacion is not null and p_activacion.hora_fin_reparacion is not null
      then 'FIN REAL DE REPARACIÓN: ' || to_char(p_activacion.fecha_fin_reparacion, 'DD/MM/YYYY')
        || ' ' || to_char(p_activacion.hora_fin_reparacion, 'HH24:MI') end,
    case when p_activacion.trasladado_taller and nullif(btrim(p_activacion.taller_traslado), '') is not null
      then 'TALLER DE TRASLADO: ' || btrim(p_activacion.taller_traslado) end,
    case when v_resultado is not null then 'RESULTADO: ' || v_resultado end
  );
end;
$function$
;
