import { isCtc, ctcDfm, ctcName } from './ctc.js?v=75.28';
import { element } from '../../r1-alpha17/src/dom.js';
import { createStagesToggle } from './stages-collapse.js?v=75.18';
import {
  bindCheckbox, bindText, createCheckbox, createInput, createTextarea,
  fieldLabel, makeNewStage, makeNewWork, stagesPayload
} from '../../r1-alpha17/src/modules/hotel-editor-utils.js';
import { createEditableCatalogueField, findCatalogueItem } from './editable-catalogue.js?v=75.26-taller-hitos-001';
import { catalogueCodeForOperationalState, deriveStageOperationalState } from './stage-operational-state.js?v=75.26-taller-hitos-001';
import { usesWorkshopMilestones } from './workshop-milestones.js?v=75.26-taller-hitos-001';
import { createStageDocuments } from '../../r1-alpha67/src/hotel-documents.js';
import { createPendingStageDocuments } from './editor-pending-documents.js?v=75.23-hf15';
import {
  activeStageCount,
  moveActiveStageToPosition,
  renumberActiveStages,
} from './stage-order.js?v=75.26-stage-order-001';

export function stagesPayloadWithCatalogues(stages) {
  return stagesPayload(stages).map((payload, index) => ({
    ...payload,
    estado_catalogo_codigo: stages[index]?.estado_catalogo_codigo || payload.estado,
    taller_nombre: stages[index]?.taller_nombre || '',
    centro_nombre: stages[index]?.centro_nombre || ''
  }));
}

function findType(catalogue, value) {
  return findCatalogueItem(catalogue, value);
}

function displayType(catalogue, value) {
  const item = findType(catalogue, value);
  return item?.nombre || String(value || '');
}

function createStageTypeField(detail, stage, markDirty, onOperationalChange) {
  if (stage.accion_sistema === 'recuperar_y_liberar') {
    // Mostrar el tipo real incluso en fichas antiguas sin modificar su valor guardado.
    return fieldLabel('Tipo de T', element('input', {
      type: 'text', readonly: '', value: stage.nombre?.startsWith('Recuperar ruta con ') ? stage.nombre : 'Recuperar ruta y liberar reserva',
    }));
  }
  return createEditableCatalogueField('Tipo de T', detail.catalogos.tipos_etapa || [], stage.tipo_etapa || '', {
    placeholder: 'Elige un tipo de T o escribe uno nuevo',
    hint: 'Los tipos especiales conservan sus movimientos; un tipo nuevo se trata como informativo.',
    onChange: (item, typed) => {
      stage.tipo_etapa = item?.codigo || String(typed ?? '').trim();
      markDirty();
      onOperationalChange?.();
    }
  }).field;
}

function createEditableWorkType(detail, work, markDirty, onLabelChanged) {
  const catalogue = detail.catalogos.tipos_trabajo || [];
  return createEditableCatalogueField('Tipo', catalogue, work.tipo_trabajo, {
    placeholder: 'Elige un tipo o escribe uno nuevo',
    hint: 'Puedes elegir uno existente o escribir uno nuevo. Al guardar, el nuevo tipo quedará añadido al listado.',
    onChange: (item, typed) => {
      work.tipo_trabajo = item?.codigo || typed;
      onLabelChanged(displayType(catalogue, work.tipo_trabajo) || 'Trabajo');
      markDirty();
    }
  }).field;
}

function createWorkshopEditor(detail, stage, markDirty, onWorkshopChanged) {
  return createEditableCatalogueField('Taller', detail.catalogos.talleres || [], stage.taller_id || stage.taller_nombre || '', {
    placeholder: 'Elige un taller o escribe uno nuevo',
    hint: 'Un taller nuevo se incorporará al listado al guardar la ficha.',
    onChange: (item, typed) => {
      const previous = `${stage.taller_id || ''}|${stage.taller_nombre || ''}`;
      stage.taller_id = item?.id || null;
      stage.taller_nombre = item ? '' : typed;
      const current = `${stage.taller_id || ''}|${stage.taller_nombre || ''}`;
      if (previous !== current) {
        stage.centro_taller_id = null;
        stage.centro_nombre = '';
        onWorkshopChanged?.();
      }
      markDirty();
    }
  });
}

