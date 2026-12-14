import test from 'node:test';
import assert from 'node:assert/strict';
import { reportPages, createDetailPdf } from '../shared/metroges-report.js';
const items = Array.from({length:64}, (_,i) => ({
  title: 'DFM '+(9800+i), meta: 'PA-'+(92000+i)+' · En curso',
  lastStage: 'Revisión eléctrica', note: 'Observación '+i,
}));
const spec = { title:'Vehículos en Hotel', module:'hotel', items };
test('A4, encabezado en cada página y orden original', () => {
  const pages = reportPages(spec);
  assert.ok(pages.length > 1);
  assert.deepEqual(pages.flat().map(op=>op.value).filter(s=>s?.startsWith('DFM ')), items.map(i=>i.title));
  for (const [i,page] of pages.entries()) {
    assert.equal(page.filter(op=>op.logo).length, 1);
    assert.ok(page.some(op=>op.value==='Página '+(i+1)+' de '+pages.length));
    assert.ok(page.some(op=>op.value==='Vehículos en Hotel'));
    assert.ok(page.every(op=>op.y+(op.h||0)<=810));
  }
});
test('Textos largos, PDF con una única copia del logotipo y referencias válidas',async()=>{
  const {blob,filename} = createDetailPdf({...spec,items:[{...items[0], note:'W'.repeat(3000)+' FINFIN'}]});
  const pdf = Buffer.from(await blob.arrayBuffer()).toString('latin1');
  assert.match(filename,/vehiculos-en-hotel/);
  assert.match(pdf,/FINFIN/);
  assert.match(pdf,/continuación/);
  assert.equal(pdf.match(/\/Subtype \/Image/g).length,1);
  const xref = Number(pdf.match(/startxref\n(\d+)/)[1]);
  assert.equal(pdf.slice(xref,xref+4),'xref');
  const offsets = [...pdf.slice(xref).matchAll(/(\d{10}) 00000 n/g)];
  offsets.forEach(([_,pos],i)=>assert.ok(pdf.startsWith((i+1)+' 0 obj',Number(pos))));
});
test('Listado vacío y tabla con filtros',()=>{
  assert.ok(reportPages({items:[]})[0].some(o=>o.value==='Sin resultados'));
  const table = {headers:['T','Estado'],rows:[['T12','Pendiente']]};
  const page = reportPages({table,items:[{}],subtitle:'Taller: LAB'})[0];
  for (const value of ['T12','Estado','Pendiente','1 registro · Taller: LAB']) assert.ok(page.some(o=>o.value===value));
});
