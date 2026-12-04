const app = document.querySelector('#app-view');
const nav = document.querySelector('#module-nav');
const content = document.querySelector('#module-content');
const panel = document.querySelector('#mobility-panel');
const host = document.querySelector('#mobility-root');
const status = document.querySelector('#mobility-status');
const retry = document.querySelector('#mobility-retry');
const assets = new URL('../movilidad/', import.meta.url).href.replace(/\/$/, '');
let generation = 0;
let unmount;
let client;

async function request(path, options = {}) {
  if (path === '/api/transito') {
    const { data, error } = await client.functions.invoke('movilidad-transito', { method: 'GET' });
    return error
      ? Response.json({error:'El canal de Trànsit no está disponible. Consulta las fuentes oficiales.'},{status:503})
      : new Response(data);
  }
  if (path !== '/api/panel') throw Error('Ruta desconocida.');
  const input = options.method === 'POST' ? JSON.parse(options.body) : { action: 'read' };
  const { data, error } = await client.rpc('metroges_movilidad_panel', { input });
  if (error || !data) return Response.json({error:'No se pudo consultar el registro. Comprueba tu conexión y tu sesión.'},{status:503});
  return Response.json(data, {status:data.status || 200});
}

async function loadPanel() {
  const turn = ++generation;
  retry.classList.add('hidden');
  status.textContent = 'Cargando el Centro de movilidad…';
  status.classList.remove('hidden');
  try {
    const [{supabase}, {mount}] = await Promise.all([
      import('../../r1-alpha17/src/supabase.js'),
      import('../movilidad/panel.js')
    ]);
    if (generation !== turn) return;
    client = supabase;
    const response = await request('/api/panel');
    const data = await response.json();
    if (generation !== turn) return;
    if (!response.ok) throw Error(data.error);
    unmount = mount(host, request, data, assets);
    status.classList.add('hidden');
  } catch (error) {
    if (generation !== turn) return;
    status.textContent = error.message || 'No se pudo abrir Movilidad.';
    retry.classList.remove('hidden');
  }
}
retry.addEventListener('click', loadPanel);

const tab = document.createElement('button');
tab.type = 'button';
tab.className = 'button secondary';
tab.textContent = '🚦 Movilidad';
tab.setAttribute('aria-controls', panel.id);
tab.setAttribute('aria-expanded', 'false');

function closeMobility() {
  if (panel.classList.contains('hidden')) return;
  panel.classList.add('hidden');
  generation += 1;
  unmount?.();
  unmount = undefined;
  client = undefined;
  content.classList.remove('hidden');
  tab.classList.remove('active');
  tab.setAttribute('aria-expanded', 'false');
}

function positionTab() {
  const anchor = nav.querySelector('[data-module="t_programadas"]')
    || nav.querySelector('[data-module="hotel"]');
  if (app.classList.contains('hidden') || !anchor) {
    closeMobility();
    tab.remove();
    return;
  }
  if (anchor.nextElementSibling !== tab) anchor.after(tab);
}

tab.addEventListener('click', () => {
  if (!panel.classList.contains('hidden')) return;
  nav.querySelectorAll('button.active').forEach(button => button.classList.remove('active'));
  tab.classList.add('active');
  tab.setAttribute('aria-expanded', 'true');
  content.classList.add('hidden');
  panel.classList.remove('hidden');
  void loadPanel();
});

// Close before the legacy modules intercept navigation during capture.
nav.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button && button !== tab) closeMobility();
}, true);

const observer = new MutationObserver(positionTab);
observer.observe(nav, {childList:true});
observer.observe(app, {attributes:true, attributeFilter:['class']});
positionTab();
