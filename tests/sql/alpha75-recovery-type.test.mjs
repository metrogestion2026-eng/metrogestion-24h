import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createEditorFixture, editorDetail } from './editor-scenarios.mjs';
import { FIXTURE_ACTOR, one, snapshotProtectedFacts } from './local-postgres-harness.mjs';
import { markRecovery, recoveryInventory, seedRecoveryScenario } from './recovery-scenarios.mjs';

const migration = new URL('../../supabase/migrations/20261202052228_alpha75_tipo_t_recuperacion_automatica.sql', import.meta.url);
const type = 'recuperar_ruta';

test('El sistema clasifica la T de recuperación al crearla y al realizar una T antigua', async () => {
  const fixture = await createEditorFixture({ prefix: 'recovery_type' });
  try {
    const db = fixture.admin;
    const legacy = await seedRecoveryScenario(db, { tag: 'TYPELEGACY' });
    const historical = await seedRecoveryScenario(db, { tag: 'TYPEHISTORY' });
    await markRecovery(db, historical);
    const historyBefore = await recoveryInventory(db, historical.dfm, historical.reserve);
    assert.equal(historyBefore.t.find(row => row.id === historical.recovery.id).tipo_etapa, 'otro');
    await db.query("INSERT INTO public.catalogo_tipos_etapa_hotel(codigo,nombre,orden) VALUES('recuperar_ruta','recuperar_ruta',40)");
    await db.query(await readFile(migration, 'utf8'));
    assert.deepEqual(await recoveryInventory(db, historical.dfm, historical.reserve), historyBefore);
    assert.deepEqual(await recoveryInventory(db, legacy.dfm, legacy.reserve), legacy.before);

    const automated = await seedRecoveryScenario(db, { tag: 'TYPEAUTO', autoRecovery: true });
    assert.equal(automated.recovery.tipo_etapa, type);
    assert.equal(automated.recovery.estado, 'pendiente');
    assert.equal(automated.recovery.fecha_real, null);
    assert.match(automated.recovery.observaciones, /^Generada automáticamente/);
    assert.equal(automated.other.tipo_etapa, 'tramite');
    assert.equal(automated.before.t.some(row => row.registro_hotel_id === automated.activation.registro_hotel_id
      && row.accion_sistema === 'recuperar_y_liberar'), false);
    const detail = await editorDetail(db, automated.targetId);
    assert.equal(detail.catalogos.tipos_etapa.find(row => row.codigo === type).nombre, 'Recuperar ruta y liberar reserva');

    const releaseOnly = await one(db, `INSERT INTO public.etapas_hotel
      (registro_hotel_id,nombre,posicion,estado,tipo_etapa,creado_por,modificado_por)
      VALUES($1,'Reserva libre para asignar',92,'pendiente','otro',$2,$2)
      RETURNING tipo_etapa,accion_sistema`, [automated.targetId, FIXTURE_ACTOR]);
    assert.deepEqual(releaseOnly, { tipo_etapa: 'otro', accion_sistema: 'liberar_reserva' });

    const result = await markRecovery(db, legacy);
    const after = await recoveryInventory(db, legacy.dfm, legacy.reserve);
    const persisted = after.t.find(row => row.id === legacy.recovery.id);
    assert.equal(result.etapa.tipo_etapa, type);
    assert.deepEqual(result.etapa, persisted);
    assert.equal(persisted.seguimiento_id, legacy.recovery.seguimiento_id);
    assert.equal(persisted.posicion, legacy.recovery.posicion);
    assert.equal(persisted.estado, 'realizada');
    assert.equal(persisted.fecha_real, persisted.fecha_fin_real);
    assert.equal(after.reserva.estado, 'libre');
    assert.deepEqual(after.activaciones, legacy.before.activaciones);
    assert.deepEqual(after.sync, legacy.before.sync);
    assert.deepEqual(after.t.filter(row => row.id !== persisted.id), legacy.before.t.filter(row => row.id !== persisted.id));
    assert.deepEqual(await snapshotProtectedFacts(db), fixture.protectedBefore);
  } finally {
    await fixture.destroy();
  }
});
