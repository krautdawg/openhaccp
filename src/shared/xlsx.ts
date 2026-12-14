/**
 * Reads the first sheet of an XLSX file into rows of text, in the browser or in Node, without a dependency:
 * the ZIP container through DecompressionStream, the sheet XML with patterns (Excel and Campai write plain, well-formed XML).
 * Date-formatted cells come out as YYYY-MM-DD (with " HH:MM" when they have a time).
 */
export async function readXlsx(buf: ArrayBuffer): Promise<string[][]> {
  const files = await unzip(new Uint8Array(buf));
  const shared = files.get('xl/sharedStrings.xml');
  const strings = shared ? [...shared.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]!)) : [];
  const dateStyles = dateStyleIndexes(files.get('xl/styles.xml') ?? '');
  // shortcut: the first worksheet by file name, not by workbook order; Campai and Excel exports have one sheet.
  const sheetName = [...files.keys()].filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]))[0];
  if (!sheetName) throw new Error('Die XLSX-Datei enthält kein Tabellenblatt.');
  const rows: string[][] = [];
  for (const r of files.get(sheetName)!.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    for (const c of r[1]!.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = Object.fromEntries([...c[1]!.matchAll(/(\w+)="([^"]*)"/g)].map((a) => [a[1], a[2]]));
      const col = colIndex(attrs.r ?? '') ?? row.length;
      const v = c[2]?.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let text = '';
      if (attrs.t === 's') text = strings[Number(v)] ?? '';
      else if (attrs.t === 'inlineStr') text = texts(c[2] ?? '');
      else if (attrs.t === 'b') text = v === '1' ? 'ja' : 'nein';
      else if (v !== undefined) text = attrs.t !== 'str' && attrs.t !== 'e' && dateStyles.has(Number(attrs.s)) ? serialDate(Number(v)) : decode(v);
      while (row.length < col) row.push('');
      row[col] = text;
    }
    rows.push(row);
  }
  return rows;
}

/** Rows as semicolon CSV (RFC 4180 quoting), the form the import API takes. */
export const toCsv = (rows: string[][]) => rows.map((r) => r.map((c) => (/[;"\r\n]|^\s|\s$/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(';')).join('\r\n');

const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e.toLowerCase() as 'amp'] ?? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))));
/** All <t> runs of a shared or inline string (rich text has several). */
const texts = (xml: string) => [...xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decode(m[1]!)).join('');
const colIndex = (ref: string) => {
  const letters = ref.match(/^[A-Z]+/)?.[0];
  return letters ? [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : null;
};

/** Indexes of cell styles (cellXfs) whose number format is a date. */
function dateStyleIndexes(styles: string) {
  const custom = new Map([...styles.matchAll(/<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)].map((m) => [Number(m[1]), decode(m[2]!)]));
  const isDate = (id: number) => (id >= 14 && id <= 22) || (id >= 45 && id <= 47) || /[dmy]/i.test((custom.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''));
  const xfs = styles.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] ?? '';
  const out = new Set<number>();
  [...xfs.matchAll(/<xf\b([^>]*)/g)].forEach((m, i) => { if (isDate(Number(m[1]!.match(/numFmtId="(\d+)"/)?.[1] ?? 0))) out.add(i); });
  return out;
}

/** Excel serial day (1900 system) → "YYYY-MM-DD" or "YYYY-MM-DD HH:MM". */
function serialDate(n: number) {
  const ms = Math.round((n - 25569) * 86400) * 1000;
  const iso = new Date(ms).toISOString();
  return n % 1 ? `${iso.slice(0, 10)} ${iso.slice(11, 16)}` : iso.slice(0, 10);
}

/** The text files of a ZIP archive (stored or deflated entries), by name. */
async function unzip(b: Uint8Array) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Das ist keine XLSX-Datei.');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map<string, string>();
  for (let k = 0; k < count; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Die XLSX-Datei ist beschädigt.');
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
    if (!name.endsWith('.xml')) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = b.slice(start, start + size);
    if (method === 0) out.set(name, new TextDecoder().decode(data));
    else if (method === 8) out.set(name, await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text());
  }
  return out;
}
