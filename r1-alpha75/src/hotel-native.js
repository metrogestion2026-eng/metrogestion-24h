import { hotelModuleBelongsTo, hotelHasNativeOwner } from '../../shared/hotel-module-owner.js?v=hotel-identidad-001';
import { beginHotelRender, hasCurrentHotelRender, invalidateHotelRender } from '../../shared/hotel-render-lifecycle.js?v=hotel-identidad-001';
import { invalidateSubstitutionBilling } from './substitution-billing-hf2.js?v=75.25-continuidad-001';
import { loadEditableHotelRecords } from './hotel-editable-records.js?v=75.23-hf24';
import { clear, element, notice } from '../../r1-alpha17/src/dom.js';
import { supabase } from '../../r1-alpha17/src/supabase.js';
import { openHotelCreate } from './hotel-create.js?v=75.27-tipo-recuperacion-001';
import { openHotelEditor } from './hotel-editor.js?v=75.27-tipo-recuperacion-001';
import { requestId } from '../../r1-alpha17/src/modules/hotel-editor-utils.js';
import { loadDocumentsForGroups } from '../../r1-alpha67/src/hotel-documents.js';
import {
  HOTEL_FILTERS as BASE_HOTEL_FILTERS,
  STATE_LABELS,
  ensureNativeHotelStyle,
  metric,
  formatBoardDate,
} from '../../r1-alpha53/src/hotel-utils.js?v=75.2';
import { renderHotelCard } from './hotel-card.js?v=75.27-tipo-recuperacion-001';
import { openSubstitutionContinuity } from './substitution-continuity.js?v=75.25-continuidad-001';

ensureNativeHotelStyle();

const HOTEL_FILTERS = Object.freeze([
  ...BASE_HOTEL_FILTERS,
  {
    key: 'momentary-substitutions',
    label: 'Sustituciones momentáneas',
    states: new Set(['sustitucion_momentanea']),
    title: 'Mostrar solo vehículos de flota en sustitución momentánea',
  },
]);

const HOTEL_FILTER_TONES = Object.freeze({
  all: 'main',
  planned: 'yellow',
  'pending-workshop': 'neutral',
  procedures: 'neutral',
  management: 'neutral',
  'assistance-24h': 'neutral',
  workshop: 'lilac',
  pickup: 'blue',
  recover: 'orange',
  'momentary-substitutions': 'brown',
});

const hotelViewState = {
  filter: 'all',
  search: '',
  editMode: false,
};

let pendingHotelBillingFocus = '';

window.addEventListener('metrogestion:hotel-billing-focus', event => {
  const recordId = String(event?.detail?.recordId || '').trim();
  if (recordId) pendingHotelBillingFocus = recordId;
});

function ensureAlpha71HotelStyle() {
  if (document.querySelector('#alpha71-hotel-style')) return;
  const style = document.createElement('style');
  style.id = 'alpha71-hotel-style';
  style.textContent = `
    .a71-hotel-summary {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
      margin-bottom: 14px;
    }
    .hotel-filter-metric[data-hotel-tone="main"] { background: #eff8ff; border-color: #7dd3fc; }
    .hotel-filter-metric[data-hotel-tone="yellow"] { background: #fefce8; border-color: #eab308; }
    .hotel-filter-metric[data-hotel-tone="neutral"] { background: #fff; border-color: #cbd5e1; }
    .hotel-filter-metric[data-hotel-tone="lilac"] { background: #faf5ff; border-color: #a78bfa; }
    .hotel-filter-metric[data-hotel-tone="blue"] { background: #eff6ff; border-color: #60a5fa; }
    .hotel-filter-metric[data-hotel-tone="orange"] { background: #fff4e6; border-color: #f97316; }
    .hotel-filter-metric[data-hotel-tone="brown"] {
      background: #e5c8b2;
      border-color: #9a6848;
    }
    .a75-cancelled-overlay {
      position: fixed;
      inset: 0;
      z-index: 1200;
      display: grid;
      place-items: center;
      padding: 18px;
      background: rgba(15, 23, 42, .68);
    }
    .a75-cancelled-panel {
      width: min(920px, 100%);
      max-height: calc(100vh - 36px);
      overflow: auto;
      padding: 20px;
      border-radius: 18px;
      background: #fff;
      box-shadow: 0 24px 70px rgba(15, 23, 42, .32);
    }
    .a75-cancelled-head,
    .a75-cancelled-card-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }
    .a75-cancelled-list {
      display: grid;
      gap: 12px;
      margin-top: 16px;
    }
    .a75-cancelled-card {
      padding: 16px;
      border: 2px solid #cbd5e1;
      border-radius: 14px;
      background: #f8fafc;
    }
    .a75-cancelled-card h3 { margin: 0; }
    .a75-cancelled-card .reserve-actions { margin-top: 12px; }
    .a75-billing-focus {
      outline: 4px solid #0ea5e9;
      outline-offset: 4px;
      border-radius: 12px;
      transition: outline-color .25s ease;
    }
    @media (max-width: 760px) {
      .a71-hotel-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .a75-cancelled-head,
      .a75-cancelled-card-head { flex-direction: column; }
    }
  `;
  document.head.append(style);
}

