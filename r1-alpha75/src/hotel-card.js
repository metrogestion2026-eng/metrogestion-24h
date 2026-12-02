import { detail, element } from '../../r1-alpha17/src/dom.js';
import { supabase } from '../../r1-alpha17/src/supabase.js';
import { createStagesToggle } from './stages-collapse.js?v=75.18';
import { createStageDocuments, openActuationDocuments, summarizeDocuments } from '../../r1-alpha67/src/hotel-documents.js?v=actuation-documents-001';
import { openStageDetail } from '../../r1-alpha67/src/stage-detail.js';
import { createOperationalDates, createSubstitutionBilling } from './card-operational.js?v=75.25-continuidad-001';
import { substitutionOwnershipText } from './substitution-imputation.js?v=75.25-continuidad-001';
import { createQuickStageControl } from './stage-quick.js?v=75.27-tipo-recuperacion-001';
import { createStageReopenControl } from './stage-reopen.js';
import { renderAnnotationsChronology, renderQuickAnnotationComposer } from './annotations.js';
import {
  STATE_LABELS,
  STAGE_STATE_LABELS,
  formatDateTime,
  vehicleLabel,
  substituteText,
} from '../../r1-alpha53/src/hotel-utils.js?v=75.1';

function stageVisual(stage) {
  if (stage.cancelado === true || stage.estado === 'anulada') {
    return { marker: '×', className: 'stage-cancelled', label: 'Anulada' };
  }
  const customLabel = stage.estado_catalogo_codigo && stage.estado_catalogo_codigo !== stage.estado
    ? stage.estado_catalogo_codigo
    : '';
  if (stage.estado === 'realizada') return { marker: '✓', className: 'stage-done', label: customLabel || 'Realizada' };
  if (stage.estado === 'en_curso') return { marker: '→', className: 'stage-active', label: customLabel || 'En curso' };
  if (stage.estado === 'programada') return { marker: '○', className: 'stage-scheduled', label: customLabel || 'Programada' };
  return { marker: '○', className: 'stage-pending', label: customLabel || STAGE_STATE_LABELS[stage.estado] || stage.estado || 'Pendiente' };
}

function stageDate(stage) {
  if (stage.cancelado === true || stage.estado === 'anulada') return null;
  if (stage.estado === 'realizada') {
    return { label: 'Realizada', value: stage.fecha_real || stage.fecha_fin_real || stage.fecha_inicio_real };
  }
  if (stage.estado === 'en_curso') {
    return { label: 'Inicio', value: stage.fecha_inicio_real || stage.fecha_prevista };
  }
  return { label: 'Programada', value: stage.fecha_prevista };
}

function isInteractiveTarget(target) {
  return Boolean(target?.closest?.('button,a,input,textarea,select,summary,details,label'));
}

