/* =========================================================
   Planilhas Excel (.xlsx) sem bibliotecas externas
   - gerarXlsx(abas)      -> Blob .xlsx
   - lerAbaXlsx(buf, nome) -> textos da coluna A de uma aba (Promise)
   ========================================================= */
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const Xlsx = (() => {
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  /* ---------- CRC32 (exigido pelo formato ZIP) ---------- */
  const CRC_TABLE = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  /* ---------- ZIP (sem compressão) ---------- */
  function zip(files) {
    const parts = [], central = [];
    let offset = 0;
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

    for (const f of files) {
      const name = enc.encode(f.name);
      const data = enc.encode(f.data);
      const crc = crc32(data);

      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true);
      lh.setUint16(4, 20, true);
      lh.setUint16(6, 0x0800, true);      // nomes em UTF-8
      lh.setUint16(8, 0, true);           // sem compressão
      lh.setUint16(10, dosTime, true);
      lh.setUint16(12, dosDate, true);
      lh.setUint32(14, crc, true);
      lh.setUint32(18, data.length, true);
      lh.setUint32(22, data.length, true);
      lh.setUint16(26, name.length, true);
      lh.setUint16(28, 0, true);
      parts.push(lh, name, data);

      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true);
      ch.setUint16(4, 20, true);
      ch.setUint16(6, 20, true);
      ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true);
      ch.setUint16(12, dosTime, true);
      ch.setUint16(14, dosDate, true);
      ch.setUint32(16, crc, true);
      ch.setUint32(20, data.length, true);
      ch.setUint32(24, data.length, true);
      ch.setUint16(28, name.length, true);
      ch.setUint32(42, offset, true);
      central.push(ch, name);

      offset += 30 + name.length + data.length;
    }
    const cenSize = central.reduce((s, p) => s + p.byteLength, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, cenSize, true);
    end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end], { type: XLSX_MIME });
  }

  /* ---------- leitura de ZIP (aceita arquivos salvos pelo Excel, comprimidos) ---------- */
  async function unzip(buffer) {
    const v = new DataView(buffer), u8 = new Uint8Array(buffer);
    let e = buffer.byteLength - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('Arquivo não é uma planilha .xlsx válida.');
    const count = v.getUint16(e + 10, true);
    let p = v.getUint32(e + 16, true);
    const entries = {};
    for (let i = 0; i < count; i++) {
      const method = v.getUint16(p + 10, true);
      const csize = v.getUint32(p + 20, true);
      const nlen = v.getUint16(p + 28, true), xlen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true);
      const off = v.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
      const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
      entries[name] = { method, raw: u8.subarray(start, start + csize) };
      p += 46 + nlen + xlen + clen;
    }
    return async name => {
      const f = entries[name];
      if (!f) return null;
      if (f.method === 0) return dec.decode(f.raw);
      if (f.method === 8) {
        const stream = new Blob([f.raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return dec.decode(await new Response(stream).arrayBuffer());
      }
      throw new Error('Compressão não suportada na planilha.');
    };
  }

  /* ---------- XML helpers ---------- */
  const xmlEsc = s => String(s ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const xmlUnesc = s => s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const attrs = tag => { const o = {}; tag.replace(/([\w:]+)="([^"]*)"/g, (_, k, v) => (o[k] = xmlUnesc(v))); return o; };
  const textoT = xml => { let out = ''; xml.replace(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, (_, t) => (out += xmlUnesc(t))); return out; };

  function colName(i) {
    let s = ''; i++;
    while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
    return s;
  }

  /* Estilos: 0 = normal | 1 = cabeçalho | 2 = moeda (R$) | 3 = título */
  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;R$&quot;\\ #,##0.00"/></numFmts>
<fonts count="3"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="14"/><color rgb="FF12284F"/><name val="Calibri"/><family val="2"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF12284F"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  /* Célula: string | number | { v, moeda: true } | { v, titulo: true } | null */
  function cellXml(val, ref, header) {
    if (val == null || val === '') return '';
    let v = val, s = header ? 1 : 0;
    if (typeof val === 'object') { v = val.v; if (val.moeda) s = 2; if (val.titulo) s = 3; }
    if (typeof v === 'number' && isFinite(v)) return `<c r="${ref}"${s ? ` s="${s}"` : ''}><v>${v}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${s ? ` s="${s}"` : ''}><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
  }

  function sheetXml({ linhas, larguras = [], cabecalho = true }) {
    const cols = larguras.length ? `<cols>${larguras.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
    const pane = cabecalho ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '';
    const rows = linhas.map((row, r) =>
      `<row r="${r + 1}">${row.map((val, c) => cellXml(val, colName(c) + (r + 1), cabecalho && r === 0)).join('')}</row>`).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${pane}${cols}<sheetData>${rows}</sheetData></worksheet>`;
  }

  /* abas: [{ nome, linhas, larguras?, cabecalho?, oculta? }] */
  function gerarXlsx(abas) {
    const files = [];
    files.push({ name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${abas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` });
    files.push({ name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` });
    files.push({ name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${abas.map((a, i) => `<sheet name="${xmlEsc(a.nome.slice(0, 31))}" sheetId="${i + 1}"${a.oculta ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` });
    files.push({ name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${abas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` });
    files.push({ name: 'xl/styles.xml', data: STYLES });
    abas.forEach((a, i) => files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(a) }));
    return zip(files);
  }

  /* Retorna os textos da coluna A da aba indicada, em ordem de linha */
  async function lerAbaXlsx(buffer, nomeAba) {
    const ler = await unzip(buffer);
    const wb = await ler('xl/workbook.xml');
    if (!wb) throw new Error('Planilha sem pasta de trabalho.');
    const sheetTag = (wb.match(/<sheet\b[^>]*>/g) || []).map(attrs).find(a => a.name === nomeAba);
    if (!sheetTag) return null;
    const rid = Object.entries(sheetTag).find(([k]) => k === 'r:id' || k.endsWith(':id'))?.[1];
    const rels = (await ler('xl/_rels/workbook.xml.rels')) || '';
    const rel = (rels.match(/<Relationship\b[^>]*>/g) || []).map(attrs).find(a => a.Id === rid);
    if (!rel) throw new Error('Aba não encontrada na planilha.');
    const path = rel.Target.startsWith('/') ? rel.Target.slice(1) : 'xl/' + rel.Target.replace(/^\.\//, '');
    const sheet = await ler(path);
    const sstXml = (await ler('xl/sharedStrings.xml')) || '';
    const sst = (sstXml.match(/<si>[\s\S]*?<\/si>/g) || []).map(textoT);

    const cells = [];
    sheet.replace(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, (_, a, inner = '') => {
      const at = attrs(a);
      const m = /^([A-Z]+)(\d+)$/.exec(at.r || '');
      if (!m || m[1] !== 'A') return;
      let val;
      if (at.t === 's') val = sst[parseInt((/<v>([\s\S]*?)<\/v>/.exec(inner) || [])[1], 10)] ?? '';
      else if (at.t === 'inlineStr') val = textoT(inner);
      else val = xmlUnesc((/<v>([\s\S]*?)<\/v>/.exec(inner) || [, ''])[1]);
      cells.push({ row: +m[2], val });
    });
    return cells.sort((a, b) => a.row - b.row).map(c => c.val);
  }

  return { gerarXlsx, lerAbaXlsx };
})();

if (typeof module !== 'undefined') module.exports = Xlsx;