ensureAlpha71HotelStyle();

function colouredHotelMetric(filter, value) {
  const node = metric(filter, value);
  node.dataset.hotelTone = HOTEL_FILTER_TONES[filter.key] || 'neutral';
  return node;
}

function normaliseSearch(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function buildSearchBase(row, stages, manualNotes) {
  const stageValues = stages.flatMap(stage => [
    stage.posicion != null ? `${stage.posicion}t` : '',
    stage.nombre,
    stage.estado,
    stage.tipo_etapa,
    stage.lugar,
    stage.observaciones,
  ]);
  return normaliseSearch([
    row.dfm,
    row.matricula,
    row.numero_parada,
    row.sustituto,
    row.reserva,
    row.matricula_sustituto,
    row.matricula_reserva,
    row.tipo_sustituto,
    row.modalidad_operativa,
    row.modalidad_operativa_nombre,
    row.etiqueta_sustituto,
    row.etiqueta_reserva,
    row.estado,
    STATE_LABELS[row.estado],
    row.lugar,
    row.causa,
    row.incidencia,
    row.upc,
    row.proximo,
    row.observaciones,
    row.marca,
    row.modelo,
    row.tipo_unidad,
    ...(manualNotes || []).map(note => note.texto),
    ...stageValues,
  ].filter(Boolean).join(' '));
}

function matchesSearch(card, query) {
  const normalised = normaliseSearch(query);
  if (!normalised) return true;
  const terms = normalised.split(/\s+/).filter(Boolean);
  const haystack = normaliseSearch(`${card.dataset.searchBase || ''} ${card.textContent || ''}`);
  return terms.every(term => haystack.includes(term));
}

async function getHotelAccess() {
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData?.user) return { view: false, editFicha: false, editDocuments: false, primary: false };

  const { data: profile, error } = await supabase
    .from('usuarios')
    .select('activo,tipo_usuario,permisos')
    .eq('id', authData.user.id)
    .maybeSingle();
  if (error || profile?.activo !== true) return { view: false, editFicha: false, editDocuments: false, primary: false };
  if (profile.tipo_usuario === 'administrador_principal') {
    return { view: true, editFicha: true, editDocuments: true, primary: true };
  }

  const hotel = profile.permisos?.hotel || {};
  const documentation = profile.permisos?.documentacion || {};
  const editFicha = hotel.editar === true;
  const view = editFicha || hotel.ver === true || hotel.leer === true;
  const editDocuments = editFicha || documentation.editar === true;
  return { view, editFicha, editDocuments, primary: false };
}

async function addQuickHotelNote(registroId, text) {
  const { data, error } = await supabase.rpc('crear_anotacion_hotel_alpha73', {
    p_registro_id: registroId,
    p_texto: text,
    p_request_id: requestId(),
  });
  if (error) throw new Error(`No se pudo guardar la anotación: ${error.message}`);
  return data;
}

async function editQuickHotelNote(registroId, note) {
  const { data, error } = await supabase.rpc('actualizar_anotacion_hotel_alpha74', {
    p_registro_id: registroId,
    p_anotacion_id: note.id,
    p_version: note.version,
    p_texto: note.text,
    p_request_id: requestId(),
  });
  if (error) throw new Error(`No se pudo modificar la anotación: ${error.message}`);
  return data;
}

async function deleteQuickHotelNote(registroId, note) {
  const { data, error } = await supabase.rpc('eliminar_anotacion_hotel_alpha74', {
    p_registro_id: registroId,
    p_anotacion_id: note.id,
    p_version: note.version,
    p_request_id: requestId(),
  });
  if (error) throw new Error(`No se pudo eliminar la anotación: ${error.message}`);
  return data;
}

