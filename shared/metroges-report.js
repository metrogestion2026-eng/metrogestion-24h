import { logo } from './metroges-print-logo.js';

const navy = '#173352', ocean = '#236984', mint = '#E3F2EF', ink = '#46627A';
const green = '#00786F', white = '#FFFFFF';
const madrid = new Intl.DateTimeFormat('es-ES', {
  timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit',
});

// Widths in thousandths of an em for the two standard PDF fonts.
const regular = [761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 278, 333, 556, 556, 556, 556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 333, 400, 584, 333, 333, 333, 556, 537, 278, 333, 333, 365, 556, 834, 834, 834, 611, 667, 667, 667, 667, 667, 667, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278, 722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611, 556, 556, 556, 556, 556, 556, 889, 500, 556, 556, 556, 556, 278, 278, 278, 278, 556, 556, 556, 556, 556, 556, 556, 584, 611, 556, 556, 556, 556, 500, 556, 500];
const heavy = [761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 761, 278, 333, 556, 556, 556, 556, 280, 556, 333, 737, 370, 556, 584, 333, 737, 333, 400, 584, 333, 333, 333, 611, 556, 278, 333, 333, 365, 556, 834, 834, 834, 611, 722, 722, 722, 722, 722, 722, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278, 722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611, 556, 556, 556, 556, 556, 556, 889, 556, 556, 556, 556, 556, 278, 278, 278, 278, 611, 611, 611, 611, 611, 611, 611, 584, 611, 611, 611, 611, 611, 556, 611, 556];
const PDF_REPLACEMENTS = new Map([
  ['–', '-'], ['—', '-'], ['−', '-'], ['→', '->'], ['←', '<-'],
  ['“', '"'], ['”', '"'], ['‘', "'"], ['’', "'"], ['…', '...'],
  ['€', ' EUR'], ['✓', 'OK'], ['⚠', 'AVISO'], ['⏱', 'TIEMPO'], ['🚨', 'ALERTA'],
]);

function pdfText(value) {
  return Array.from(String(value ?? '').normalize('NFC'))
    .map(character => {
      if (PDF_REPLACEMENTS.has(character)) return PDF_REPLACEMENTS.get(character);
      return character.charCodeAt(0) <= 255 ? character : '?';
    })
    .join('');
}

function escapePdfString(value) {
  return pdfText(value)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[\r\n]+/g, ' ');
}

