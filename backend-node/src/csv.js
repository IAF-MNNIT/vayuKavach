// CSV files that are safe to open in a spreadsheet: a cell that starts like a formula is stored as text.
function cell(v) {
  if (v === null || v === undefined) return '';
  let s = Array.isArray(v) ? v.join('; ') : (typeof v === 'object' ? JSON.stringify(v) : String(v));
  if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheets from executing formulas
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
const line = cells => cells.map(cell).join(',');
// the byte-order mark makes Excel read the file as UTF-8
const BOM = '﻿';

module.exports = { cell, line, BOM };
