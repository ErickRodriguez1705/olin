/**
 * Escritor mínimo de XLSX (Office Open XML) sin dependencias: una hoja, textos en línea,
 * números con formato y encabezado congelado. Empaqueta con un ZIP propio usando zlib.
 */
import { deflateRawSync } from 'node:zlib';
import type { ColumnType, ReportColumn } from '@ik/contracts';

// ---------- ZIP ----------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(files: { name: string; data: Buffer }[], date = new Date()): Buffer {
  const dosTime = ((date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)) & 0xffff;
  const dosDate = (((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()) & 0xffff;
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const comp = deflateRawSync(f.data, { level: 6 });
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // nombres en UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, comp);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(f.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + comp.length;
  }
  const centralSize = centrals.reduce((s, b) => s + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

// ---------- Hoja ----------

const xml = (s: string) =>
  s
    // quita caracteres de control que XML 1.0 no admite
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function colName(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

// Índices de estilo en styles.xml
const STYLE: Record<ColumnType | 'header' | 'title' | 'subtitle' | 'totalLabel', number> = {
  text: 0,
  header: 1,
  qty: 2,
  money: 3,
  cost: 4,
  int: 5,
  date: 6,
  title: 7,
  subtitle: 8,
  totalLabel: 1,
};

/** "2026-12-17 08:30" (hora de Lima) → número de serie de Excel. */
function excelDate(local: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?/.exec(local);
  if (!m) return null;
  const utc = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +(m[4] ?? 0), +(m[5] ?? 0));
  return utc / 86_400_000 + 25_569;
}

function cell(ref: string, value: unknown, type: ColumnType | 'header' | 'title' | 'subtitle' | 'totalLabel'): string {
  if (value === null || value === undefined || value === '') return '';
  const s = STYLE[type];
  if (type === 'qty' || type === 'money' || type === 'cost' || type === 'int') {
    const n = Number(value);
    if (Number.isFinite(n)) return `<c r="${ref}" s="${s}"><v>${n}</v></c>`;
  }
  if (type === 'date') {
    const n = excelDate(String(value));
    if (n !== null) return `<c r="${ref}" s="${s}"><v>${n}</v></c>`;
  }
  return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xml(String(value))}</t></is></c>`;
}

const WIDTH: Record<ColumnType, number> = { text: 22, date: 17, qty: 13, money: 14, cost: 13, int: 10 };

export interface SheetInput {
  title: string;
  subtitle: string;
  columns: ReportColumn[];
  rows: Iterable<Record<string, unknown>>;
  totals: Record<string, string>;
}

export function buildXlsx(input: SheetInput): Buffer {
  const { columns } = input;
  const lastCol = colName(columns.length - 1);
  const rowsXml: string[] = [];
  rowsXml.push(`<row r="1">${cell('A1', input.title, 'title')}</row>`);
  rowsXml.push(`<row r="2">${cell('A2', input.subtitle, 'subtitle')}</row>`);
  rowsXml.push(`<row r="4">${columns.map((c, i) => cell(`${colName(i)}4`, c.label, 'header')).join('')}</row>`);
  let r = 5;
  for (const row of input.rows) {
    rowsXml.push(`<row r="${r}">${columns.map((c, i) => cell(`${colName(i)}${r}`, row[c.key], c.type)).join('')}</row>`);
    r++;
  }
  if (Object.keys(input.totals).length) {
    rowsXml.push(
      `<row r="${r}">${columns
        .map((c, i) =>
          i === 0 ? cell(`A${r}`, 'Total', 'totalLabel') : cell(`${colName(i)}${r}`, input.totals[c.key], c.type),
        )
        .join('')}</row>`,
    );
  }
  const cols = columns
    .map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.key === 'productName' ? 34 : WIDTH[c.type]}" customWidth="1"/>`)
    .join('');
  const sheet =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<cols>${cols}</cols><sheetData>${rowsXml.join('')}</sheetData>` +
    `<autoFilter ref="A4:${lastCol}${Math.max(4, r - 1)}"/>` +
    `</worksheet>`;

  const styles =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<numFmts count="4"><numFmt numFmtId="164" formatCode="#,##0.000"/><numFmt numFmtId="165" formatCode="#,##0.00"/>` +
    `<numFmt numFmtId="166" formatCode="#,##0.0000"/><numFmt numFmtId="167" formatCode="dd/mm/yyyy hh:mm"/></numFmts>` +
    `<fonts count="4"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FF102A43"/><name val="Calibri"/></font>` +
    `<font><b/><sz val="14"/><color rgb="FF102A43"/><name val="Calibri"/></font><font><sz val="10"/><color rgb="FF52606D"/><name val="Calibri"/></font></fonts>` +
    `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill></fills>` +
    `<borders count="2"><border/><border><bottom style="thin"><color rgb="FFCBD2D9"/></bottom></border></borders>` +
    `<cellStyleXfs count="1"><xf/></cellStyleXfs>` +
    `<cellXfs count="9">` +
    `<xf numFmtId="0" fontId="0"/>` +
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/>` +
    `<xf numFmtId="164" fontId="0" applyNumberFormat="1"/>` +
    `<xf numFmtId="165" fontId="0" applyNumberFormat="1"/>` +
    `<xf numFmtId="166" fontId="0" applyNumberFormat="1"/>` +
    `<xf numFmtId="3" fontId="0" applyNumberFormat="1"/>` +
    `<xf numFmtId="167" fontId="0" applyNumberFormat="1"/>` +
    `<xf numFmtId="0" fontId="2" applyFont="1"/>` +
    `<xf numFmtId="0" fontId="3" applyFont="1"/>` +
    `</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

  const sheetName = xml(input.title.slice(0, 31).replace(/[\\/?*[\]:]/g, ' '));
  const files = [
    {
      name: '[Content_Types].xml',
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
        `</Types>`,
    },
    {
      name: '_rels/.rels',
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
        `</Relationships>`,
    },
    {
      name: 'xl/workbook.xml',
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
        `<sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets>` +
        `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${sheetName.replace(/'/g, "''")}'!$A$4:$${lastCol}$${Math.max(4, r - 1)}</definedName></definedNames>` +
        `</workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
        `</Relationships>`,
    },
    { name: 'xl/worksheets/sheet1.xml', data: sheet },
    { name: 'xl/styles.xml', data: styles },
  ];
  return zip(files.map((f) => ({ name: f.name, data: Buffer.from(f.data, 'utf8') })));
}
