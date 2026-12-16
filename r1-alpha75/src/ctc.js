export const isCtc = stage => String(stage.tipo_etapa || '').trim().toUpperCase() === 'CTC';
export const ctcDfm = stage => isCtc(stage) ? / → ([0-9]{1,10})$/.exec(stage.nombre)?.[1] || '' : '';
export const ctcName = dfm => 'CTC · Cambio de tractora por caducidad' + (dfm ? ' → ' + dfm : '');

export function ctcErrors({ ficha, etapas }) {
  const active = etapas.filter(s => !s.cancelado && s.estado !== 'anulada');
  const tasks = active.filter(isCtc);
  if (!tasks.length) return [];
  if (tasks.length !== 1) return ['Solo puede haber una CTC activa por parada.'];
  const dfm = ctcDfm(tasks[0]);
  if (!dfm) return ['CTC · Indica el DFM de la tractora que asume la ruta.'];
  if (!String(ficha.vehiculo_reserva || '').trim()) return ['CTC · Indica la reserva provisional.'];
  if ([ficha.vehiculo_sustituido, ficha.vehiculo_reserva].some(x => String(x).trim() === dfm)) {
    return ['CTC · La entrante debe ser distinta de la saliente y de la reserva.'];
  }
  return [];
}

export function ctcAction(stage) {
  const c = stage.ctc;
  if (!c || stage.accion_sistema !== 'recuperar_y_liberar') return null;
  return {
    initial: 'Recuperar ruta con ' + c.entrante + ' y liberar ' + c.reserva,
    confirm: 'Confirmar entrega de ' + c.saliente + ' y recuperación con ' + c.entrante,
    warning: 'PA-' + c.pa + ' · Confirma la entrega del ' + c.saliente + '. Pasará a inactivos. El ' +
      c.entrante + ' (' + c.matricula + ') asumirá la ruta y el ' + c.reserva + ' quedará liberado.',
    ctc: c
  };
}
