CREATE OR REPLACE FUNCTION app_private.crear_ficha_hotel_con_etapas_alpha75(p_ficha jsonb, p_etapas jsonb, p_request_id text, p_numero_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app_private'
AS $function$
declare
  v_usuario uuid := auth.uid();
  v_reserva app_private.numeros_parada_temporales_alpha75%rowtype;
  v_result jsonb;
  v_numero_resultado text;
begin
  if v_usuario is null
     or not public.dispositivo_autorizado()
     or not public.puede_editar_modulo('hotel') then
    raise exception 'No tienes permiso para añadir fichas y T al Hotel';
  end if;

  if p_numero_token is null then
    raise exception 'La ficha no tiene un número de parada provisional válido';
  end if;
  if p_request_id is null
     or p_request_id !~ '^[A-Za-z0-9_-]{8,80}$' then
    raise exception 'Identificador de guardado no válido';
  end if;

  -- CTC es una T. Solo se acepta el alias de situación si la T existe en este envío.
  if lower(btrim(p_ficha->>'estado'))='ctc' then
    if jsonb_typeof(p_etapas) is distinct from 'array' or
      (select count(*) from jsonb_array_elements(p_etapas) e
        where e->>'tipo_etapa'='CTC' and not coalesce((e->>'cancelado')::boolean,false)
          and coalesce(e->>'estado','')<>'anulada'
          and e->>'nombre' ~ ' → [0-9]{1,10}$')<>1 then
      raise exception 'CTC: en las T añade Cambio de tractora por caducidad e indica el DFM de la tractora que asume la ruta.';
    end if;
    p_ficha:=jsonb_set(p_ficha,'{estado}',to_jsonb('tramite'::text));
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('MG75-NUMERO-PARADA-TEMPORAL-001', 0)
  );
  perform app_private.reciclar_numeros_parada_expirados_alpha75();

  select * into v_reserva
  from app_private.numeros_parada_temporales_alpha75
  where token = p_numero_token
    and usuario_id = v_usuario
    and request_id = p_request_id
  for update;

  if not found then
    raise exception 'El número provisional ya no está reservado. Cierra y abre una nueva ficha';
  end if;
  if v_reserva.expira_en <= clock_timestamp() then
    raise exception 'El número provisional ha caducado. Cierra y abre una nueva ficha';
  end if;
  if app_private.numero_parada_usado_alpha75(v_reserva.numero_parada) then
    raise exception 'El número provisional ya está utilizado por otra ficha';
  end if;

  perform set_config(
    'app.numero_parada_reservada_alpha75',
    v_reserva.numero_parada::text,
    true
  );

  v_result := app_private.crear_ficha_hotel_con_etapas_alpha72(
    case
      when jsonb_typeof(p_ficha) = 'object'
        then (p_ficha - 'numero_parada') || jsonb_build_object('numero_parada', '')
      else p_ficha
    end,
    p_etapas,
    p_request_id
  );

  v_numero_resultado := nullif(btrim(v_result->>'numero_parada'), '');
  if v_numero_resultado is distinct from v_reserva.numero_parada::text then
    raise exception 'La ficha creada no conserva el número provisional reservado';
  end if;

  delete from app_private.numeros_parada_temporales_alpha75
  where token = p_numero_token;
  delete from app_private.numeros_parada_disponibles_alpha75
  where numero_parada = v_reserva.numero_parada;

  return v_result || jsonb_build_object(
    'numero_provisional_confirmado', true,
    'numero_token', p_numero_token
  );
end;
$function$
;