async function annulGeneratedHotelNote(registroId, stage) {
  const { data, error } = await supabase.rpc('anular_anotacion_generada_hotel_alpha74', {
    p_registro_id: registroId,
    p_etapa_id: stage.id,
    p_request_id: requestId(),
  });
  if (error) throw new Error(`No se pudo anular la anotación generada: ${error.message}`);
  return data;
}

async function loadHotelData(access) {
  const [boardResult, hotelResult] = await Promise.all([
    supabase.from('pizarras').select('id,fecha,estado').eq('estado', 'en_curso').maybeSingle(),
    supabase.from('hotel_actual_detalle').select('*').order('orden', { ascending: true }).order('id', { ascending: true }),
  ]);

  if (hotelResult.error) throw new Error(`No se pudo cargar Hotel: ${hotelResult.error.message}`);
  const rows = hotelResult.data || [];
  const recordIds = rows.map(row => row.id).filter(Boolean);
  const editablePromise = loadEditableHotelRecords(supabase, recordIds, access.editFicha);
  const trackingIds = [...new Set(rows.map(row => row.seguimiento_id).filter(Boolean))];
  let stages = [];
  let manualNotes = [];
  let generatedCancellations = [];

  if (recordIds.length) {
    const { data, error } = await supabase
      .from('etapas_hotel')
      .select('id,registro_hotel_id,seguimiento_id,grupo_documental_id,nombre,posicion,estado,estado_catalogo_codigo,tipo_etapa,taller_id,centro_taller_id,lugar,fecha_prevista,fecha_inicio_real,fecha_fin_real,fecha_real,observaciones,cancelado,motivo_cancelacion,version,accion_sistema,etapa_origen_id,actualizado_en')
      .in('registro_hotel_id', recordIds)
      .order('posicion', { ascending: true });
    if (error) throw new Error(`No se pudieron cargar las T: ${error.message}`);
    stages = data || [];
  }

  if (trackingIds.length) {
    const { data, error } = await supabase
      .from('anotaciones_manuales_hotel')
      .select('id,seguimiento_id,texto,fecha_evento,origen,autor_nombre,modificador_nombre,version,creado_en,actualizado_en,cancelada')
      .in('seguimiento_id', trackingIds)
      .eq('cancelada', false)
      .order('fecha_evento', { ascending: true });
    if (error) throw new Error(`No se pudieron cargar las anotaciones: ${error.message}`);
    manualNotes = data || [];

    const { data: cancelledData, error: cancelledError } = await supabase
      .from('anotaciones_generadas_hotel_anuladas')
      .select('seguimiento_id,etapa_seguimiento_id,anulada_en')
      .in('seguimiento_id', trackingIds);
    if (cancelledError) {
      throw new Error(`No se pudieron cargar las anotaciones generadas anuladas: ${cancelledError.message}`);
    }
    generatedCancellations = cancelledData || [];
  }

  const stagesByRecord = new Map();
  stages.forEach(stage => {
    const current = stagesByRecord.get(stage.registro_hotel_id) || [];
    current.push(stage);
    stagesByRecord.set(stage.registro_hotel_id, current);
  });

  const notesByTracking = new Map();
  manualNotes.forEach(note => {
    const current = notesByTracking.get(note.seguimiento_id) || [];
    current.push(note);
    notesByTracking.set(note.seguimiento_id, current);
  });

  const generatedCancellationsByTracking = new Map();
  generatedCancellations.forEach(item => {
    const current = generatedCancellationsByTracking.get(item.seguimiento_id) || [];
    current.push(item);
    generatedCancellationsByTracking.set(item.seguimiento_id, current);
  });

  let documentsByGroup = new Map();
  let documentsWarning = '';
  try {
    documentsByGroup = await loadDocumentsForGroups(stages.map(stage => stage.grupo_documental_id));
  } catch (error) {
    documentsWarning = `No pudo leerse la documentación: ${error.message}`;
  }

  const editableResult = await editablePromise;
  return {
    boardResult,
    editableResult,
    rows,
    stagesByRecord,
    notesByTracking,
    generatedCancellationsByTracking,
    documentsByGroup,
    documentsWarning,
  };
}

function cancelledCardTitle(row) {
  if (row.dfm) return `${String(row.dfm).startsWith('R') ? 'Semirremolque' : 'DFM'} ${row.dfm} · ${row.matricula || '—'}`;
  return `Reserva ${row.reserva || '—'} · ${row.matricula_reserva || '—'}`;
}