function renderStage(stage, documentsByGroup, canEditDocuments, onDocumentsChanged, onMilestoneSaved) {
  const visual = stageVisual(stage);
  const dateInfo = stageDate(stage);
  const meta = [];

  if (stage.lugar) meta.push(stage.lugar);
  if (dateInfo?.value) meta.push(`${dateInfo.label}: ${formatDateTime(dateInfo.value)}`);
  if (!dateInfo?.value && stage.cancelado !== true && stage.estado !== 'anulada') meta.push('Sin fecha');

  const currentDocuments = () => documentsByGroup.get(stage.grupo_documental_id) || [];
  const openDetail = event => {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    openStageDetail(stage, { documents: currentDocuments() });
  };

  const openButton = element('button', {
    className: 'a56-stage-open',
    type: 'button',
    title: 'Abrir la ficha completa de esta T',
    'aria-label': `Abrir ficha completa de ${stage.posicion ?? '—'}T ${stage.nombre || ''}`,
  }, [
    element('span', {
      className: 'a56-stage-title',
      text: `${stage.posicion ?? '—'}T · ${stage.nombre || 'T sin nombre'}`,
    }),
    element('span', { className: 'a56-stage-open-label', text: 'Ver ficha' }),
  ]);
  openButton.addEventListener('click', openDetail);

  const statusLabel = element('span', { className: `hotel-stage-status ${visual.className}`, text: visual.label });
  const metaLine = element('div', { className: 'hotel-stage-meta', text: meta.join(' · ') || 'Sin lugar ni fecha' });
  const marker = element('span', { className: 'a56-stage-marker', text: visual.marker });
  const content = element('div', { className: 'hotel-stage-content' }, [
    element('div', { className: 'hotel-stage-main' }, [
      openButton,
      statusLabel,
    ]),
    metaLine,
  ]);

  if (stage.observaciones) {
    content.append(element('div', { className: 'hotel-stage-note', text: stage.observaciones }));
  }
  if ((stage.cancelado === true || stage.estado === 'anulada') && stage.motivo_cancelacion) {
    content.append(element('div', {
      className: 'hotel-stage-note cancelled-note',
      text: `Motivo: ${stage.motivo_cancelacion}`,
    }));
  }

  // Control nativo de la propia T. Solo se renderiza para el administrador principal.
  let reopenControl = createStageReopenControl(stage);
  content.append(createQuickStageControl(stage, {
    onMilestoneSaved: async result => {
      if (result.etapa?.id !== stage.id) return;
      Object.assign(stage, result.etapa);
      const nextVisual = stageVisual(stage);
      row.className = `a56-stage-row ${nextVisual.className}`;
      statusLabel.className = `hotel-stage-status ${nextVisual.className}`;
      statusLabel.textContent = nextVisual.label;
      marker.textContent = nextVisual.marker;
      const milestones = [
        stage.lugar,
        stage.fecha_inicio_real ? `Entrada: ${formatDateTime(stage.fecha_inicio_real)}` : '',
        stage.fecha_fin_real ? `Terminado: ${formatDateTime(stage.fecha_fin_real)}` : '',
        stage.fecha_real ? `Recogido: ${formatDateTime(stage.fecha_real)}` : '',
      ];
      metaLine.textContent = milestones.filter(Boolean).join(' · ') || 'Sin fecha';
      if (stage.estado === 'realizada') {
        const nextReopen = createStageReopenControl(stage);
        if (reopenControl.isConnected) reopenControl.replaceWith(nextReopen);
        else content.append(nextReopen);
        reopenControl = nextReopen;
      }
      await onMilestoneSaved?.(result);
    },
  }));
  content.append(reopenControl);

  content.append(createStageDocuments(stage, {
    canEdit: canEditDocuments,
    documents: currentDocuments(),
    context: 'Los archivos pertenecen a esta T y permanecen disponibles también en Histórico.',
    onChanged: next => {
      documentsByGroup.set(stage.grupo_documental_id, next);
      onDocumentsChanged();
    },
  }));

  const row = element('section', {
    className: `a56-stage-row ${visual.className}`,
    dataset: { stageId: stage.id || '' },
  }, [
    marker,
    content,
  ]);

  row.addEventListener('click', event => {
    if (isInteractiveTarget(event.target)) return;
    openDetail(event);
  });
  return row;
}

function documentsForStages(stages, documentsByGroup) {
  return stages.flatMap(stage => documentsByGroup.get(stage.grupo_documental_id) || []);
}

function renderStages(stages, documentsByGroup, canEditDocuments, onDocumentsChanged, onMilestoneSaved) {
  const ordered = stages.slice().sort((a, b) =>
    Number(Boolean(a.cancelado)) - Number(Boolean(b.cancelado))
    || Number(a.posicion || 0) - Number(b.posicion || 0)
  );
  const active = ordered.filter(stage => stage.cancelado !== true && stage.estado !== 'anulada');
  const cancelled = ordered.filter(stage => stage.cancelado === true || stage.estado === 'anulada');

  const section = element('section', { className: 'hotel-card-stages' });
  const content = element('div');
  const { button: toggle } = createStagesToggle(content, () => active.length);
  section.append(element('div', { className: 'hotel-stage-heading' }, [
    element('h4', { text: 'T de la actuación' }),
    toggle,
  ]));

  const list = element('div', { className: 'hotel-stage-list' });
  if (!active.length) {
    list.append(element('div', { className: 'hotel-stage-empty', text: 'No hay T activas registradas.' }));
  } else {
    active.forEach(stage => list.append(renderStage(
      stage,
      documentsByGroup,
      canEditDocuments,
      onDocumentsChanged,
      onMilestoneSaved
    )));
  }
  content.append(list);

  if (cancelled.length) {
    const history = element('div', { className: 'hotel-stage-list cancelled-list' });
    cancelled.forEach(stage => history.append(renderStage(
      stage,
      documentsByGroup,
      canEditDocuments,
      onDocumentsChanged,
      onMilestoneSaved
    )));
    content.append(element('details', { className: 'hotel-stage-history' }, [
      element('summary', { text: `T anuladas / histórico · ${cancelled.length}` }),
      history,
    ]));
  }

  section.append(content);
  return section;
}

