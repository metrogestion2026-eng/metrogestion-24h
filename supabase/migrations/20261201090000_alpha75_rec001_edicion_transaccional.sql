-- REC-001 · CORRECCIÓN DEL ORDEN DE VALIDACIÓN EN EDICIÓN
-- La modalidad propuesta se valida contra la ficha después del guardado,
-- no contra la cabecera anterior. La comprobación REC-001 permanece
-- en consolidar_rec001, transaccional, y sigue bloqueando sustitutos activos.
-- No modifica filas operativas ni historial de flota.
do $patch$
declare
  v_signature regprocedure := 'app_private.guardar_ficha_hotel_edicion_alpha72(uuid,integer,jsonb,jsonb,text)'::regprocedure;
  v_def text;
  v_old text := $old$  perform set_config('app.rec001_registro_id',p_registro_id::text,true);
  perform app_private.modalidad_hotel_requiere_recuperacion(p_registro_id);$old$;
  v_new text := $new$  perform set_config('app.rec001_registro_id',p_registro_id::text,true);
  -- La cabecera aún contiene la reserva anterior. REC-001 se verifica al
  -- final mediante consolidar_rec001, después del guardado transaccional.
  -- Una contradicción real sigue abortando toda la operación.$new$;
  v_hits integer;
begin
  v_def := pg_get_functiondef(v_signature);
  v_hits := (length(v_def)-length(replace(v_def,v_old,'')))/length(v_old);
  if v_hits <> 1 then
    raise exception 'REC-001: la función cambió (% anclas, esperada una)', v_hits;
  end if;
  if position('perform app_private.consolidar_rec001(p_registro_id)' in v_def)=0 then
    raise exception 'REC-001: falta comprobación final, corrección rechazada';
  end if;
  execute replace(v_def,v_old,v_new);
end
$patch$;
