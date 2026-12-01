import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('REC-001 comprueba modalidad después de aplicar el cambio de sustituto', async () => {
  const script = await readFile('supabase/migrations/20261201090000_alpha75_rec001_edicion_transaccional.sql', 'utf8');
  assert.match(script, /modalidad_hotel_requiere_recuperacion\(p_registro_id\)/);
  assert.match(script, /consolidar_rec001\(p_registro_id\)/);
  assert.match(script, /v_hits <> 1/);
  assert.match(script, /La cabecera aún contiene la reserva anterior/);
  assert.doesNotMatch(script, /delete\s+from\s+(public\.)?registros_hotel/i);
});
