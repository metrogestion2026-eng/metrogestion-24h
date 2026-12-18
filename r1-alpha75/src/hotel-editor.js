import { prepararCierreCTC } from './ctc-editor.js?v=75.31-ctc';
import { ctcErrors } from './ctc.js?v=75.28';
import { installVehicleCorrection, substituteLabel } from './hotel-vehicle-correction.js?v=75.23-hf25';
import { bindRecoveryPreview } from './hotel-operational-state.js?v=75.28-ctc-001';
import { element } from '../../r1-alpha17/src/dom.js';
import { refreshConfirmedHotelSave } from './hotel-save-completion.js?v=75.23-hf24';
import { createEditorTimestampRestorer, EDITOR_TIMESTAMP_CONTRACT } from './hotel-editor-timestamps.js?v=75.25-editor-fechas-001';
import { classifyHotelEditorSave } from './hotel-editor-save-result.js?v=75.25-editor-fechas-001';
import { revealStagesFor } from './stages-collapse.js?v=75.18';
import { supabase } from '../../r1-alpha17/src/supabase.js';
import { renderMainSections } from './hotel-editor-main.js?v=75.28-ctc-001';
import { renderStagesSection, stagesPayloadWithCatalogues } from './hotel-editor-stages.js?v=75.28-ctc-001';
import { loadDocumentsForGroups } from '../../r1-alpha67/src/hotel-documents.js';
import {
  collectPendingStageDocuments,
  uploadPendingStageDocuments,
} from './editor-pending-documents.js?v=75.23-hf15';
import { manualAnnotationsPayload, renderManualAnnotationsEditor } from './annotations.js';
import { newStageTypeIssues, saveErrorIssues, stageStateMismatchIssues } from './hotel-editor-validation.js?v=75.26-taller-hitos-001';
import {
  displayDateTime, fichaPayload, normalizeDetail, requestId, validate
} from '../../r1-alpha17/src/modules/hotel-editor-utils.js';

function prepareDetail(raw) {
  const detail = normalizeDetail(raw);
  detail.catalogos.estados_etapa ||= [];
  detail.catalogos.tipos_etapa ||= [];
  detail.catalogos.modalidades_operativas ||= [];
  detail.anotaciones_manuales ||= [];
  bindRecoveryPreview(detail.ficha, detail.etapas);
  return detail;
}

function normalizedIdentityValue(value, { upper = false } = {}) {
  const normalized = String(value ?? '').trim();
  return upper ? normalized.toUpperCase() : normalized;
}

function editionIdentity(ficha) {
  return {
    registro_id: normalizedIdentityValue(ficha?.id),
    seguimiento_id: normalizedIdentityValue(ficha?.seguimiento_id),
    pizarra_id: normalizedIdentityValue(ficha?.pizarra_id),
    numero_parada: normalizedIdentityValue(ficha?.numero_parada),
    vehiculo_sustituido: normalizedIdentityValue(ficha?.vehiculo_sustituido, { upper: true }),
    matricula_sustituido: normalizedIdentityValue(ficha?.matricula_sustituido, { upper: true })
  };
}

function sameEditionIdentity(current, loaded) {
  return Object.keys(loaded).every(key => current[key] === loaded[key]);
}

function identityConfirmation(identity) {
  return [
    'Vas a guardar SOLO esta ficha:',
    '',
    `Vehículo: ${identity.vehiculo_sustituido || '—'}`,
    `Actuación: ${identity.numero_parada || '—'}`,
    `Reserva: ${identity.vehiculo_reserva || 'sin reserva'}`,
    '',
    'Comprueba que no sea otra ficha que haya usado la misma reserva.'
  ].join('\n');
}

function alpha72FichaPayload(ficha, detail) {
  return {
    ...fichaPayload(ficha),
    modalidad_operativa: ficha.modalidad_operativa || '',
    fecha_programada_parada: ficha.fecha_programada_parada || '',
    manteniment_fecha_corte: ficha.manteniment_fecha_corte || '',
    manteniment_tancament: ficha.manteniment_tancament || '',
    manteniment_tancament_supervisado: ficha.manteniment_tancament_supervisado === true,
    manteniment_dias_parada_manual: ficha.manteniment_dias_parada_manual ?? '',
    manteniment_km_facturables_manual: ficha.manteniment_km_facturables_manual ?? '',
    anotaciones_manuales: manualAnnotationsPayload(detail)
  };
}

