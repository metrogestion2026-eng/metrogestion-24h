import { detail, element } from '../../r1-alpha17/src/dom.js';
import { createStagesToggle } from './stages-collapse.js?v=75.18';
import { openHotelEditor } from './hotel-editor.js?v=75.27-tipo-recuperacion-001';
import { createStageDocuments, summarizeDocuments } from '../../r1-alpha67/src/hotel-documents.js';
import { openStageDetail } from '../../r1-alpha67/src/stage-detail.js';
import { createOperationalDates, createSubstitutionBilling } from './card-operational.js?v=75.25-continuidad-001';
import { substitutionOwnershipText } from './substitution-imputation.js?v=75.25-continuidad-001';
import { createQuickStageControl } from './stage-quick.js?v=75.27-tipo-recuperacion-001';
import { createStageReopenControl } from './stage-reopen.js';
import { renderAnnotationsChronology } from './annotations.js';
import { STATE_LABELS } from '../../r1-alpha53/src/hotel-utils.js';

export function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
}

export function titleFor(row) {
  if (row.dfm) {
    return `${String(row.dfm).startsWith('R') ? 'Semirremolque' : 'DFM'} ${row.dfm} · ${row.matricula || '—'}`;
  }
  return `Reserva ${row.reserva || '—'} · ${row.matricula_reserva || '—'}`;
}

function stageStatus(stage) {
  if (stage.cancelado || stage.estado === 'anulada') return 'Anulada';
  if (stage.estado_catalogo_codigo && stage.estado_catalogo_codigo !== stage.estado) return stage.estado_catalogo_codigo;
  return ({
    pendiente: 'Pendiente',
    programada: 'Programada',
    en_curso: 'En curso',
    realizada: 'Realizada',
  })[stage.estado] || stage.estado || '—';
}

function stageDate(stage) {
  if (stage.cancelado || stage.estado === 'anulada') return '';
  if (stage.estado === 'realizada') {
    return stage.fecha_real || stage.fecha_fin_real || stage.fecha_inicio_real || '';
  }
  if (stage.estado === 'en_curso') return stage.fecha_inicio_real || stage.fecha_prevista || '';
  return stage.fecha_prevista || '';
}

export function documentsForStages(stages, documentsByGroup) {
  return stages.flatMap(stage => documentsByGroup.get(stage.grupo_documental_id) || []);
}

function renderHistoricalStage(stage, documentsByGroup, canEditDocuments, onDocumentsChanged) {
  const documents = () => documentsByGroup.get(stage.grupo_documental_id) || [];
  const host = element('section', {
    className: 'a53-history-stage a56-history-stage',
    dataset: { stageId: stage.id || '' },
  });

  const openButton = element('button', {
    className: 'a56-history-stage-open',
    type: 'button',
    title: 'Abrir ficha completa de esta T',
  }, [
    element('span', { text: `${stage.posicion ?? '—'}T · ${stage.nombre || 'T sin nombre'}` }),
    element('small', { text: 'Ver ficha' }),
  ]);
  openButton.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    openStageDetail(stage, { documents: documents() });
  });

  const head = element('div', { className: 'a53-history-stage-head' }, [
    openButton,
    element('span', { className: 'badge', text: stageStatus(stage) }),
  ]);
  const meta = [
    stage.lugar,
    stageDate(stage) ? formatDateTime(stageDate(stage)) : 'Sin fecha',
  ].filter(Boolean).join(' · ');

  host.append(head, element('div', { className: 'a53-history-stage-meta', text: meta }));
  if (stage.observaciones) host.append(element('p', { text: stage.observaciones }));
  if ((stage.cancelado || stage.estado === 'anulada') && stage.motivo_cancelacion) {
    host.append(element('div', {
      className: 'notice danger',
      text: `T anulada: ${stage.motivo_cancelacion}`,
    }));
  }

  // En Histórico no se permite marcar una T como realizada, pero sí completar
  // una T que se cerró rápidamente desde la Pizarra actual.
  host.append(createQuickStageControl(stage, { historical: true }));
  host.append(createStageReopenControl(stage));

  host.append(createStageDocuments(stage, {
    canEdit: canEditDocuments,
    documents: documents(),
    context: 'Documento único de la T: se muestra en esta fecha y en las demás fichas de su recorrido.',
    onChanged: next => {
      documentsByGroup.set(stage.grupo_documental_id, next);
      onDocumentsChanged();
    },
  }));
  return host;
}

