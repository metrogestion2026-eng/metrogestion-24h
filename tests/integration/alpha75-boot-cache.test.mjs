import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { SHARED_WIZARD, BILLING_READER, HOTEL_EDITOR, startBootServer } from './boot-server.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ENTRY = '/r1-alpha75/index.html';

async function awaitBoot(page) {
  await page.evaluate(async () => {
    const source = [...document.querySelectorAll('script[type="module"]')]
      .find(script => new URL(script.src).pathname.endsWith('/boot75.js'))?.src;
    if (!source) throw new Error('The actual Alpha75 boot entry is missing');
    await import(source);
  });
}

test('Alpha75 published index and warm HTTP cache', { timeout: 60000 }, async t => {
  const server = await startBootServer();
  let browser;
  const errors = [], externalPageRequests = [];
  try {
    browser = await chromium.launch({
      ...(process.env.METROGESTION_BROWSER_EXECUTABLE ? { executablePath: process.env.METROGESTION_BROWSER_EXECUTABLE } : {}),
      headless: true,
      proxy: { server: server.origin, bypass: '127.0.0.1,localhost' },
      args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'],
    });
    // No page/context routing: Playwright routing disables HTTP cache.
    const context = await browser.newContext({ timezoneId: 'Europe/Madrid', locale: 'es-ES', serviceWorkers: 'block' });
    context.on('request', request => {
      if (new URL(request.url()).origin !== server.origin) externalPageRequests.push(request.url());
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));

    await t.test('cold boot loads the published graph and retains the login boundary', async () => {
      await page.goto(server.origin + ENTRY);
      await awaitBoot(page);
      assert.equal(await page.locator('#app-version').textContent(), 'r1.0.0-alpha.75.31');
      assert.equal(await page.locator('#login-view').isVisible(), true);
      assert.equal(await page.locator('#app-view').isVisible(), false);
      // A private mobility Site must not load before an authorized module is opened.
      assert.equal(await page.locator('#mobility-panel').isVisible(), false);
      assert.equal(await page.locator('#mobility-panel iframe').count(), 0);
      assert.equal(await page.locator('#mobility-panel a[target="_blank"]').count(), 0);
      assert.equal(await page.locator('#mobility-root').count(), 1);
      assert.ok(!server.calls.some(call => call.path === '/r1-alpha75/movilidad/panel.js'));
      assert.ok(server.calls.some(call => call.path === '/r1-alpha75/src/movilidad.js'));
      assert.equal(await page.locator('[data-alpha34-24h]').count(), 1);
      assert.equal(await page.evaluate(() => globalThis.__BOOT_STALE_WIZARD__), undefined);
      for (const file of ['assistance-situation.js', 'assistance-completion.js']) {
        assert.ok(server.calls.some(call => call.path === `/r1-alpha75/src/${file}` && call.query === '?v=75.29-expediente'), file);
      }
      assert.ok(server.calls.some(call => call.path === '/r1-alpha75/src/hotel-native.js'
        && call.query === '?v=75.31-ctc'), 'Hotel loads the corrected owner and lifecycle');
      assert.ok(server.calls.some(call => call.path === '/r1-alpha75/src/history-native.js'
        && call.query === '?v=75.31-ctc'), 'history-native.js');
      assert.ok(server.calls.some(call => call.path === '/r1-alpha75/src/panel-native-hf23.js'
        && call.query === '?v=75.31-ctc'), 'panel-native-hf23.js');
      assert.ok((await page.evaluate(() => globalThis.__BOOT_AUTH_CALLS__)).includes('getSession'));
      assert.deepEqual(errors, []);
    });

    await t.test('warm cache replaces the previous shared wizard even with a delayed response body', async () => {
      await page.goto(server.origin + '/__boot/prime');
      server.controls.oldWizard = true;
      const old = await page.evaluate(async path => (await fetch(path, { cache: 'reload' })).text(), SHARED_WIZARD);
      assert.match(old, /__BOOT_STALE_WIZARD__/);
      server.controls.oldWizard = false;
      const before = server.calls.filter(call => call.path === SHARED_WIZARD).length;
      const cached = await page.evaluate(async path => (await fetch(path)).text(), SHARED_WIZARD);
      assert.equal(cached, old);
      assert.equal(server.calls.filter(call => call.path === SHARED_WIZARD).length, before,
        'Priming must prove a real cache hit with no server request');
      server.controls.delayWizardBody = 700;
      await page.goto(server.origin + ENTRY);
      await awaitBoot(page);
      assert.equal(await page.evaluate(() => globalThis.__BOOT_STALE_WIZARD__), undefined,
        'A valid prior wizard must never silently execute after the candidate boot');
      const loaded = server.calls.filter(call => call.path === SHARED_WIZARD).slice(before);
      assert.ok(loaded.some(call => call.sha256 === server.currentWizardSha256 && call.bodyEndedAt),
        'The exact candidate wizard must finish loading from the server');
      assert.equal(await page.locator('[data-alpha34-24h]').count(), 1);
      assert.deepEqual(errors, []);
      server.controls.delayWizardBody = 0;
    });

    await t.test('after a failed preload the module loader obtains the current wizard', async () => {
      await page.goto(server.origin + '/__boot/prime');
      server.controls.oldWizard = true;
      const old = await page.evaluate(async path => (await fetch(path, { cache: 'reload' })).text(), SHARED_WIZARD);
      assert.match(old, /__BOOT_STALE_WIZARD__/);
      server.controls.oldWizard = false;
      const before = server.calls.filter(call => call.path === SHARED_WIZARD).length;
      assert.equal(await page.evaluate(async path => (await fetch(path)).text(), SHARED_WIZARD), old);
      assert.equal(server.calls.filter(call => call.path === SHARED_WIZARD).length, before);
      server.controls.failWizardRefresh = true;
      await page.goto(server.origin + ENTRY);
      await awaitBoot(page);
      assert.equal(await page.evaluate(() => globalThis.__BOOT_STALE_WIZARD__), undefined,
        'A failed refresh must not execute the cached wizard from the previous delivery');
      const requests = server.calls.filter(call => call.path === SHARED_WIZARD).slice(before);
      assert.ok(requests.some(call => call.failedRefresh), 'The preload failure must actually occur');
      assert.ok(requests.some(call => !call.failedRefresh && call.sha256 === server.currentWizardSha256 && call.bodyEndedAt),
        'A later module request must successfully retrieve the exact candidate wizard');
      assert.equal(await page.locator('[data-alpha34-24h]').count(), 1);
    });

    await t.test('the continuity graph replaces a genuinely cached previous billing reader', async () => {
      const fresh = await browser.newContext({ timezoneId: 'Europe/Madrid', locale: 'es-ES', serviceWorkers: 'block' });
      fresh.on('request', request => {
        if (new URL(request.url()).origin !== server.origin) externalPageRequests.push(request.url());
      });
      try {
        const continuityPage = await fresh.newPage();
        continuityPage.setDefaultTimeout(10000);
        continuityPage.on('pageerror', error => errors.push(error.message));
        server.controls.failWizardRefresh = false;
        await continuityPage.goto(server.origin + '/__boot/prime');
        server.controls.oldBilling = true;
        const old = await continuityPage.evaluate(async path => (await fetch(path, { cache: 'reload' })).text(), BILLING_READER);
        assert.match(old, /__BOOT_STALE_BILLING__/);
        server.controls.oldBilling = false;
        const before = server.calls.filter(call => call.path === BILLING_READER).length;
        assert.equal(await continuityPage.evaluate(async path => (await fetch(path)).text(), BILLING_READER), old);
        assert.equal(server.calls.filter(call => call.path === BILLING_READER).length, before,
          'The old financial reader must be served from HTTP cache before boot');
        await continuityPage.goto(server.origin + ENTRY);
        await awaitBoot(continuityPage);
        assert.equal(await continuityPage.evaluate(() => globalThis.__BOOT_STALE_BILLING__), undefined,
          'The new continuity graph must not execute the previous reader');
        const loaded = server.calls.filter(call => call.path === BILLING_READER).slice(before);
        assert.ok(loaded.some(call => call.query === '?v=75.25-continuidad-001'
          && call.sha256 === server.currentBillingSha256 && call.bodyEndedAt),
        'The actual candidate graph must retrieve the current reader with the new revision');
        assert.deepEqual(errors, []);
      } finally {
        await fresh.close();
      }
    });

    await t.test('the editor graph replaces the precise previous version retained in HTTP cache', async () => {
      const fresh = await browser.newContext({ timezoneId: 'Europe/Madrid', locale: 'es-ES', serviceWorkers: 'block' });
      fresh.on('request', request => {
        if (new URL(request.url()).origin !== server.origin) externalPageRequests.push(request.url());
      });
      try {
        const editorPage = await fresh.newPage();
        editorPage.setDefaultTimeout(10000);
        editorPage.on('pageerror', error => errors.push(error.message));
        await editorPage.goto(server.origin + '/__boot/prime');
        const previousUrl = HOTEL_EDITOR + '?v=75.26-taller-hitos-001';
        server.controls.oldEditor = true;
        const old = await editorPage.evaluate(async url => (await fetch(url, { cache: 'reload' })).text(), previousUrl);
        assert.match(old, /__BOOT_STALE_EDITOR__/);
        server.controls.oldEditor = false;
        const before = server.calls.filter(call => call.path === HOTEL_EDITOR).length;
        assert.equal(await editorPage.evaluate(async url => (await fetch(url)).text(), previousUrl), old);
        assert.equal(server.calls.filter(call => call.path === HOTEL_EDITOR).length, before,
          'The actual previous editor URL must be cached without a second HTTP request');
        await editorPage.goto(server.origin + ENTRY);
        await awaitBoot(editorPage);
        assert.equal(await editorPage.evaluate(() => globalThis.__BOOT_STALE_EDITOR__), undefined);
        const loaded = server.calls.filter(call => call.path === HOTEL_EDITOR).slice(before);
        assert.ok(loaded.some(call => call.query === '?v=75.28-ctc-001'
          && call.sha256 === server.currentEditorSha256 && call.bodyEndedAt),
        'The candidate must retrieve the exact corrected editor through its new graph');
        assert.ok(server.calls.some(call => call.path === '/r1-alpha75/src/hotel-editor-timestamps.js'
          && call.query === '?v=75.25-editor-fechas-001'));
        assert.deepEqual(errors, []);
      } finally {
        server.controls.oldEditor = false;
        await fresh.close();
      }
    });


    await t.test('Listados prints the visible rows with the same branding as the saved PDF', async () => {
      const probe = await context.newPage();
      try {
        await probe.goto(server.origin + ENTRY);
        await awaitBoot(probe);
        // Synthetic table only. Leave login and permissions unchanged.
        await probe.evaluate(() => {
          const host = document.querySelector('#module-content');
          const view = document.createElement('section');
          view.innerHTML = '<div><h2>Listados</h2></div><div class="a7524-tabs"><button class="active">Trabajos por T</button></div>'
            + '<div class="listados-filters"><label>Taller<input value="LAB"></label></div>'
            + '<table class="listados-table"><thead><tr><th>T</th><th>Trabajo</th><th>Estado</th></tr></thead><tbody></tbody></table>';
          for (let i=1; i<=48; i++) {
            const row = view.querySelector('tbody').insertRow();
            for (const cell of ['T'+i, 'Revisión de lunas', 'Pendiente']) row.insertCell().textContent = cell;
          }
          host.replaceChildren(view);
          new MutationObserver((_, observer) => {
            const frame = document.querySelector('iframe[title="Impresión de METROGES"]');
            if (!frame) return;
            observer.disconnect();
            frame.contentWindow.print = () => { frame.dataset.printed = 'yes'; };
          }).observe(document.body, { childList: true });
        });
        const click = label => probe.locator('#module-content button').filter({ hasText: label }).first().evaluate(btn => btn.click());
        const [download] = await Promise.all([probe.waitForEvent('download'), click('Guardar PDF')]);
        const pdf = (await import('node:fs/promises')).readFile(await download.path());
        const source = (await pdf).toString('latin1');
        assert.match(source, /\/Subtype \/Image/);
        assert.match(source, /Taller: LAB/);
        assert.match(source, /\(T48\) Tj/);
        await click('Imprimir');
        const preview = probe.locator('iframe[data-printed="yes"]');
        await preview.waitFor({state:'attached',timeout:5000});
        const result = await preview.evaluate(f => {
          const sections = [...f.contentDocument.querySelectorAll('section')];
          const pages = sections.map(el => ({
            logo: el.querySelector('img')?.naturalWidth,
            text: el.textContent,
          }));
          f.contentWindow.dispatchEvent(new Event('afterprint'));
          return pages;
        });
        assert.ok(result.length > 1);
        assert.equal(result.length, source.match(/\/Type \/Page /g).length);
        assert.ok(result.every(p => p.logo > 0 && p.text.includes('Taller: LAB')));
        assert.match(result.at(-1).text,/T48/);
        assert.equal(await preview.count(),0);
      } finally {
        await probe.close();
      }
    });

    await t.test('24H con otra hoja conserva la reserva y exige fecha y hora', async () => {
      const isolated = await browser.newContext({ serviceWorkers: 'block' });
      try {
        const form = await isolated.newPage();
        form.setDefaultTimeout(4500);
        await form.route('**/*', route => {
          const url = new URL(route.request().url());
          if (url.origin !== server.origin) return route.abort();
          if (url.pathname === '/prueba-24h') return route.fulfill({ contentType:'text/html; charset=utf-8', body:
            '<div id="module-content"><div class="a50-list"><div class="a50-card"><div class="a50-title">DFM 1001 · Caso DEMO</div><div class="a50-state">ABIERTA</div><div class="a50-meta"></div><div class="a50-actions"></div></div></div></div><script type="module" src="/r1-alpha75/src/assistance-followup.js"></script>' });
          if (url.pathname === '/r1-alpha17/src/supabase.js') return route.fulfill({ contentType:'application/javascript', body:
            `export const supabase = { from(t){return {select(){return this},eq(){return this},order(){return {data:t==='vehiculos'?[]:[{dfm:'1001',id:'demo',numero_caso:'DEMO',version:4,fecha_activacion:'2026-12-15',hora_activacion:'15:10',vehiculo_sustituto:'1002'}]}}}},
            rpc(n,{p_id,p_payload}){window.testData=p_payload;return {data:{...p_payload,id:p_id}}} };` });
          if (url.pathname.startsWith('/r1-alpha75/src/assistance-')) return route.continue();
          return route.abort();
        });
        await form.goto(server.origin + '/prueba-24h');
        await form.getByText('Continuar seguimiento 24H').click();
        const result = form.getByLabel('Resultado');
        await result.selectOption('operativo_reparado');
        const repaired = form.getByLabel('Vehículo operativo');
        await repaired.check();
        await result.selectOption('taller_otro_expediente');
        assert.equal(await repaired.isVisible(), false);
        assert.equal(await form.getByLabel('Situación actual').inputValue(), 'realizada');
        const save = form.getByText('Cerrar solo el 24H', {exact:true});
        await save.click();
        assert.equal(await form.getByText('Indica la fecha de fin').isVisible(),true);
        await form.getByLabel('Fecha de fin de asistencia').fill('2026-12-15');
        await form.getByLabel('Hora de fin de asistencia').fill('23:00');
        await save.click();
        await form.getByText('CERRADA',{exact:true}).waitFor();
        const data = await form.evaluate(() => window.testData);
        assert.equal(data.vehiculo_sustituto,'1002');
        assert.equal(data.estado_operativo_confirmado,'false');
        assert.equal(data.trasladado_taller,'false');
        assert.equal(data.resultado,'taller_otro_expediente');
      } finally { await isolated.close(); }
    });
    await t.test('El cierre de Hotel diferencia cambio y recuperación y conserva una recuperación instantánea', async () => {
      const probe = await context.newPage();
      await probe.goto(server.origin + ENTRY);
      await awaitBoot(probe);
      const result = await probe.evaluate(async () => {
        const { prepararCierreCTC } = await import('/r1-alpha75/src/ctc-editor.js?v=75.31-ctc');
        const fecha = '2026-12-18T12:17';
        const ficha = {numero_parada:'1',vehiculo_sustituido:'101',vehiculo_reserva:'102'};
        const etapas = [{id:'a',tipo_etapa:'CTC',nombre:'CTC → 103',estado:'realizada',fecha_real:'2026-12-18T12:16'},
          {id:'b',version:2,accion_sistema:'recuperar_y_liberar',estado:'realizada',fecha_real:fecha,fecha_inicio_real:fecha,fecha_fin_real:fecha}];
        const cierre = prepararCierreCTC({ficha,etapas},{pa:'1',saliente:'101',entrante:'103',reserva:'102',matricula:'TEST',etapa_ctc:'a'});
        return [cierre.firmar(etapas).fin,cierre.mensaje.includes('liberar el 102'),etapas[0].fecha_real];
      });
      assert.deepEqual(result,['2026-12-18T12:17',true,'2026-12-18T12:16']);
      await probe.close();
    });

    await t.test('La situación CTC abre una sola T y guarda el estado Trámite', async () => {
      const probe = await context.newPage();
      await probe.goto(server.origin + ENTRY);
      await awaitBoot(probe);
      const result = await probe.evaluate(async () => {
        const { renderMainSections } = await import('/r1-alpha75/src/hotel-editor-main.js?v=75.30-ctc');
        const detail = { ficha:{modelo_flujo_taller:'entrada_hitos_v1',estado:'pendiente_taller'},
          catalogos:{estados:[{codigo:'tramite',nombre:'Trámite'}],vehiculos:[],modalidades_operativas:[]}, etapas:[] };
        const sections = renderMainSections(detail, () => {});
        const input = sections[1].querySelector('input[placeholder="La situación se calcula desde las T"]');
        input.value='CTC';
        input.dispatchEvent(new Event('input'));
        input.dispatchEvent(new Event('change'));
        return [detail.ficha.estado,detail.etapas.length,detail.etapas[0]?.tipo_etapa,detail.etapas[0]?.estado];
      });
      assert.deepEqual(result, ['tramite',1,'CTC','pendiente']);
      await probe.close();
    });
    assert.deepEqual(server.failures, []);
    assert.deepEqual(errors, []);
    assert.deepEqual(externalPageRequests, [], 'The application must not request an external service');
    // The deny proxy also blocks Chrome's own background services. Those are
    // not page traffic and are never forwarded to an external destination.
    t.diagnostic(`Browser ${browser.version()}; full public build; anonymous auth double; HTTP cache remained enabled.`);
  } finally {
    if (browser) await browser.close();
    await server.close();
  }
});