function centresForStage(detail, stage) {
  return (detail.catalogos.talleres || []).find(item => item.id === stage.taller_id)?.centros || [];
}

function createCenterEditor(detail, stage, markDirty) {
  const editor = createEditableCatalogueField('Centro', centresForStage(detail, stage), stage.centro_taller_id || stage.centro_nombre || '', {
    placeholder: 'Elige un centro o escribe uno nuevo',
    hint: 'El centro se guarda dentro del taller elegido y aparecerá en su listado.',
    onChange: (item, typed) => {
      stage.centro_taller_id = item?.id || null;
      stage.centro_nombre = item ? '' : typed;
      markDirty();
    }
  });
  return { ...editor, rebuildForWorkshop() { editor.rebuild(centresForStage(detail, stage), '', true); } };
}

function renderWorks(detail, stage, worksHost, markDirty) {
  worksHost.replaceChildren();

  if (!stage.trabajos.length) {
    worksHost.append(element('p', { className: 'muted', text: 'Sin trabajos detallados.' }));
  }

  stage.trabajos.forEach((work, workIndex) => {
    const workCard = element('article', {
      className: `editor-work-card${work.cancelado ? ' cancelled' : ''}`
    });
    const workTitle = element('strong', {
      text: `${workIndex + 1}. ${displayType(detail.catalogos.tipos_trabajo, work.tipo_trabajo) || 'Trabajo'}`
    });
    const typeField = createEditableWorkType(
      detail,
      work,
      markDirty,
      label => { workTitle.textContent = `${workIndex + 1}. ${label}`; }
    );

    const category = createInput({ value: work.categoria_tecnica || '' });
    bindText(category, work, 'categoria_tecnica', markDirty);
    const km = createInput({ type: 'number', min: 0, step: 1, value: work.km_averia ?? '' });
    bindText(km, work, 'km_averia', markDirty, value => value === '' ? '' : Number(value));
    const expediente = createInput({ value: work.expediente || '' });
    bindText(expediente, work, 'expediente', markDirty);
    const reason = createTextarea(work.motivo_entrada || '');
    bindText(reason, work, 'motivo_entrada', markDirty);
    const diagnosis = createTextarea(work.diagnostico_real || '');
    bindText(diagnosis, work, 'diagnostico_real', markDirty);
    const description = createTextarea(work.descripcion || '');
    bindText(description, work, 'descripcion', markDirty);
    const appraisal = createTextarea(work.peritaje_estado || '');
    bindText(appraisal, work, 'peritaje_estado', markDirty);
    const observations = createTextarea(work.observaciones || '');
    bindText(observations, work, 'observaciones', markDirty);

    const cancelled = createCheckbox(
      work.id ? 'Cancelar o restaurar trabajo, conservando el histórico' : 'Descartar trabajo nuevo',
      work.cancelado
    );
    const cancelReason = createTextarea(work.motivo_cancelacion || '');
    bindText(cancelReason, work, 'motivo_cancelacion', markDirty);
    const cancelBox = element('div', { className: 'editor-conditional' }, [
      fieldLabel('Motivo obligatorio', cancelReason)
    ]);

    const refreshCancellation = () => {
      cancelBox.classList.toggle('hidden', !work.cancelado || !work.id);
      workCard.classList.toggle('cancelled', work.cancelado);
    };

    bindCheckbox(cancelled.input, work, 'cancelado', markDirty, checked => {
      if (!work.id && checked) {
        stage.trabajos.splice(workIndex, 1);
        renderWorks(detail, stage, worksHost, markDirty);
        return;
      }
      refreshCancellation();
    });
    refreshCancellation();

    workCard.append(
      element('div', { className: 'editor-work-header' }, [
        workTitle,
        element('span', { className: 'badge', text: work.id ? `Versión ${work.version}` : 'Nuevo' })
      ]),
      element('div', { className: 'editor-grid' }, [
        typeField,
        fieldLabel('Categoría técnica', category),
        fieldLabel('Kilómetros', km),
        fieldLabel('Expediente', expediente)
      ]),
      element('div', { className: 'editor-grid editor-grid-two' }, [
        fieldLabel('Motivo de entrada / primer diagnóstico', reason),
        fieldLabel('Diagnóstico real', diagnosis),
        fieldLabel('Descripción', description),
        fieldLabel('Peritaje / estado', appraisal),
        fieldLabel('Observaciones', observations)
      ]),
      cancelled.label,
      cancelBox
    );
    worksHost.append(workCard);
  });
}