function clearValidationMarks(form) {
  form.querySelectorAll('.editor-field-needs-attention').forEach(field => {
    field.classList.remove('editor-field-needs-attention');
    field.querySelectorAll('[aria-invalid="true"]').forEach(control => control.removeAttribute('aria-invalid'));
  });
  form.querySelectorAll('.editor-field-error').forEach(message => message.remove());
  form.querySelectorAll('.editor-stage-card.has-validation-error').forEach(card => card.classList.remove('has-validation-error'));
}

function showValidationIssues(form, issues) {
  clearValidationMarks(form);
  let firstField = null;
  issues.forEach(issue => {
    if (!issue?.key) return;
    const field = [...form.querySelectorAll('[data-validation-key]')]
      .find(candidate => candidate.dataset.validationKey === issue.key);
    if (!field) return;
    field.classList.add('editor-field-needs-attention');
    field.closest('.editor-stage-card')?.classList.add('has-validation-error');
    const control = field.querySelector('input,select,textarea,button');
    control?.setAttribute('aria-invalid', 'true');
    field.append(element('small', {
      className: 'editor-field-error',
      text: `⚠ Modifica esta casilla: ${issue.message}`
    }));
    firstField ||= field;
  });
  if (!firstField) return false;
  revealStagesFor(firstField);
  firstField.scrollIntoView({ behavior: 'smooth', block: 'center' });
  window.setTimeout(() => firstField.querySelector('input,select,textarea,button')?.focus({ preventScroll: true }), 350);
  return true;
}

function renderErrors(host, errors) {
  host.replaceChildren();
  host.classList.toggle('hidden', errors.length === 0);
  if (!errors.length) return;
  host.append(element('strong', { text: 'Corrige antes de guardar:' }));
  const list = element('ul');
  errors.forEach(error => list.append(element('li', { text: error?.message || error })));
  host.append(list);
}

function savedMessage(saved) {
  const auditEvents = Number(saved?.eventos_auditoria || 0);
  const catalogues = saved?.catalogos_nuevos || {};
  const labels = [['estados','estado de ficha'],['estados_etapa','estado de T'],['tipos_etapa','tipo de T'],['talleres','taller'],['centros','centro'],['tipos_trabajo','tipo de trabajo']];
  const added = labels.map(([key,label]) => [Number(catalogues[key] || 0),label]).filter(([count]) => count > 0).map(([count,label]) => `${count} ${label}${count === 1 ? '' : 's'} nuevo${count === 1 ? '' : 's'}`);
  const parts = [auditEvents ? `${auditEvents} cambio${auditEvents === 1 ? '' : 's'} auditado${auditEvents === 1 ? '' : 's'}` : 'sin cambios adicionales que auditar'];
  const impact = saved?.impacto_operativo || {};
  const operationalEffects = [
    [Number(impact.recogidas_anuladas || 0), 'recogida dependiente anulada', 'recogidas dependientes anuladas'],
    [Number(impact.recogidas_restauradas || 0), 'recogida dependiente restaurada', 'recogidas dependientes restauradas'],
    [Number(impact.recogidas_creadas || 0), 'recogida creada', 'recogidas creadas'],
    [Number(impact.recuperaciones_creadas || 0), 'recuperación creada', 'recuperaciones creadas'],
    [Number(impact.recuperaciones_anuladas || 0), 'recuperación anulada', 'recuperaciones anuladas'],
    [Number(impact.fechas_manteniment_actualizadas || 0), 'fecha de MANTENIMENT recalculada', 'fechas de MANTENIMENT recalculadas']
  ].filter(([count]) => count > 0).map(([count, singular, plural]) => `${count} ${count === 1 ? singular : plural}`);
  if (saved?.reactivacion_coherente) parts.unshift('reactivación completa: ficha, T final y reserva sincronizadas');
  if (operationalEffects.length) parts.unshift(`efecto operativo aplicado: ${operationalEffects.join(', ')}`);
  else if (impact.manteniment_encolado) parts.unshift('efecto operativo revisado; envío a MANTENIMENT encolado, pendiente de aplicación autorizada');
  if (added.length) parts.push(`listados actualizados: ${added.join(', ')}`);
  return `✓ Ficha guardada: ${parts.join(' · ')}. Referencia ${saved?.request_id || '—'}.`;
}