export function renderHotelCard(row, stages, documentsByGroup, manualNotes, {
  editMode,
  editableIds,
  canEditDocuments,
  canAddNotes,
  canManageNotes,
  generatedCancellations,
  onAddNote,
  onEditNote,
  onDeleteNote,
  onAnnulGeneratedNote,
  onOpenEditor,
  onOpenContinuity,
  onMilestoneSaved,
}) {
  const stateBadge = element('span', {
    className: 'badge hotel-status-badge',
    text: STATE_LABELS[row.estado] || row.estado || 'Sin estado',
  });
  const backgroundBadge = element('span', { className: 'badge', text: `Fondo ${row.fondo_visual || 'blanco'}` });
  const badges = element('div', { className: 'hotel-card-badges' }, [
    element('span', { className: 'badge', text: `Prioridad ${row.prioridad ?? '—'}` }),
    stateBadge,
    backgroundBadge,
    row.trazo_marron
      ? element('span', { className: 'badge hotel-brown-outline-badge', text: 'Trazo marrón' })
      : null,
    row.modalidad_operativa_nombre
      ? element('span', { className: 'badge', text: row.modalidad_operativa_nombre })
      : null,
  ]);

  const editable = editableIds.has(row.id);
  const card = element('article', {
    className: `card hotel-card hotel-final-card hotel-bg-${row.fondo_visual || 'blanco'}${row.trazo_marron ? ' hotel-outline-brown' : ''}`,
    dataset: { state: row.estado || '', recordId: row.id || '' },
  });
  let operationalDates = createOperationalDates(row, stages);
  let completedCount = detail('T realizadas', `${row.t_realizadas ?? 0} de ${row.total_t ?? 0}`);
  let pendingCount = detail('T pendientes', row.t_pendientes ?? 0);

  const refreshSummary = () => {
    card.dataset.state = row.estado;
    stateBadge.textContent = STATE_LABELS[row.estado] || row.estado;
    const nextDates = createOperationalDates(row, stages);
    operationalDates.replaceWith(nextDates);
    operationalDates = nextDates;
    const nextCompleted = detail('T realizadas', `${row.t_realizadas} de ${row.total_t}`);
    completedCount.replaceWith(nextCompleted);
    completedCount = nextCompleted;
    const nextPending = detail('T pendientes', row.t_pendientes);
    pendingCount.replaceWith(nextPending);
    pendingCount = nextPending;
  };
  let summaryGeneration = 0;
  const handleMilestoneSaved = async result => {
    const generation = ++summaryGeneration;
    if (typeof result.registro_estado === 'string') row.estado = result.registro_estado;
    const active = stages.filter(stage => stage.cancelado !== true);
    row.total_t = active.length;
    row.t_realizadas = active.filter(stage => stage.estado === 'realizada').length;
    row.t_pendientes = active.filter(stage => !['realizada', 'anulada'].includes(stage.estado)).length;
    refreshSummary();

    // Una lectura de la vista por acción trae también su color. No recreamos
    // la tarjeta ni sus cargadores de documentos para refrescar el resumen.
    let response;
    try {
      response = await supabase.from('hotel_actual_detalle')
        .select('id,estado,fondo_visual,fecha_parada,fecha_entrada,total_t,t_realizadas,t_pendientes,version')
        .eq('id', row.id).maybeSingle();
    } catch (error) {
      if (generation !== summaryGeneration || !card.isConnected) return;
      throw error;
    }
    if (generation !== summaryGeneration || !card.isConnected) return;
    if (response.error || !response.data) throw response.error || new Error('No se pudo leer el resumen actualizado de la ficha.');
    const previousBackground = row.fondo_visual || 'blanco';
    Object.assign(row, response.data);
    card.classList.remove(`hotel-bg-${previousBackground}`);
    card.classList.add(`hotel-bg-${row.fondo_visual || 'blanco'}`);
    backgroundBadge.textContent = `Fondo ${row.fondo_visual || 'blanco'}`;
    refreshSummary();
    onMilestoneSaved?.(row, stages);
  };

  card.append(
    element('div', { className: 'hotel-card-head' }, [
      element('div', {}, [
        element('h3', { text: vehicleLabel(row) }),
        element('div', { className: 'hotel-substitute-line', text: substituteText(row) }),
        substitutionOwnershipText(row)
          ? element('div', { className: 'muted a75-substitution-owner', text: substitutionOwnershipText(row) })
          : null,
      ]),
      badges,
    ]),
    operationalDates,
    element('div', { className: 'detail-grid' }, [
      detail('N.º de actuación', row.numero_parada),
      detail('Lugar', row.lugar),
      detail('UPC', row.upc),
      detail('Causa', row.causa),
      detail('INC', row.incidencia),
      detail('Próximo', row.proximo),
      completedCount,
      pendingCount,
    ])
  );

  const chronology = renderAnnotationsChronology(stages, manualNotes, row.observaciones, {
    generatedCancellations,
    onEdit: canManageNotes && typeof onEditNote === 'function'
      ? note => onEditNote(row.id, note)
      : null,
    onDelete: canManageNotes && typeof onDeleteNote === 'function'
      ? note => onDeleteNote(row.id, note)
      : null,
    onAnnulGenerated: canManageNotes && typeof onAnnulGeneratedNote === 'function'
      ? stage => onAnnulGeneratedNote(row.id, stage)
      : null,
  });
  if (chronology) {
    chronology.hidden = true;
    const notificationsButton = element('button', {
      className: 'button secondary compact a75-card-notifications-toggle',
      type: 'button',
      text: 'Desplegar notificaciones',
      'aria-expanded': 'false',
      title: 'Mostrar las anotaciones y los pasos realizados de esta ficha',
    });
    notificationsButton.addEventListener('click', () => {
      chronology.hidden = !chronology.hidden;
      notificationsButton.textContent = chronology.hidden
        ? 'Desplegar notificaciones'
        : 'Ocultar notificaciones';
      notificationsButton.setAttribute('aria-expanded', chronology.hidden ? 'false' : 'true');
      notificationsButton.title = chronology.hidden
        ? 'Mostrar las anotaciones y los pasos realizados de esta ficha'
        : 'Ocultar las anotaciones y los pasos realizados de esta ficha';
    });
    card.append(notificationsButton, chronology);
  }
  if (canAddNotes && typeof onAddNote === 'function') {
    card.append(renderQuickAnnotationComposer(text => onAddNote(row.id, text)));
  }

  card.append(createSubstitutionBilling(row, { allowManual: true }));

  const documentSummary = element('div', {
    className: 'a53-card-doc-summary a53-card-doc-summary-action',
    role: 'button',
    tabIndex: 0,
    title: 'Ver todos los archivos de la actuación sin desplegar las T',
    'aria-label': 'Ver todos los archivos de la actuación',
  });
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

  const openDocuments = event => {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    openActuationDocuments(stages, documentsByGroup);
  };
  documentSummary.addEventListener('click', openDocuments);
  documentSummary.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    openDocuments(event);
  });

  updateDocumentSummary();
  card.append(
    documentSummary,
    renderStages(stages, documentsByGroup, canEditDocuments, updateDocumentSummary, handleMilestoneSaved)
  );

  if (editMode && editable) {
    const button = element('button', {
      className: 'button primary a56-open-editor',
      type: 'button',
      text: 'Abrir edición completa',
    });
    button.addEventListener('click', () => onOpenEditor(row.id));
    card.append(button);
    if (typeof onOpenContinuity === 'function') {
      const continuity = element('button', {
        className: 'button secondary a75-open-continuity',
        type: 'button',
        text: 'Continuar sustitución desde otra PA',
      });
      continuity.addEventListener('click', () => onOpenContinuity(row.id));
      card.append(continuity);
    }
  }

  return card;
}