export function renderStagesSection(detail, markDirty, onOperationalChange, {
  documentsByGroup = null,
  canEditDocuments = false,
} = {}) {
  const section = element('section', { className: 'editor-section editor-stages-section' }, [
    element('div', { className: 'editor-section-heading' }, [
      element('div', {}, [
        element('h3', { text: '4. T y trabajos asociados' }),
        element('p', {
          className: 'muted',
          text: 'Escribe una posición para insertar la T en ese lugar: las siguientes se desplazan automáticamente. Las flechas hacen el mismo movimiento; las T y trabajos no se borran.'
        })
      ])
    ])
  ]);
  const stagesHost = element('div', { className: 'editor-stages' });
  const disclosure = createStagesToggle(stagesHost, () => detail.etapas.filter(stage => !stage.cancelado && stage.estado !== 'anulada').length);
  section.querySelector('.editor-section-heading').append(disclosure.button);
  const addStageButton = element('button', { className: 'button secondary', type: 'button', text: '+ Añadir T' });
  const cancelledButton = element('button', {
    className: 'button secondary compact',
    type: 'button',
    text: 'Acceder a T anuladas'
  });
  const modeMessage = element('span', { className: 'muted' });
  const modeBar = element('div', { className: 'editor-row-actions a75-cancelled-stages-bar' }, [
    cancelledButton,
    modeMessage
  ]);
  let showingCancelled = false;

  const renderStages = () => {
    disclosure.refresh();
    stagesHost.replaceChildren();
    const indexedStages = detail.etapas.map((stage, stageIndex) => ({ stage, stageIndex }));
    const cancelledCount = indexedStages.filter(({ stage }) => stage.cancelado).length;
    const visibleStages = indexedStages.filter(({ stage }) => stage.cancelado === showingCancelled);

    cancelledButton.hidden = cancelledCount === 0 && !showingCancelled;
    cancelledButton.textContent = showingCancelled
      ? '← Volver a T activas'
      : `Acceder a T anuladas (${cancelledCount})`;
    modeMessage.textContent = showingCancelled
      ? 'Las T anuladas se conservan únicamente como histórico y pueden restaurarse.'
      : `${visibleStages.length} T activa${visibleStages.length === 1 ? '' : 's'}`;
    addStageButton.hidden = showingCancelled;

    if (!visibleStages.length) {
      stagesHost.append(element('p', {
        className: 'muted',
        text: showingCancelled ? 'Esta ficha no tiene T anuladas.' : 'No hay T activas en esta ficha.'
      }));
    }

    visibleStages.forEach(({ stage, stageIndex }, visibleIndex) => {
      const stageCard = element('article', {
        className: `editor-stage-card${stage.cancelado ? ' cancelled' : ''}`
      });

      const up = element('button', { className: 'button secondary compact', type: 'button', text: '↑', title: 'Subir T' });
      const down = element('button', { className: 'button secondary compact', type: 'button', text: '↓', title: 'Bajar T' });
      up.disabled = showingCancelled || visibleIndex === 0;
      down.disabled = showingCancelled || visibleIndex === visibleStages.length - 1;
      up.addEventListener('click', () => {
        moveActiveStageToPosition(detail.etapas, stage, visibleIndex);
        markDirty();
        renderStages();
      });
      down.addEventListener('click', () => {
        moveActiveStageToPosition(detail.etapas, stage, visibleIndex + 2);
        markDirty();
        renderStages();
      });

      const stageHeader = element('div', { className: 'editor-stage-header' }, [
        element('div', {}, [
          element('strong', { text: `${stage.posicion}T · ${stage.nombre || 'Sin nombre'}` }),
          element('div', { className: 'muted', text: stage.id ? `Versión ${stage.version}` : 'Nueva T sin guardar' })
        ]),
        element('div', { className: 'editor-row-actions' }, [up, down])
      ]);

      const name = createInput({ value: stage.nombre || '' });
      bindText(name, stage, 'nombre', markDirty);
      const position = createInput({
        type: 'number',
        min: 1,
        max: Math.max(1, activeStageCount(detail.etapas)),
        step: 1,
        value: stage.posicion,
      });
      position.addEventListener('input', () => {
        const requested = Number(position.value);
        if (Number.isInteger(requested)) stage.posicion = requested;
        markDirty();
      });
      position.addEventListener('change', () => {
        if (stage.cancelado) return;
        moveActiveStageToPosition(detail.etapas, stage, position.value);
        markDirty();
        renderStages();
      });
      position.addEventListener('keydown', event => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        position.blur();
      });
      const stageStateEditor = createEditableCatalogueField('Estado', detail.catalogos.estados_etapa || [], stage.estado_catalogo_codigo || (stage.estado === 'anulada' ? 'pendiente' : stage.estado), {
        placeholder: 'Elige un estado o escribe uno nuevo',
        hint: 'La etiqueta nueva se añadirá al listado sin alterar el estado operativo interno.',
        onChange: (item, typed) => {
          if (item) {
            stage.estado = item.estado_operativo || item.codigo;
            stage.estado_catalogo_codigo = item.codigo;
          } else if (typed) {
            stage.estado_catalogo_codigo = typed;
            if (!['pendiente', 'programada', 'en_curso', 'realizada'].includes(stage.estado)) stage.estado = 'pendiente';
          } else {
            stage.estado = 'pendiente';
            stage.estado_catalogo_codigo = 'pendiente';
          }
          markDirty();
        }
      });
      stageStateEditor.field.dataset.validationKey = `stage:${stage.client_key || stage.id || stage.posicion}:estado`;
      const stageState = stageStateEditor.input;
      const incoming = createInput({ value: ctcDfm(stage), placeholder: 'DFM de la nueva tractora' });
      const incomingField = fieldLabel('Tractora que asume la ruta (DFM)', incoming);
      const vehicles = element('datalist', { id: 'ctc-' + crypto.randomUUID() });
      for (const v of detail.catalogos.vehiculos || []) {
        if (v.dfm && ![detail.ficha.vehiculo_sustituido, detail.ficha.vehiculo_reserva].includes(v.dfm)) {
          vehicles.append(element('option', { value: v.dfm, label: v.matricula || '' }));
        }
      }
      incoming.setAttribute('list', vehicles.id);
      incomingField.append(vehicles);
      const previousName = isCtc(stage) ? 'Nueva T' : stage.nombre;
      const syncCtc = () => {
        const enabled = isCtc(stage);
        incomingField.hidden = !enabled;
        incomingField.style.display = enabled ? '' : 'none';
        incoming.disabled = !enabled;
        incoming.required = enabled;
        if (enabled || name.readOnly) {
          stage.nombre = enabled ? ctcName(incoming.value.trim()) : previousName;
          name.value = stage.nombre;
        }
        name.readOnly = enabled;
      };
      syncCtc();
      incoming.addEventListener('input', () => { syncCtc(); markDirty(); onOperationalChange?.(); });
      const stageTypeField = createStageTypeField(detail, stage, markDirty, () => {
        syncCtc();
        onOperationalChange?.();
      });
      stageTypeField.dataset.validationKey = `stage:${stage.client_key || stage.id || stage.posicion}:tipo_etapa`;
      let centerEditor;
      const workshopEditor = createWorkshopEditor(detail, stage, markDirty, () => centerEditor?.rebuildForWorkshop());
      centerEditor = createCenterEditor(detail, stage, markDirty);

      const stagePlace = createInput({ value: stage.lugar || '' });
      bindText(stagePlace, stage, 'lugar', markDirty);
      const planned = createInput({ type: 'datetime-local', value: stage.fecha_prevista || '' });
      bindText(planned, stage, 'fecha_prevista', markDirty);
      const started = createInput({ type: 'datetime-local', value: stage.fecha_inicio_real || '' });
      bindText(started, stage, 'fecha_inicio_real', markDirty);
      const finished = createInput({ type: 'datetime-local', value: stage.fecha_fin_real || '' });
      bindText(finished, stage, 'fecha_fin_real', markDirty);
      const realized = createInput({ type: 'datetime-local', value: stage.fecha_real || '' });
      bindText(realized, stage, 'fecha_real', markDirty);

      const refreshOperationalState = () => {
        if (stage.cancelado) return;
        const nextState = deriveStageOperationalState(stage, detail.ficha.modelo_flujo_taller || 'legacy');
        const nextCode = catalogueCodeForOperationalState(detail.catalogos.estados_etapa || [], nextState);
        const changed = stage.estado !== nextState || stage.estado_catalogo_codigo !== nextCode;
        stage.estado = nextState;
        stage.estado_catalogo_codigo = nextCode;
        stageStateEditor.rebuild(detail.catalogos.estados_etapa || [], nextCode, true);
        if (changed) markDirty();
        onOperationalChange?.();
      };
      [planned, started, finished, realized].forEach(control => {
        control.addEventListener('input', refreshOperationalState);
        control.addEventListener('change', refreshOperationalState);
      });
      // Abrir o reordenar no modifica estados históricos. Recalcular únicamente
      // al editar un hito, o al preparar una T nueva sin identidad persistida.
      if (!stage.id) refreshOperationalState();

      const stageType = String(stage.tipo_etapa || '').trim().toLocaleLowerCase('es-ES');
      const isNewFlowEntry = usesWorkshopMilestones(stage, detail.ficha.modelo_flujo_taller);
      const isProcedure = stageType === 'trámite' || stageType === 'tramite';
      const grid = element('div', { className: 'editor-grid' }, [
        fieldLabel('Nombre de la T', name),
        fieldLabel('Posición', position),
        stageStateEditor.field,
        stageTypeField,
        incomingField,
        workshopEditor.field,
        centerEditor.field,
        fieldLabel('Lugar / referencia', stagePlace),
        fieldLabel('Fecha programada', planned),
        fieldLabel(isNewFlowEntry ? 'Fecha entrada' : (isProcedure ? 'Fecha inicio trámite' : 'Inicio real'), started),
        fieldLabel(isNewFlowEntry ? 'Acabado' : (isProcedure ? 'Fin del trámite' : 'Fin real'), finished),
        fieldLabel(isNewFlowEntry ? 'Recogido' : (isProcedure ? 'Asunto arreglado' : 'Fecha realizada'), realized)
      ]);

      const stageObservations = createTextarea(stage.observaciones || '');
      bindText(stageObservations, stage, 'observaciones', markDirty);

      const stageCancelled = createCheckbox(
        stage.id ? 'Anular o restaurar esta T, conservando su histórico' : 'Descartar esta T nueva',
        stage.cancelado
      );
      const stageCancelReason = createTextarea(stage.motivo_cancelacion || '');
      bindText(stageCancelReason, stage, 'motivo_cancelacion', markDirty);
      const stageCancelBox = element('div', { className: 'editor-conditional' }, [
        fieldLabel('Motivo obligatorio de anulación', stageCancelReason)
      ]);
      const refreshStageCancellation = () => {
        stageCancelBox.classList.toggle('hidden', !stage.cancelado || !stage.id);
        stageStateEditor.setDisabled(detail.ficha.modelo_flujo_taller === 'entrada_hitos_v1' || stage.cancelado);
        stageCard.classList.toggle('cancelled', stage.cancelado);
      };
      bindCheckbox(stageCancelled.input, stage, 'cancelado', markDirty, checked => {
        if (!stage.id && checked) {
          detail.etapas.splice(stageIndex, 1);
          renumberActiveStages(detail.etapas);
          renderStages();
          return;
        }
        if (!checked && stage.estado === 'anulada') {
          stage.estado = 'pendiente';
          stage.estado_catalogo_codigo = 'pendiente';
          stageState.value = 'Pendiente';
        }
        refreshStageCancellation();
        onOperationalChange?.();
        if (!checked && showingCancelled) {
          const [restoredStage] = detail.etapas.splice(stageIndex, 1);
          detail.etapas.push(restoredStage);
          renumberActiveStages(detail.etapas);
          showingCancelled = false;
          renderStages();
        }
      });
      refreshStageCancellation();

      const worksHost = element('div', { className: 'editor-works' });
      renderWorks(detail, stage, worksHost, markDirty);
      const addWorkButton = element('button', { className: 'button secondary compact', type: 'button', text: '+ Añadir trabajo' });
      addWorkButton.addEventListener('click', () => {
        stage.trabajos.push(makeNewWork());
        markDirty();
        renderWorks(detail, stage, worksHost, markDirty);
      });

      const documentsSection = documentsByGroup instanceof Map
        ? (stage.id
            ? createStageDocuments(stage, {
                canEdit: canEditDocuments,
                documents: documentsByGroup.get(stage.grupo_documental_id) || [],
                context: 'Añade PDF o fotografías directamente desde esta pantalla de edición. Se vinculan a esta T y quedan disponibles también en Histórico.',
                onChanged: next => {
                  if (stage.grupo_documental_id) documentsByGroup.set(stage.grupo_documental_id, next);
                },
              })
            : createPendingStageDocuments(stage, { markDirty }))
        : null;

      stageCard.append(
        stageHeader,
        grid,
        fieldLabel('Observaciones de la T', stageObservations),
        stageCancelled.label,
        stageCancelBox,
        element('div', { className: 'editor-subheading' }, [
          element('strong', { text: 'Trabajos de esta T' }),
          element('div', {
            className: 'muted',
            text: 'El campo Tipo es editable. Los tipos nuevos se incorporan al listado general al guardar la ficha.'
          })
        ]),
        worksHost,
        addWorkButton,
        ...(documentsSection ? [documentsSection] : [])
      );
      stagesHost.append(stageCard);
    });
  };

  addStageButton.addEventListener('click', () => {
    disclosure.setExpanded(true);
    detail.etapas.push({
      ...makeNewStage(detail.etapas.filter(stage => !stage.cancelado)),
      tipo_etapa: ''
    });
    markDirty();
    renderStages();
    onOperationalChange?.();
  });

  detail.onStagesChanged = () => {
    showingCancelled = false;
    renderStages();
    disclosure.setExpanded(true);
  };

  cancelledButton.addEventListener('click', () => {
    disclosure.setExpanded(true);
    showingCancelled = !showingCancelled;
    renderStages();
  });

  renderStages();
  section.append(modeBar, stagesHost, addStageButton);
  return section;
}