async function openCancelledCardsDialog(boardId, access, render, reloadHotel) {
  if (!access.editFicha || !boardId || !render.current()) return;

  const overlay = element('div', {
    className: 'a75-cancelled-overlay',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': 'Fichas canceladas',
  });
  const closeButton = element('button', {
    className: 'button secondary compact',
    type: 'button',
    text: 'Cerrar',
  });
  const list = element('div', { className: 'a75-cancelled-list' });
  const panel = element('section', { className: 'a75-cancelled-panel' }, [
    element('div', { className: 'a75-cancelled-head' }, [
      element('div', {}, [
        element('p', { className: 'eyebrow', text: 'Edición separada' }),
        element('h2', { text: 'Fichas canceladas' }),
        element('p', { className: 'muted', text: 'Estas fichas no aparecen en la edición de las fichas activas.' }),
      ]),
      closeButton,
    ]),
    list,
  ]);
  overlay.append(panel);
  document.body.append(overlay);
  document.body.classList.add('editor-open');

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', handleKeydown);
    overlay.remove();
    document.body.classList.remove('editor-open');
  };
  const handleKeydown = event => {
    if (event.key === 'Escape') close();
  };
  document.addEventListener('keydown', handleKeydown);
  closeButton.addEventListener('click', close);
  overlay.addEventListener('click', event => {
    if (event.target === overlay) close();
  });

  list.append(notice('Cargando fichas canceladas…', 'warning'));
  const { data, error } = await supabase
    .from('hotel_por_dia')
    .select('id,dfm,matricula,reserva,matricula_reserva,numero_parada,motivo_cancelacion,cancelado_en,actualizado_en')
    .eq('pizarra_id', boardId)
    .eq('cancelado', true)
    .order('cancelado_en', { ascending: false, nullsFirst: false });

  if (closed) return;
  if (!render.current()) { close(); return; }
  list.replaceChildren();
  if (error) {
    list.append(notice(`No se pudieron cargar las fichas canceladas: ${error.message}`, 'danger'));
    return;
  }
  if (!data?.length) {
    list.append(notice('No hay fichas canceladas en la pizarra actual.', 'success'));
    return;
  }

  data.forEach(row => {
    const editButton = element('button', {
      className: 'button primary',
      type: 'button',
      text: 'Editar o restaurar ficha',
    });
    editButton.addEventListener('click', () => {
      close();
      if (!render.current()) return;
      openHotelEditor(row.id, { onSaved: reloadHotel });
    });
    list.append(element('article', { className: 'a75-cancelled-card' }, [
      element('div', { className: 'a75-cancelled-card-head' }, [
        element('div', {}, [
          element('h3', { text: cancelledCardTitle(row) }),
          element('div', {
            className: 'muted',
            text: row.numero_parada ? `Actuación ${row.numero_parada}` : 'Sin n.º de actuación',
          }),
        ]),
        element('span', { className: 'badge', text: 'Cancelada' }),
      ]),
      element('p', {
        text: row.motivo_cancelacion
          ? `Motivo: ${row.motivo_cancelacion}`
          : 'Sin motivo de cancelación indicado.',
      }),
      element('div', { className: 'reserve-actions' }, [editButton]),
    ]));
  });
}

