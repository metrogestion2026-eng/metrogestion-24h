import test from 'node:test';
import assert from 'node:assert/strict';
import { ctcDfm, ctcName, ctcAction, ctcErrors } from '../r1-alpha75/src/ctc.js';
import { deriveHotelOperationalState as state } from '../r1-alpha75/src/hotel-operational-state.js';
const ficha={vehiculo_sustituido:'1001',vehiculo_reserva:'1002',modelo_flujo_taller:'entrada_hitos_v1'};
const t={tipo_etapa:'CTC',nombre:ctcName('1003'),estado:'en_curso',taller_id:'lugar',fecha_inicio_real:'2026-01-15',posicion:1};
const rec={tipo_etapa:'recuperar_ruta',accion_sistema:'recuperar_y_liberar',estado:'pendiente',posicion:2};
test('CTC conserva el DFM',()=>assert.equal(ctcDfm(t),'1003'));
test('no afecta al trámite normal',()=>assert.deepEqual(ctcErrors({ficha,etapas:[{tipo_etapa:'TRÁMITE'}]}),[]));
test('CTC válida',()=>assert.deepEqual(ctcErrors({ficha,etapas:[t,rec]}),[]));
for(const d of ['','1001','1002','1x','1 2'])test('rechaza destino '+d,()=>assert.ok(ctcErrors({ficha,etapas:[{...t,nombre:ctcName(d)}]}).length));
test('impide doble CTC',()=>assert.ok(ctcErrors({ficha,etapas:[t,t]}).length));
test('ignora T anulada',()=>assert.deepEqual(ctcErrors({ficha,etapas:[t,{...t,cancelado:true}]}),[]));
test('requiere reserva',()=>assert.ok(ctcErrors({ficha:{},etapas:[t]}).length));
test('CTC en curso fuera del taller',()=>assert.equal(state(ficha,[t,rec]),'tramite'));
test('CTC realizada espera recuperación',()=>assert.equal(state(ficha,[{...t,estado:'realizada',fecha_real:'2026-01-16'},rec]),'recogido_pendiente_ruta'));
test('no sustituye la recuperación ordinaria',()=>assert.equal(ctcAction(rec),null));
test('confirmación distingue las tres unidades',()=>{
 const ctc={saliente:'1001',reserva:'1002',entrante:'1003',pa:'99',matricula:'TEST'};
 const a=ctcAction({...rec,ctc});
 assert.match(a.initial,/con 1003 y liberar 1002/);assert.match(a.confirm,/entrega de 1001/);
 assert.equal(a.ctc,ctc);
});

import { prepararCierreCTC } from '../r1-alpha75/src/ctc-editor.js';
const contexto={pa:'123',saliente:'1001',reserva:'1002',entrante:'1003',matricula:'TEST',etapa_ctc:'c'};
const hora='2026-12-18T12:17';
const ejemplo=()=>({ficha:{...ficha,numero_parada:'123'},etapas:[
  {...t,id:'c',estado:'realizada',fecha_real:'2026-12-18T12:16'},
  {...rec,id:'r',version:4,estado:'realizada',fecha_inicio_real:hora,fecha_fin_real:hora,fecha_real:hora}
]});
test('recuperación inmediata conserva las dos horas y la versión',()=>{
 const d=ejemplo(), plan=prepararCierreCTC(d,contexto);
 for(const valor of ['1001','1002','1003','TEST','18/12/2026 12:17']) assert.ok(plan.mensaje.includes(valor));
 const envio=plan.firmar(d.etapas);
 assert.equal(envio.inicio,hora);assert.equal(envio.fin,hora);assert.equal(envio.realizada,hora);
 assert.equal(envio.version,4);assert.equal(d.etapas[0].fecha_real,'2026-12-18T12:16');
});
test('respeta recuperación de varias horas',()=>{
 const d=ejemplo();d.etapas[1].fecha_real=d.etapas[1].fecha_fin_real='2026-12-18T21:00';
 assert.match(prepararCierreCTC(d,contexto).mensaje,/21:00/);
});
for (const campo of ['saliente','reserva','entrante','pa','etapa_ctc']) test('frena cambio de '+campo,()=>{
 assert.throws(()=>prepararCierreCTC(ejemplo(),{...contexto,[campo]:'otro'}));
});
for(const campo of ['fecha_inicio_real','fecha_fin_real','fecha_real']) test('requiere '+campo,()=>{
 const d=ejemplo();d.etapas[1][campo]='';assert.throws(()=>prepararCierreCTC(d,contexto));
});
test('frena T pendiente y fecha posterior',()=>{
 const d=ejemplo();d.etapas[0].estado='en_curso';assert.throws(()=>prepararCierreCTC(d,contexto));
 d.etapas[0].estado='realizada';d.etapas[0].fecha_real='2026-12-18T13:00';assert.throws(()=>prepararCierreCTC(d,contexto));
});
test('guardar sin recuperar conserva el flujo existente',()=>{
 const d=ejemplo();d.etapas[1].estado='pendiente';assert.equal(prepararCierreCTC(d,contexto),null);
 assert.equal(prepararCierreCTC({ficha,etapas:[rec]},null),null);
});