function wrap(value, width, size, bold) {
  const widths = bold ? heavy : regular;
  const lines = [];
  let line = '', length = 0;
  for (const word of pdfText(value).trim().split(/\s+/)) {
    const units = [...word].reduce((n, ch) => n + widths[ch.charCodeAt(0)], 0);
    const limit = (width - 3) * 1000 / size;
    if (line && length + widths[32] + units > limit) {
      lines.push(line);
      line = '';
      length = 0;
    }
    if (line) { line += ' '; length += widths[32]; }
    for (const ch of word) {
      const advance = widths[ch.charCodeAt(0)];
      if (length + advance > limit && line) {
        lines.push(line);
        line = '';
        length = 0;
      }
      line += ch;
      length += advance;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function statusColor(text) {
  if (/pendiente|programad/i.test(text)) return '#89520D';
  if (/en curso|realizada|recogid/i.test(text)) return green;
  return navy;
}

// Both output formats use the same positions, measured in A4 points.
export function reportPages(spec, now = new Date()) {
  const pages = [];
  const items = spec.items || [];
  const hotel = spec.module === 'hotel';
  const table = spec.table;
  const compact = table && table.headers.length > 0 && table.headers.length <= 6
    && table.rows.every(row => row.length === table.headers.length);
  const headers = compact ? table.headers : hotel
    ? ['Vehículo / T', 'Actuación y estado', 'Trabajo y observaciones']
    : table ? ['Registro', 'Detalle', 'Otros datos'] : ['Referencia', 'Detalle', 'Observaciones'];
  const widths = compact ? headers.map(() => 533 / headers.length) : [138, 155, 240];
  const heading = headers.map((name, i) => wrap(name, widths[i] - 14, 9, true));
  const title = wrap(spec.title || 'Listado', 507, 16, true);
  const note = spec.subtitle && !/^\d+ resultado/.test(spec.subtitle) ? spec.subtitle : '';
  const count = items.length + (items.length === 1 ? ' registro' : ' registros');
  const summary = wrap([count, note].filter(Boolean).join(' · '), 507, 10, true);
  const area = hotel ? 'PANEL   /   HOTEL' : table ? 'LISTADOS' : 'PANEL';
  let page, y, start;
  const rect = (x, y, w, h, color) => page.push({ x, y, w, h, color });
  const text = (x, y, value, size, bold, color) => page.push({ x, y, value, size, bold, color });
  function newPage() {
    page = [];
    pages.push(page);
    page.push({ logo: true, x: 24, y: 22, w: 162, h: 54 });
    text(408, 43, area, 11, true, navy);
    text(408, 60, 'Emitido el ' + madrid.format(now), 9, false, ink);
    const bar = 16 + 19 * title.length;
    rect(31, 87, 533, bar, navy);
    rect(31, 87, 5, bar, '#00B4A7');
    title.forEach((line, i) => text(44, 110 + 19 * i, line, 16, true, white));
    y = 87 + bar;
    const sub = 12 + summary.length * 13;
    rect(31, y, 533, sub, mint);
    summary.forEach((line, i) => text(43, y + 16 + i * 13, line, 10, true, green));
    y += sub + 12;
    const height = 13 + 11 * Math.max(1, ...heading.map(lines => lines.length));
    rect(31, y, 533, height, ocean);
    let x = 38;
    heading.forEach((lines, col) => {
      lines.forEach((line, j) => text(x, y + 15 + j * 11, line, 9, true, white));
      x += widths[col];
    });
    start = y += height;
  }

  newPage();
  if (!items.length) text(39, y + 23, pdfText(spec.empty || 'Sin resultados'), 10, false, ink);
  items.forEach((item, index) => {
    const fields = compact ? table.rows[index] : [item.title, item.meta, [item.lastStage, item.note].filter(Boolean).join(' · ')];
    const cells = fields.map((v, i) => wrap(v || '-', widths[i] - 14, 9.5, i === 0));
    const total = Math.max(1, ...cells.map(lines => lines.length));
    if (y > start && y + 14 + total * 12 > 774) newPage();
    for (let offset = 0; offset < total;) {
      const room = Math.floor((774 - y - 14) / 12);
      if (room < 1) throw new RangeError('Acorta los filtros del listado para imprimir en A4.');
      const take = Math.min(total - offset, room);
      const height = 14 + take * 12;
      if (index % 2) rect(31, y, 533, height, '#F3F8FA');
      let x = 38;
      cells.forEach((lines, col) => {
        const color = /estado/i.test(headers[col]) ? statusColor(fields[col]) : navy;
        lines.slice(offset, offset + take).forEach((line, j) =>
          text(x, y + 17 + j * 12, line, 9.5, col === 0, color));
        x += widths[col];
      });
      y += height;
      rect(31, y - 0.6, 533, 0.6, '#D6E2E9');
      offset += take;
      if (offset < total) {
        newPage();
        text(38, y + 13, 'Registro ' + (index + 1) + ' (continuación)', 9, true, ink);
        y += 18;
      }
    }
  });
  pages.forEach((p, i) => {
    page = p;
    rect(31, 786, 533, 1, navy);
    text(31, 805, 'METROGES   /   ' + area, 9, true, ink);
    text(460, 805, 'Página ' + (i + 1) + ' de ' + pages.length, 9, false, ink);
  });
  return pages;
}

function pageStream(page) {
  return page.map(({ logo, x, y, w, h, color, value, size, bold }) => {
    if (logo) return 'q ' + w + ' 0 0 ' + h + ' ' + x + ' ' + (842-y-h) + ' cm /Logo Do Q';
    const rgb = color.slice(1).match(/../g).map(c => (parseInt(c, 16) / 255).toFixed(4)).join(' ') + ' rg ';
    if (w) return rgb + [x, 842-y-h, w, h].join(' ') + ' re f';
    return rgb + 'BT /' + (bold ? 'F2' : 'F1') + ' ' + size + ' Tf ' + x + ' ' + (842-y)
      + ' Td (' + escapePdfString(value) + ') Tj ET';
  }).join('\n');
}
function latin1Bytes(value) {
  const bytes = new Uint8Array(value.length);
  for (let index = 0; index < value.length; index += 1) bytes[index] = value.charCodeAt(index) & 0xff;
  return bytes;
}

function pdfBlob(spec) {
  const pages = reportPages(spec);
  const fontObject = 3 + pages.length * 2;
  const objects = [];
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  const pageReferences = pages.map((_, index) => `${3 + index * 2} 0 R`).join(' ');
  objects[2] = `<< /Type /Pages /Kids [${pageReferences}] /Count ${pages.length} >>`;
  pages.forEach((lines, index) => {
    const pageObject = 3 + index * 2;
    const contentObject = pageObject + 1;
    const stream = pageStream(lines);
    objects[pageObject] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontObject} 0 R /F2 ${fontObject+1} 0 R >> /XObject << /Logo ${fontObject+2} 0 R >> >> /Contents ${contentObject} 0 R >>`;
    objects[contentObject] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  objects[fontObject] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';

  objects[fontObject+1] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  const jpeg = atob(logo);
  objects[fontObject+2] = `<< /Type /XObject /Subtype /Image /Width 660 /Height 220 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n${jpeg}\nendstream`;
  let documentText = '%PDF-1.4\n%ÿÿÿÿ\n';
  const offsets = [];
  for (let index = 1; index < objects.length; index += 1) {
    offsets[index] = documentText.length;
    documentText += `${index} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xrefOffset = documentText.length;
  documentText += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let index = 1; index < objects.length; index += 1) {
    documentText += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`;
  }
  documentText += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return new Blob([latin1Bytes(documentText)], { type: 'application/pdf' });
}

function safeFilename(value) {
  return pdfText(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'panel';
}

export function createDetailPdf(spec) {
  const date = new Date();
  const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const filename = `metrogestion-${safeFilename(spec.title)}-${dateKey}.pdf`;
  const blob = pdfBlob(spec);
  const file = typeof File === 'function' ? new File([blob], filename, { type: 'application/pdf' }) : null;
  return { blob, file, filename };
}

export function downloadDetailPdf(pdf) {
  const url = URL.createObjectURL(pdf.blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = pdf.filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// A separate print document keeps the app's tables and controls out of the report.
export async function printReport(spec) {
  const pages = reportPages(spec);
  const frame = document.createElement('iframe');
  frame.title = 'Impresión de METROGES';
  frame.style.cssText = 'position:fixed;left:-200vw;top:0;width:210mm;height:297mm;border:0';
  document.body.append(frame);
  const doc = frame.contentDocument;
  const win = frame.contentWindow;
  const cleanup = () => frame.remove();
  try {
    doc.title = 'METROGES - ' + spec.title;
    const css = doc.createElement('style');
    css.textContent = '@page{size:A4;margin:0}body{margin:0;print-color-adjust:exact;-webkit-print-color-adjust:exact}section{position:relative;width:595pt;height:841pt;break-after:page}section:last-child{break-after:auto}section>*{position:absolute;white-space:pre;font-family:Arial,sans-serif;line-height:1}';
    doc.head.append(css);
    const images = [];
    for (const page of pages) {
      const sheet = doc.createElement('section');
      doc.body.append(sheet);
      for (const op of page) {
        const node = doc.createElement(op.logo ? 'img' : 'span');
        node.style.left = op.x + 'pt';
        node.style.top = (op.y - (op.size || 0) * 0.85) + 'pt';
        if (op.w) {
          node.style.width = op.w + 'pt';
          node.style.height = op.h + 'pt';
          if (op.logo) {
            node.alt = 'Metroges';
            node.src = 'data:image/jpeg;base64,' + logo;
            images.push(node.decode());
          } else node.style.backgroundColor = op.color;
        } else {
          node.style.color = op.color;
          node.style.fontSize = op.size + 'pt';
          node.style.fontWeight = op.bold ? 'bold' : 'normal';
          node.textContent = op.value;
        }
        sheet.append(node);
      }
    }
    await Promise.all(images);
    win.addEventListener('afterprint', cleanup, { once: true });
    window.setTimeout(cleanup, 300000);
    win.print();
  } catch (error) {
    cleanup();
    downloadDetailPdf(createDetailPdf(spec));
  }
}
