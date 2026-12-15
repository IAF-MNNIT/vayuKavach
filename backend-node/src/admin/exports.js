// Sends tables as a downloadable file. CSV is written row by row, so even a very long log needs little memory;
// Excel files are built in memory and therefore limited in size.
const csv = require('../csv');
const xlsx = require('./xlsx');
const { fail } = require('../http');

const FORMATS = { csv: 'text/csv; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', json: 'application/json; charset=utf-8' };
const MAX_XLSX_ROWS = 50000;
function parseFormat(v, allowed = ['csv', 'xlsx']) {
  const f = v === undefined ? allowed[0] : v;
  if (allowed.indexOf(f) < 0) throw fail(400, 'BAD_FORMAT', 'format must be ' + allowed.join(' or '));
  return f;
}
function start(res, name, format) {
  res.setHeader('Content-Type', FORMATS[format]);
  res.setHeader('Content-Disposition', `attachment; filename="vayu-kavach-${name}-${new Date().toISOString().slice(0, 10)}.${format}"`);
}
const write = (res, text) => (res.write(text) ? null : new Promise((ok, no) => { res.once('drain', ok); res.once('close', () => no(new Error('download cancelled'))); }));

// tables: [{ title, columns: [{ label, type }], rows: array or async iterable of arrays }]
async function send(res, { name, format, tables }) {
  if (format === 'xlsx') {
    const full = []; let n = 0;
    for (const t of tables) {
      const rows = [];
      for await (const r of t.rows) { if (++n > MAX_XLSX_ROWS) throw fail(413, 'TOO_MANY_ROWS', `An Excel file can hold at most ${MAX_XLSX_ROWS} rows here. Choose CSV or a smaller selection.`); rows.push(r); }
      full.push({ title: t.title, columns: t.columns, rows });
    }
    const file = xlsx.workbook(full);
    start(res, name, format);
    return res.end(file);
  }
  start(res, name, format);
  await write(res, csv.BOM);
  for (let i = 0; i < tables.length; i++) {
    const t = tables[i];
    // several tables in one file: each starts with its title, and an empty line comes before the next one
    if (tables.length > 1) await write(res, (i ? '\r\n' : '') + csv.line([t.title]) + '\r\n');
    await write(res, csv.line(t.columns.map(c => c.label)) + '\r\n');
    for await (const r of t.rows) await write(res, csv.line(r.map((v, x) => (typeof v === 'number' ? round(v, t.columns[x].type) : v))) + '\r\n');
  }
  res.end();
}
// percentages as 46.7 (the column title says %), other figures to at most four decimals
const round = (v, type) => (!isFinite(v) ? '' : type === 'pct' ? Math.round(v * 1000) / 10 : Math.round(v * 10000) / 10000);

module.exports = { send, start, parseFormat, FORMATS };
