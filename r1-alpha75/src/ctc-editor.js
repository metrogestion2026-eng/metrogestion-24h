import { ctcDfm, isCtc } from './ctc.js?v=75.28';

export function prepararCierreCTC(detail, contexto) {
  const activas = detail.etapas.filter(t => !t.cancelado && t.estado !== 'anulada');
  const cambios = activas.filter(isCtc);
  const recuperaciones = activas.filter(t => t.accion_sistema === 'recuperar_y_liberar');
  const rec = recuperaciones.find(t => t.estado === 'realizada');
  if (!rec || !cambios.length) return null;
  const cambio = cambios[0];
  const f = detail.ficha;
  if (cambios.length !== 1 || recuperaciones.length !== 1 || activas.some(t => t.estado !== 'realizada'))
    throw Error('Completa la T de cambio y las demás T antes de recuperar la ruta.');
  if (!contexto || contexto.etapa_ctc !== cambio.id || contexto.entrante !== ctcDfm(cambio)
      || contexto.saliente !== f.vehiculo_sustituido || contexto.reserva !== f.vehiculo_reserva
      || String(contexto.pa) !== String(f.numero_parada) || !rec.id)
    throw Error('Guarda primero el cambio de tractora con la recuperación pendiente. Vuelve a abrir la ficha para confirmar la entrega.');
  if (!rec.fecha_inicio_real || !rec.fecha_fin_real || !rec.fecha_real ||
      rec.fecha_inicio_real > rec.fecha_fin_real || rec.fecha_fin_real !== rec.fecha_real)
    throw Error('Revisa la T de recuperación. Indica el inicio y haz coincidir Fin real y Fecha realizada.');
  if ((cambio.fecha_real || cambio.fecha_fin_real) > rec.fecha_real)
    throw Error('La recuperación de ruta es anterior al fin del cambio de tractora.');
  const fecha = value => value.slice(0,10).split('-').reverse().join('/') + ' ' + value.slice(11,16);
  return {
    mensaje: [
      'Confirmar CTC · PA-' + contexto.pa,
      'Entregar el ' + contexto.saliente + ' y pasarlo a inactivos.',
      'Recuperar la ruta con el ' + contexto.entrante + ' (' + contexto.matricula + ') y liberar el ' + contexto.reserva + '.',
      'Inicio de recuperación ' + fecha(rec.fecha_inicio_real),
      'Fin de recuperación ' + fecha(rec.fecha_real),
      '¿Confirmas la entrega y el cierre?'
    ].join('\n'),
    firmar(etapas) {
      const t = etapas.find(item => item.id === rec.id);
      return { accion:'entregar_recuperar_liberar', contexto, id:t.id, version:t.version,
        inicio:t.fecha_inicio_real, fin:t.fecha_fin_real, realizada:t.fecha_real };
    }
  };
}