async function renderHotelNative(container, access) {
  if (!hotelRouteIsCurrent()) return;
  const render = beginHotelRender(container, hotelRouteIsCurrent);
  const reloadHotel = async () => {
    if (render.current()) await renderHotelNative(container, access);
  };
  invalidateSubstitutionBilling();
  clear(container);
  container.dataset.alpha56HotelNative = 'loading';
  let editMode = access.editFicha && hotelViewState.editMode;
  let activeFilter = HOTEL_FILTERS.some(filter => filter.key === hotelViewState.filter)
    ? hotelViewState.filter
    : 'all';

  const headingActions = element('div', { className: 'hotel-heading-actions' }, [
    element('span', { className: 'badge', text: 'Hotel activo real · Alpha58' }),
  ]);
  const modeButton = access.editFicha
    ? element('button', {
        className: 'button secondary a56-mode-button',
        type: 'button',
        text: '🔒 Modo lectura',
      })
    : null;
  const createButton = access.editFicha
    ? element('button', {
        className: 'button primary a58-create-card',
        type: 'button',
        text: '＋ Crear nueva ficha',
        title: 'Activa “Lectura y edición” para crear una ficha nueva',
      })
    : null;
  const cancelledButton = access.editFicha
    ? element('button', {
        className: 'button secondary a75-cancelled-cards-button',
        type: 'button',
        text: 'Acceder a fichas canceladas',
        title: 'Activa “Lectura y edición” para consultar las fichas canceladas',
      })
    : null;
  if (cancelledButton) {
    cancelledButton.hidden = true;
    cancelledButton.disabled = true;
    cancelledButton.setAttribute('aria-disabled', 'true');
    headingActions.prepend(cancelledButton);
  }
  if (createButton) {
    createButton.disabled = true;
    createButton.setAttribute('aria-disabled', 'true');
    headingActions.prepend(createButton);
  }
  if (modeButton) headingActions.prepend(modeButton);

  const title = element('h2', { text: 'Hotel · Pizarra actual' });
  const subtitle = element('p', { className: 'muted', text: 'Cargando fecha de pizarra…' });
  const heading = element('div', { className: 'module-heading' }, [
    element('div', {}, [title, subtitle]),
    headingActions,
  ]);
  container.append(heading);
  render.attach(heading);

  if (!access.view) {
    container.append(notice('No tienes permiso para consultar el Hotel.', 'danger'));
    container.dataset.alpha56HotelNative = '1';
    return;
  }

  const loading = notice('Cargando Hotel, T, trabajos y documentación…', 'warning');
  container.append(loading);

  try {
    const data = await loadHotelData(access);
    if (!render.current()) return;
    loading.remove();

    if (data.boardResult.error) {
      container.append(notice(
        `Hotel se cargó, pero no pudo leerse la fecha de la pizarra: ${data.boardResult.error.message}`,
        'warning'
      ));
      subtitle.textContent = 'Fecha de pizarra no disponible.';
    } else if (data.boardResult.data) {
      title.textContent = `Hotel · Pizarra actual · ${formatBoardDate(data.boardResult.data.fecha)}`;
      subtitle.textContent = `Pizarra del ${formatBoardDate(data.boardResult.data.fecha)} · ${data.boardResult.data.estado === 'en_curso' ? 'en curso' : data.boardResult.data.estado}.`;
    } else {
      subtitle.textContent = 'No se encontró una pizarra en curso.';
    }

    if (data.editableResult.error) {
      container.append(notice(
        `Hotel se cargó, pero no pudo comprobarse la edición: ${data.editableResult.error.message}`,
        'warning'
      ));
    }
    if (data.documentsWarning) container.append(notice(data.documentsWarning, 'warning'));

    const {
      rows,
      stagesByRecord,
      notesByTracking,
      generatedCancellationsByTracking,
      documentsByGroup,
    } = data;
    const editableIds = new Set((data.editableResult.data || []).map(row => row.registro_hotel_id));

    const searchInput = element('input', {
      type: 'search',
      placeholder: 'DFM, matrícula, n.º de actuación, sustituto, INC, lugar, T…',
      autocomplete: 'off',
      spellcheck: 'false',
      'aria-label': 'Buscar una ficha en la pizarra',
    });
    searchInput.value = hotelViewState.search;
    const clearSearch = element('button', {
      className: 'button secondary compact a54-search-clear',
      type: 'button',
      text: 'Limpiar búsqueda',
    });
    clearSearch.disabled = true;
    const searchCount = element('span', {
      className: 'a54-search-count',
      text: `${rows.length} fichas activas`,
    });
    searchCount.setAttribute('aria-live', 'polite');

    const searchBar = element('section', { className: 'a54-hotel-search' }, [
      element('div', { className: 'a54-search-row' }, [
        element('label', { className: 'a54-search-field' }, [
          element('span', { text: 'Buscar ficha en la Pizarra' }),
          searchInput,
        ]),
        clearSearch,
      ]),
      element('div', { className: 'a54-search-bottom' }, [
        element('span', {
          className: 'a54-search-help',
          text: 'Busca también por matrícula del sustituto, UPC, causa, estado, taller, nombre de la T y documentación visible.',
        }),
        searchCount,
      ]),
    ]);

    // Clase propia: evita que los controladores de filtros heredados de
    // Alpha27/28/32/33 vuelvan a seleccionar "Fichas activas".
    const summary = element('div', { className: 'a71-hotel-summary' }, HOTEL_FILTERS.map(filter =>
      colouredHotelMetric(filter, filter.states ? rows.filter(row => filter.states.has(row.estado)).length : rows.length)
    ));
    const modeNotice = element('div');
    const list = element('div', { className: 'grid' });
    const noResults = element('div', {
      className: 'a54-no-results',
      text: 'No hay fichas que coincidan con la búsqueda.',
    });
    noResults.hidden = true;
    container.append(searchBar, summary, modeNotice, list, noResults);

    const applyFilter = () => {
      const selected = HOTEL_FILTERS.find(filter => filter.key === activeFilter) || HOTEL_FILTERS[0];
      const query = searchInput.value.trim();
      let visible = 0;

      list.querySelectorAll('.hotel-card').forEach(card => {
        const stateMatches = !selected.states || selected.states.has(card.dataset.state || '');
        const hidden = !stateMatches || !matchesSearch(card, query);
        card.classList.remove(
          'hotel-filter-hidden',
          'alpha33-pending-hidden',
          'alpha51-native-filter-hidden',
          'alpha53-native-filter-hidden',
          'alpha54-native-filter-hidden'
        );
        card.classList.toggle('alpha56-native-filter-hidden', hidden);
        if (!hidden) visible += 1;
      });

      summary.querySelectorAll('.hotel-filter-metric').forEach(node => {
        const active = node.dataset.hotelFilter === selected.key;
        node.classList.toggle('is-active', active);
        node.dataset.alpha53Active = active ? '1' : '0';
        node.setAttribute('aria-pressed', active ? 'true' : 'false');
      });

      clearSearch.disabled = !query;
      const suffix = selected.key === 'all' ? '' : ` · ${selected.label}`;
      searchCount.textContent = `${visible} de ${rows.length} ficha${rows.length === 1 ? '' : 's'}${suffix}`;
      noResults.hidden = visible !== 0;
      if (!visible) {
        noResults.textContent = query
          ? `No hay fichas que coincidan con “${query}”${selected.key === 'all' ? '.' : ` dentro de ${selected.label.toLowerCase()}.`}`
          : `No hay fichas en el bloque ${selected.label.toLowerCase()}.`;
      }
    };

    const activateMetric = target => {
      const key = target?.dataset?.hotelFilter;
      if (!HOTEL_FILTERS.some(filter => filter.key === key)) return;
      activeFilter = key;
      hotelViewState.filter = key;
      applyFilter();
    };

    summary.addEventListener('click', event => {
      const target = event.target.closest('.hotel-filter-metric');
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      activateMetric(target);
    });
    summary.addEventListener('keydown', event => {
      const target = event.target.closest('.hotel-filter-metric');
      if (!target || !['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      activateMetric(target);
    });
    searchInput.addEventListener('input', () => {
      hotelViewState.search = searchInput.value;
      applyFilter();
    });
    searchInput.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !searchInput.value) return;
      event.preventDefault();
      searchInput.value = '';
      hotelViewState.search = '';
      applyFilter();
    });
    clearSearch.addEventListener('click', () => {
      searchInput.value = '';
      hotelViewState.search = '';
      applyFilter();
      searchInput.focus();
    });

    const syncCreateButton = () => {
      if (!createButton) return;
      createButton.disabled = !editMode;
      createButton.setAttribute('aria-disabled', editMode ? 'false' : 'true');
      createButton.title = editMode
        ? 'Crear una nueva ficha en la pizarra actual'
        : 'Activa “Lectura y edición” para crear una ficha nueva';
    };

    const syncCancelledButton = () => {
      if (!cancelledButton) return;
      cancelledButton.hidden = !editMode;
      cancelledButton.disabled = !editMode;
      cancelledButton.setAttribute('aria-disabled', editMode ? 'false' : 'true');
      cancelledButton.title = editMode
        ? 'Abrir aparte las fichas canceladas de la pizarra actual'
        : 'Activa “Lectura y edición” para consultar las fichas canceladas';
    };

    const focusPendingBilling = () => {
      const recordId = pendingHotelBillingFocus;
      if (!recordId) return;

      activeFilter = 'all';
      hotelViewState.filter = 'all';
      searchInput.value = '';
      hotelViewState.search = '';
      applyFilter();

      const card = [...list.querySelectorAll('.hotel-card')]
        .find(node => node.dataset.recordId === recordId);
      if (!card) return;

      pendingHotelBillingFocus = '';
      const billing = card.querySelector('[data-alpha75-billing]');
      const target = billing || card;
      target.classList.add('a75-billing-focus');
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      window.setTimeout(() => target.classList.remove('a75-billing-focus'), 2600);

      if (!billing) return;
      const focusInput = () => {
        const input = billing.querySelector('.a66-manual-editor input[type="number"]');
        if (!input) return false;
        try { input.focus({ preventScroll: true }); } catch { input.focus(); }
        if (typeof input.select === 'function') input.select();
        return true;
      };
      if (focusInput()) return;

      const observer = new MutationObserver(() => {
        if (!focusInput()) return;
        observer.disconnect();
        window.clearTimeout(timeout);
      });
      observer.observe(billing, { childList: true, subtree: true });
      const timeout = window.setTimeout(() => observer.disconnect(), 5000);
    };

    const renderRows = () => {
      if (!render.current()) return;
      list.replaceChildren();
      modeNotice.replaceChildren();
      if (access.editFicha) {
        modeNotice.append(editMode
          ? notice(`✏️ Lectura y edición activada · ${editableIds.size} fichas de esta pizarra autorizadas. Ya puedes crear una nueva ficha o editar las existentes.`, 'warning')
          : notice('🔒 Protección de la ficha activada. Puedes añadir, modificar o anular anotaciones directamente; el administrador principal también puede anular las generadas sin modificar la T.', 'success'));
      } else {
        modeNotice.append(notice(
          access.editDocuments
            ? 'Modo lectura de ficha. La documentación de las T está autorizada.'
            : 'Modo lectura permanente.',
          'success'
        ));
      }

      rows.forEach(row => {
        const rowStages = stagesByRecord.get(row.id) || [];
        const rowNotes = notesByTracking.get(row.seguimiento_id) || [];
        const rowGeneratedCancellations = generatedCancellationsByTracking.get(row.seguimiento_id) || [];
        const card = renderHotelCard(row, rowStages, documentsByGroup, rowNotes, {
          editMode: access.editFicha && editMode,
          editableIds,
          canEditDocuments: access.editDocuments,
          canAddNotes: access.editFicha,
          canManageNotes: access.editFicha,
          generatedCancellations: rowGeneratedCancellations,
          onMilestoneSaved: (updatedRow, updatedStages) => {
            if (!render.current()) return;
            card.dataset.searchBase = buildSearchBase(updatedRow, updatedStages, rowNotes);
            summary.querySelectorAll('.hotel-filter-metric').forEach(node => {
              const filter = HOTEL_FILTERS.find(item => item.key === node.dataset.hotelFilter);
              const count = filter?.states ? rows.filter(item => filter.states.has(item.estado)).length : rows.length;
              const value = node.querySelector('strong');
              if (value) value.textContent = String(count);
            });
            // La tarjeta sigue a la vista para confirmar el próximo hito. Los
            // filtros usan el estado actualizado en la siguiente interacción.
          },
          onAddNote: async (id, text) => {
            if (!render.current()) return;
            await addQuickHotelNote(id, text);
            await reloadHotel();
          },
          onEditNote: async (id, note) => {
            if (!render.current()) return;
            await editQuickHotelNote(id, note);
            await reloadHotel();
          },
          onDeleteNote: async (id, note) => {
            if (!render.current()) return;
            await deleteQuickHotelNote(id, note);
            await reloadHotel();
          },
          onAnnulGeneratedNote: access.primary ? async (id, stage) => {
            if (!render.current()) return;
            await annulGeneratedHotelNote(id, stage);
            await reloadHotel();
          } : null,
          onOpenEditor: async id => {
            if (render.current()) return openHotelEditor(id, { onSaved: reloadHotel });
          },
          onOpenContinuity: id => {
            if (render.current()) return openSubstitutionContinuity(id, { onSaved: reloadHotel });
          },
        });
        card.dataset.searchBase = buildSearchBase(row, rowStages, rowNotes);
        list.append(card);
      });
      applyFilter();
      focusPendingBilling();
    };

    if (createButton) {
      createButton.addEventListener('click', () => {
        if (!render.current() || !editMode || createButton.disabled) return;
        openHotelCreate({
          onSaved: reloadHotel,
        });
      });
    }

    if (cancelledButton) {
      cancelledButton.addEventListener('click', () => {
        if (!render.current() || !editMode || cancelledButton.disabled) return;
        openCancelledCardsDialog(data.boardResult.data?.id, access, render, reloadHotel);
      });
    }

    if (modeButton) {
      modeButton.addEventListener('click', () => {
        if (!render.current()) return;
        editMode = !editMode;
        hotelViewState.editMode = editMode;
        modeButton.textContent = editMode ? '✏️ Lectura y edición' : '🔒 Modo lectura';
        modeButton.classList.toggle('primary', editMode);
        modeButton.classList.toggle('secondary', !editMode);
        syncCreateButton();
        syncCancelledButton();
        renderRows();
      });
    }

    if (modeButton) {
      modeButton.textContent = editMode ? '✏️ Lectura y edición' : '🔒 Modo lectura';
      modeButton.classList.toggle('primary', editMode);
      modeButton.classList.toggle('secondary', !editMode);
    }
    syncCreateButton();
    syncCancelledButton();
    renderRows();
    container.dataset.alpha56HotelNative = '1';
  } catch (error) {
    if (!render.current()) return;
    loading.remove();
    container.append(notice(error?.message || 'No se pudo cargar Hotel.', 'danger'));
    container.dataset.alpha56HotelNative = '1';
  }
}