export function renderHistoricalCard(
  row,
  stages,
  documentsByGroup,
  manualNotes,
  generatedCancellations,
  access,
  onSaved,
  onAnnulGeneratedNote
) {
  const flags = [];
  if (row.retirado_hotel_activo) flags.push('Retirado del Hotel activo');
  if (row.cancelado) {
    flags.push(`Cancelado${row.motivo_cancelacion ? `: ${row.motivo_cancelacion}` : ''}`);
  }

  const card = element('article', {
    className: 'card hotel-card',
    dataset: { state: row.estado || '' },
  });
  card.append(
    element('div', { className: 'hotel-card-head' }, [
      element('div', {}, [
        element('h3', { text: titleFor(row) }),
        flags.length ? element('div', { className: 'muted', text: flags.join(' · ') }) : null,
      ]),
      element('span', {
        className: 'badge',
        text: row.numero_parada ? `Actuación ${row.numero_parada}` : 'Sin n.º de actuación',
      }),
    ]),
    createOperationalDates(row, stages),
    element('div', { className: 'detail-grid' }, [
      detail('Estado', STATE_LABELS[row.estado] || row.estado),
      detail('Modalidad operativa', row.modalidad_operativa_nombre || row.modalidad_operativa || 'Flujo normal'),
      detail('Reserva', row.reserva),
      substitutionOwnershipText(row) ? detail('Asignación del sustituto ahora', substitutionOwnershipText(row)) : null,
      detail('Prioridad', row.prioridad),
      detail('Lugar', row.lugar),
      detail('Causa', row.causa),
      detail('INC', row.incidencia),
      detail('T realizadas', `${row.t_realizadas ?? 0} de ${row.total_t ?? 0}`),
      detail('Versión', row.version),
      detail('Última modificación', formatDateTime(row.actualizado_en)),
    ])
  );

  const chronology = renderAnnotationsChronology(stages, manualNotes, row.observaciones, {
    generatedCancellations,
    onAnnulGenerated: typeof onAnnulGeneratedNote === 'function'
      ? stage => onAnnulGeneratedNote(row.id, stage)
      : null,
  });
  if (chronology) card.append(chronology);

  // Histórico debe permitir al administrador principal corregir la media diaria
  // de kilómetros de sustitución usando el mismo dato y RPC que Hotel/Pizarra.
  card.append(createSubstitutionBilling(row, { allowManual: true }));

  const documentSummary = element('div', { className: 'a53-card-doc-summary' });
  const updateDocumentSummary = () => {
    const summary = summarizeDocuments(documentsForStages(stages, documentsByGroup));
    documentSummary.replaceChildren(
      element('strong', { text: `📎 ${summary.total} archivo${summary.total === 1 ? '' : 's'}` }),
      element('span', {
        className: 'muted',
        text: `${summary.photos} foto${summary.photos === 1 ? '' : 's'} · ${summary.pdfs} PDF${summary.cancelled ? ` · ${summary.cancelled} anulado${summary.cancelled === 1 ? '' : 's'}` : ''}`,
      })
    );
  };

  updateDocumentSummary();
  card.append(documentSummary);
  const stageList = element('div', { className: 'grid' });
  if (!stages.length) {
    stageList.append(element('span', { className: 'muted', text: 'Sin T registradas.' }));
  } else {
    stages
      .slice()
      .sort((a, b) => Number(a.posicion || 0) - Number(b.posicion || 0))
      .forEach(stage => stageList.append(renderHistoricalStage(
        stage,
        documentsByGroup,
        access.editDocuments,
        updateDocumentSummary
      )));
  }
  const { button: toggle } = createStagesToggle(stageList, () => stages.filter(stage => !stage.cancelado && stage.estado !== 'anulada').length);
  card.append(element('div', { className: 'hotel-stage-heading' }, [
    element('h4', { text: 'T de la actuación' }),
    toggle
  ]), stageList);

  if (access.editFicha) {
    const button = element('button', {
      className: 'button primary compact',
      type: 'button',
      text: 'Editar ficha histórica',
    });
    button.addEventListener('click', () => openHotelEditor(row.id, { onSaved }));
    card.append(element('div', { className: 'reserve-actions' }, [button]));
  }
  return card;
}
