do $patch$
declare f text:=pg_get_functiondef('app_private.proyectar_situacion_operativa_hotel_alpha75(uuid)'::regprocedure);
begin
 if strpos(f,'''tramite'',''gestion'',''24h''')=0 or strpos(f,') in (''tramite'', ''gestion'')')=0 or strpos(f,') = ''tramite'' then')=0 then raise exception 'Revisar reglas de taller'; end if;
 f:=replace(f,'''tramite'',''gestion'',''24h''','''ctc'',''tramite'',''gestion'',''24h''');
 f:=replace(f,') in (''tramite'', ''gestion'')',') in (''ctc'', ''tramite'', ''gestion'')');
 execute replace(f,') = ''tramite'' then',') in (''ctc'',''tramite'') then');
end $patch$;