const nav = document.querySelector('#module-nav');
const content = document.querySelector('#module-content');
const appView = document.querySelector('#app-view');
let rendering = false;
let scheduled = false;
let routeRequest = 0;

function hotelRouteIsCurrent() {
  return hotelModuleBelongsTo('alpha75')
    && (!appView || !appView.classList.contains('hidden'))
    && Boolean(nav?.querySelector('button[data-module="hotel"].active'));
}

function leaveHotelRoute() {
  routeRequest += 1;
  rendering = false;
  if (content) {
    invalidateHotelRender(content);
    delete content.dataset.alpha56HotelNative;
  }
}

async function openNativeHotel(button) {
  if (!content || !hotelModuleBelongsTo('alpha75')) return;
  const request = ++routeRequest;
  invalidateHotelRender(content);
  rendering = true;
  try {
    // Cancela de inmediato cualquier propiedad residual del Panel. Su
    // temporizador no debe poder sustituir Hotel mientras se edita una ficha.
    delete content.dataset.alpha70Panel;
    delete content.dataset.alpha52Panel;
    delete content.dataset.alpha62PanelOwned;
    delete content.dataset.alpha75PanelHf22;
    delete content.dataset.alpha75PanelHf23;
    nav?.querySelectorAll('button').forEach(node => node.classList.toggle('active', node === button));
    const access = await getHotelAccess();
    if (request !== routeRequest || !hotelRouteIsCurrent()) return;
    await renderHotelNative(content, access);
  } catch (error) {
    if (request !== routeRequest || !hotelRouteIsCurrent()) return;
    const failedRender = beginHotelRender(content, hotelRouteIsCurrent);
    clear(content);
    const failure = notice(`No se pudo cargar Hotel: ${error?.message || 'error desconocido'}`, 'danger');
    content.append(failure);
    failedRender.attach(failure);
    content.dataset.alpha56HotelNative = '1';
  } finally {
    if (request === routeRequest) rendering = false;
    scheduleTakeover();
  }
}

