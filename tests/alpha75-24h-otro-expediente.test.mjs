import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../r1-alpha75/src/assistance-completion.js', import.meta.url), 'utf8');
const { assistanceCompletionError: validate, assistanceCompletionPayload: build, assistanceSaveError: verify } = await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const state = { resultado:'taller_otro_expediente', estado_seguimiento:'realizada', fecha_activacion:'2026-12-15', hora_activacion:'15:10', fecha_fin_reparacion:'2026-12-15', hora_fin_reparacion:'23:00' };
test('Cierra el auxilio sin reparación ni grúa y comprueba la respuesta', () => {
  assert.equal(validate(state),'');
  const payload = build(state);
  assert.equal(payload.estado,'cerrada');
  assert.equal(payload.estado_operativo_confirmado,'false');
  assert.equal(payload.resultado,state.resultado);
  assert.equal(verify({...payload,id:'a'},payload,'a'),'');
  assert.ok(verify({...payload,id:'a',resultado:'operativo_reparado'},payload,'a'));
});
test('Exige fin real y conserva las validaciones de otros resultados', () => {
  for (const change of [{hora_fin_reparacion:''},{fecha_fin_reparacion:''},{hora_fin_reparacion:'15:09'},{estado_seguimiento:'en_curso'},{resultado:'trasladado_taller'},{resultado:'operativo_reparado'}]) assert.ok(validate({...state,...change}));
  assert.equal(validate({...state,resultado:'necesita_sustitucion'}),'');
});