export async function openHotelEditor(registroId, { onSaved } = {}) {
  let detail;
  let loadedIdentity;
  let dirty = false;
  let saving = false;
  let resultUncertain = false;
  let pendingDocumentRetry = null;

  const overlay = element('div', {
    className: 'hotel-editor-overlay',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': 'Edición completa de Hotel'
  });
  const panel = element('section', { className: 'hotel-editor-panel' });
  const body = element('div', { className: 'hotel-editor-body' });
  const status = element('div', {
    className: 'hotel-editor-status',
    role: 'status',
    'aria-live': 'polite'
  });
  const closeButton = element('button', {
    className: 'button secondary compact',
    type: 'button',
    text: 'Cerrar'
  });
  const versionBadge = element('span', { className: 'badge', text: 'Cargando…' });
  const title = element('h2', { text: 'Edición completa de Hotel' });

  const header = element('header', { className: 'hotel-editor-header' }, [
    element('div', {}, [
      element('p', { className: 'eyebrow', text: 'Hotel · guardado único y auditado' }),
      title
    ]),
    element('div', { className: 'hotel-editor-header-actions' }, [versionBadge, closeButton])
  ]);
  panel.append(header, status, body);
  overlay.append(panel);
  document.body.append(overlay);
  document.body.classList.add('editor-open');

  const markDirty = () => {
    dirty = true;
    status.className = 'hotel-editor-status';
    status.textContent = 'Cambios pendientes de guardar.';
  };
  const close = (force = false) => {
    if (saving && !force) return;
    if (!force && dirty && !window.confirm('Hay cambios sin guardar. ¿Cerrar igualmente?')) return;
    document.removeEventListener('keydown', handleKeydown);
    overlay.remove();
    document.body.classList.remove('editor-open');
  };
  const handleKeydown = event => {
    if (event.key === 'Escape') close(false);
  };
  document.addEventListener('keydown', handleKeydown);
  closeButton.addEventListener('click', () => close(false));
  const refreshSavedView = (closeEditor = false) => refreshConfirmedHotelSave({
    refresh: onSaved,
    close: closeEditor ? () => close(true) : null,
    schedule: (callback, delay) => window.setTimeout(callback, delay),
    onRefreshError: () => window.alert(
      'La ficha ya está guardada. No se ha podido actualizar el listado. '
      + 'Vuelve a abrir la vista para consultar el resultado; no repitas el guardado.'
    ),
  });
  overlay.addEventListener('click', event => {
    if (event.target === overlay) close(false);
  });

  status.textContent = 'Cargando ficha, T, trabajos, documentos y listado de tipos…';
  const [detailResult, vehiclesResult] = await Promise.all([
    supabase.rpc('obtener_ficha_hotel_edicion_alpha72', { p_registro_id: registroId }),
    supabase.from('vehiculos_hotel_autocompletar').select('*').order('dfm', { ascending: true })
  ]);
  if (detailResult.error || !detailResult.data) {
    status.className = 'hotel-editor-status error';
    status.textContent = detailResult.error?.message || 'No se pudo cargar la ficha de edición.';
    return;
  }

  if (detailResult.data.contrato_fechas_editor !== EDITOR_TIMESTAMP_CONTRACT) {
    status.className = 'hotel-editor-status error';
    status.textContent = 'No se puede abrir la edición: la aplicación y el servidor tienen revisiones incompatibles. '
      + 'Deben actualizarse conjuntamente para conservar las fechas exactas. No se ha modificado la ficha.';
    return;
  }

  detail = prepareDetail(detailResult.data);
  const restoreTimestamps = createEditorTimestampRestorer(detailResult.data, detail);
  let documentsByGroup = new Map();
  let documentsWarning = '';
  try {
    documentsByGroup = await loadDocumentsForGroups(
      detail.etapas.map(stage => stage.grupo_documental_id).filter(Boolean)
    );
  } catch (error) {
    documentsWarning = `No se pudo cargar el listado de documentos: ${error?.message || 'error desconocido'}`;
  }
  if (String(detail.ficha?.id || '') !== String(registroId || '')) {
    status.className = 'hotel-editor-status error';
    status.textContent = 'No se ha abierto la ficha solicitada. Cierra y vuelve a intentarlo; no se modificará ningún dato.';
    return;
  }
  loadedIdentity = Object.freeze(editionIdentity(detail.ficha));
  detail.catalogos.vehiculos = vehiclesResult.error ? [] : (vehiclesResult.data || []);
  title.textContent = `Edición completa · ${detail.ficha.vehiculo_sustituido || detail.ficha.vehiculo_reserva || 'Hotel'}`;
  versionBadge.textContent = `Versión ${detail.ficha.version}`;

  const form = element('form', { className: 'hotel-editor-form' });
  form.addEventListener('submit', event => event.preventDefault());
  form.addEventListener('input', event => {
    const field = event.target.closest?.('.editor-field-needs-attention');
    if (!field) return;
    field.classList.remove('editor-field-needs-attention');
    field.querySelector('.editor-field-error')?.remove();
    event.target.removeAttribute?.('aria-invalid');
    if (!field.closest('.editor-stage-card')?.querySelector('.editor-field-needs-attention')) {
      field.closest('.editor-stage-card')?.classList.remove('has-validation-error');
    }
  });
  const systemInfo = element('div', { className: 'editor-system-info' }, [
    element('span', { text: `ID: ${detail.ficha.id}` }),
    element('span', { text: `Pizarra: ${detail.ficha.pizarra_id}` }),
    element('span', { text: `Última modificación: ${displayDateTime(detail.ficha.actualizado_en)}` })
  ]);
  const identityNotice = element('section', {
    className: 'editor-identity-notice',
    'aria-label': 'Identidad protegida de la ficha'
  }, [
    element('p', { className: 'editor-identity-eyebrow', text: 'FICHA QUE SE VA A GUARDAR' }),
    element('strong', {
      text: `${loadedIdentity.vehiculo_sustituido || 'Vehículo sin indicar'} · actuación ${loadedIdentity.numero_parada || 'sin número'}`
    }),
    element('span', { text: substituteLabel(detail.ficha) }),
    element('small', { text: 'La reserva puede reutilizarse y no identifica por sí sola una ficha.' })
  ]);
  const [identification, operation, controls, syncOperationalState, vehicleControls] = renderMainSections(detail, markDirty);
  const annotationsSection = renderManualAnnotationsEditor(detail, markDirty);
  const stagesSection = renderStagesSection(detail, markDirty, syncOperationalState, {
    documentsByGroup,
    canEditDocuments: true,
  });
  const errorsHost = element('div', { className: 'editor-errors hidden' });
  const saveButton = element('button', {
    className: 'button primary',
    type: 'button',
    text: 'Guardar ficha completa'
  });
  const discardButton = element('button', {
    className: 'button secondary',
    type: 'button',
    text: 'Cerrar sin guardar'
  });
  discardButton.addEventListener('click', () => close(false));

  installVehicleCorrection({
    detail, controls: vehicleControls, host: identification, notice: identityNotice, status,
    getIdentity: () => loadedIdentity,
    acceptIdentity: ficha => { loadedIdentity = Object.freeze(editionIdentity(ficha)); },
    rpc: (name, args) => supabase.rpc(name, args),
    isSaving: () => saving || resultUncertain,
    setSaving: (busy, uncertain = false) => {
      saving = busy;
      resultUncertain ||= uncertain;
      saveButton.disabled = busy || resultUncertain;
      discardButton.disabled = busy;
      closeButton.disabled = busy;
    },
    requestId,
    onCorrected: ficha => {
      dirty = true;
      versionBadge.textContent = `Versión ${ficha.version}`;
      title.textContent = `Edición completa · ${ficha.vehiculo_sustituido}`;
      const stamp = systemInfo.lastElementChild;
      if (stamp) stamp.textContent = `Última modificación: ${displayDateTime(ficha.actualizado_en)}`;
    },
  });

  function showUncertainSave(reference) {
    resultUncertain = true;
    saving = false;
    saveButton.disabled = true;
    discardButton.disabled = false;
    closeButton.disabled = false;
    saveButton.textContent = 'Resultado sin confirmar';
    status.className = 'hotel-editor-status error';
    status.textContent = 'No se ha podido confirmar el resultado. Conserva los cambios '
      + 'y vuelve a abrir esta ficha para comprobarla antes de repetir el guardado. '
      + `Referencia ${reference}.`;
  }

  saveButton.addEventListener('click', async () => {
    if (saving) return;
    if (resultUncertain) return;

    if (pendingDocumentRetry) {
      saving = true;
      saveButton.disabled = true;
      discardButton.disabled = true;
      closeButton.disabled = true;
      status.className = 'hotel-editor-status';
      status.textContent = 'Reintentando únicamente los documentos pendientes; la ficha y la T no se vuelven a crear…';
      try {
        const result = await uploadPendingStageDocuments(
          pendingDocumentRetry.pending,
          pendingDocumentRetry.savedDetail,
          {
            originalStages: detail.etapas,
            onProgress: message => { status.textContent = message; },
          }
        );
        pendingDocumentRetry = null;
        dirty = false;
        status.className = 'hotel-editor-status success';
        status.textContent = `✓ Documentos guardados correctamente (${result.uploaded}). La ficha y la T conservan su identidad.`;
        await refreshSavedView(true);
      } catch (error) {
        status.className = 'hotel-editor-status error';
        status.textContent = `La ficha y la T ya están guardadas, pero quedan documentos pendientes: ${error?.message || 'error desconocido'}. Pulsa “Reintentar documentos”.`;
        saveButton.textContent = 'Reintentar documentos';
        saveButton.disabled = false;
        discardButton.disabled = false;
        closeButton.disabled = false;
        saving = false;
      }
      return;
    }

    clearValidationMarks(form);
    const fieldIssues = [...newStageTypeIssues(detail), ...stageStateMismatchIssues(detail)];
    const errors = [...validate(detail), ...ctcErrors(detail), ...fieldIssues];
    renderErrors(errorsHost, errors);
    if (errors.length) {
      revealStagesFor(form.querySelector('.editor-stages'));
      const focused = showValidationIssues(form, fieldIssues);
      status.className = 'hotel-editor-status error';
      status.textContent = focused
        ? 'No se ha guardado. Te he llevado a la casilla marcada en rojo; corrígela y vuelve a guardar.'
        : 'No se ha guardado. Revisa la lista de campos obligatorios.';
      if (!focused) errorsHost.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    if (!sameEditionIdentity(editionIdentity(detail.ficha), loadedIdentity)) {
      status.className = 'hotel-editor-status error';
      status.textContent = 'No se ha guardado: para cambiar de vehículo utiliza «Confirmar rectificación del vehículo» en Identificación. No crees otra parada.';
      return;
    }
    let cierreCTC;
    try {
      cierreCTC = !detailResult.data.ficha.retirado_hotel_activo && prepararCierreCTC(detail, detailResult.data.ctc_editor);
    } catch (error) {
      status.className = 'hotel-editor-status error';
      status.textContent = error.message;
      return;
    }
    if (!(cierreCTC ? window.confirm(cierreCTC.mensaje) : window.confirm(identityConfirmation(detail.ficha)))) {
      status.className = 'hotel-editor-status';
      status.textContent = 'Guardado cancelado. No se ha modificado ningún dato.';
      return;
    }

    const pendingDocuments = collectPendingStageDocuments(detail.etapas);

    saving = true;
    saveButton.disabled = true;
    discardButton.disabled = true;
    closeButton.disabled = true;
    status.className = 'hotel-editor-status';
    status.textContent = 'Guardando ficha y T. La escritura en MANTENIMENT depende de la sincronización autorizada…';

    const saveRequestId = requestId();
    const timestampPayload = restoreTimestamps(detail,
      alpha72FichaPayload(detail.ficha, detail), stagesPayloadWithCatalogues(detail.etapas));
    if (cierreCTC) timestampPayload.ficha.confirmacion_ctc = cierreCTC.firmar(timestampPayload.etapas);
    let saveResult;
    try {
      saveResult = await supabase.rpc('guardar_ficha_hotel_edicion_alpha73', {
      p_registro_id: detail.ficha.id,
      p_version: Number(detail.ficha.version),
      p_ficha: timestampPayload.ficha,
      p_etapas: timestampPayload.etapas,
      p_identidad: loadedIdentity,
      p_request_id: saveRequestId
      });
    } catch (error) {
      // Un fallo de transporte no demuestra que el servidor haya cancelado.
      // No repetir automáticamente ni habilitar otra creación con un ID nuevo.
      showUncertainSave(saveRequestId);
      return;
    }
    const outcome = classifyHotelEditorSave(saveResult, {
      requestId: saveRequestId, version: Number(detail.ficha.version), identity: loadedIdentity,
    });
    if (outcome.state === 'uncertain') {
      showUncertainSave(saveRequestId);
      return;
    }
    const { saved, error: saveError } = outcome;

    if (outcome.state === 'rejected') {
      const fieldIssues = saveErrorIssues(detail, saveError);
      renderErrors(errorsHost, fieldIssues.length ? fieldIssues : [saveError?.message || 'No se pudo guardar la ficha.']);
      const focused = showValidationIssues(form, fieldIssues);
      status.className = 'hotel-editor-status error';
      status.textContent = focused
        ? 'No se ha guardado. Te he llevado a la casilla marcada en rojo; corrígela y vuelve a guardar.'
        : (saveError?.message || 'No se pudo guardar la ficha.');
      if (!focused) errorsHost.scrollIntoView({ behavior: 'smooth', block: 'center' });
      saveButton.disabled = false;
      discardButton.disabled = false;
      closeButton.disabled = false;
      saving = false;
      return;
    }

    detail.ficha.version = Number(saved.version ?? detail.ficha.version);
    versionBadge.textContent = `Versión ${saved.version}`;

    if (pendingDocuments.entries.length) {
      status.className = 'hotel-editor-status';
      status.textContent = 'Ficha y T guardadas. Vinculando ahora los documentos preparados a su T real…';
      try {
        const documentResult = await uploadPendingStageDocuments(
          pendingDocuments,
          saved.detalle,
          {
            originalStages: detail.etapas,
            onProgress: message => { status.textContent = message; },
          }
        );
        status.className = 'hotel-editor-status success';
        status.textContent = `${savedMessage(saved)} · ${documentResult.uploaded} documento${documentResult.uploaded === 1 ? '' : 's'} vinculado${documentResult.uploaded === 1 ? '' : 's'}.`;
      } catch (error) {
        pendingDocumentRetry = {
          pending: pendingDocuments,
          savedDetail: saved.detalle,
        };
        status.className = 'hotel-editor-status error';
        status.textContent = `La ficha y la T ya están guardadas, pero quedan documentos pendientes: ${error?.message || 'error desconocido'}. No se ha vinculado ningún archivo a otra T. Pulsa “Reintentar documentos”.`;
        saveButton.textContent = 'Reintentar documentos';
        saveButton.disabled = false;
        discardButton.disabled = false;
        closeButton.disabled = false;
        saving = false;
        await refreshSavedView();
        return;
      }
    } else {
      status.className = 'hotel-editor-status success';
      status.textContent = savedMessage(saved);
    }

    dirty = false;
    const cataloguesAdded = Object.values(saved?.catalogos_nuevos || {}).reduce((total, value) => total + Number(value || 0), 0);
    saveButton.textContent = cataloguesAdded ? 'Guardado · listados actualizados' : 'Guardado correctamente';
    await refreshSavedView(true);
  });

  form.append(
    identityNotice,
    systemInfo,
    errorsHost,
    identification,
    operation,
    annotationsSection,
    controls,
    stagesSection,
    element('div', { className: 'editor-footer-actions' }, [saveButton, discardButton])
  );
  body.append(form);
  status.className = vehiclesResult.error || documentsWarning
    ? 'hotel-editor-status'
    : 'hotel-editor-status success';
  const readyMessage = vehiclesResult.error
    ? 'Ficha cargada. El maestro ALTA no está disponible; los campos siguen siendo editables manualmente.'
    : 'Ficha cargada. Puedes editar datos y añadir documentos dentro de cada T sin salir de esta pantalla.';
  status.textContent = documentsWarning ? `${readyMessage} ${documentsWarning}` : readyMessage;
}