function scheduleTakeover() {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    if (!nav || !content || !hotelModuleBelongsTo('alpha75')) return;
    if (!hotelRouteIsCurrent()) {
      leaveHotelRoute();
      return;
    }
    if (rendering || hasCurrentHotelRender(content)) return;
    const button = nav.querySelector('button[data-module="hotel"].active');
    // An explicitly owned Hotel never needs a legacy render to trigger it.
    if (!hotelHasNativeOwner() && !content.querySelector('.summary-grid')) return;
    openNativeHotel(button);
  });
}

nav?.addEventListener('click', event => {
  const button = event.target.closest('button[data-module]');
  if (!button || !hotelModuleBelongsTo('alpha75')) return;
  if (button.dataset.module !== 'hotel') {
    leaveHotelRoute();
    hotelViewState.filter = 'all';
    hotelViewState.search = '';
    hotelViewState.editMode = false;
    return;
  }
  if (content) delete content.dataset.alpha55HistoryNative;
  event.preventDefault();
  event.stopImmediatePropagation();
  openNativeHotel(button);
}, true);

window.addEventListener('metrogestion:open-owned-hotel', scheduleTakeover);

if (appView) {
  const observer = new MutationObserver(scheduleTakeover);
  observer.observe(appView, { attributes: true, childList: true, subtree: true });
}

scheduleTakeover();
