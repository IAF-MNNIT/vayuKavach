// Survey and report records for the portal: road and firing only. Mental-health responses have no view, no export
// and no route here, for anyone: people were promised that only group results are ever shown.
const store = require('../store');
const { SCHEMAS } = require('./statistics');
const { fail } = require('../http');

const T = (key, label, type = 'text', width) => ({ key, label, type, width });
const OTHER = q => (q.type === 'multi' || q.allowOther ? [T(q.id + '_other', (q.number ? `Q${q.number} ` : '') + 'Other', 'text', 24)] : []);
// one column per question, in the order of the form
function surveyColumns(schema) {
  const cols = [T('id', 'ID', 'text', 26), T('timestamp', 'Answered at', 'text', 22)];
  for (const s of schema.sections) for (const q of s.questions) {
    if (q.type === 'likertGroup') q.items.forEach(i => cols.push(T(i.id, `${i.number ? 'Q' + i.number + ' ' : ''}${i.text}`, 'int')));
    else cols.push(T(q.id, (q.number ? `Q${q.number} ` : '') + q.text, q.type === 'likert' ? 'int' : 'text', 26), ...OTHER(q));
  }
  return cols;
}
const REPORT_HEAD = [T('id', 'ID', 'text', 26), T('incidentAt', 'Happened at', 'text', 22), T('reportedAt', 'Reported at', 'text', 22)];
const REPORT_TAIL = [T('casualties', 'Casualties', 'int'), T('description', 'Description', 'text', 70), T('anonymous', 'Anonymous'), T('witnessName', 'Reported by', 'text', 24)];
const KINDS = {
  surveys: { label: 'Road safety surveys', module: 'road', timeField: 'timestamp', search: ['id', 'q20', 'q18_other', 'q19_other', 'rank', 'command'], columns: surveyColumns(SCHEMAS.road) },
  accidents: {
    label: 'Road accident reports', module: 'road', timeField: 'incidentAt', search: ['id', 'location', 'landmark', 'description', 'witnessName', 'severity'],
    columns: REPORT_HEAD.concat([T('location', 'Location', 'text', 28), T('landmark', 'Landmark', 'text', 24), T('severity', 'Severity'), T('vehicleType', 'Vehicle'), T('vehicleCategory', 'Vehicle category'), T('weather', 'Weather'), T('roadCondition', 'Road condition')], REPORT_TAIL),
  },
  firingSurveys: { label: 'Weapon safety surveys', module: 'firing', timeField: 'timestamp', search: ['id', 'comments', 'rankCat', 'weapon'], columns: surveyColumns(SCHEMAS.firing) },
  firingReports: {
    label: 'Inadvertent firing reports', module: 'firing', timeField: 'incidentAt', search: ['id', 'place', 'description', 'witnessName', 'severity', 'weaponType'],
    columns: REPORT_HEAD.concat([T('place', 'Place', 'text', 24)], SCHEMAS.firing.report.fields.map(f => T(f.id, f.label.replace(/\?$/, ''), 'text', 24)), [T('rounds', 'Rounds', 'int')], REPORT_TAIL),
  },
};
const of = kind => { if (!Object.prototype.hasOwnProperty.call(KINDS, kind)) throw fail(404, 'NOT_FOUND', 'Not found'); return KINDS[kind]; };

// never the reporter's service number; of a photo only where it is
function clean(r) {
  const o = Object.assign({}, r); delete o.serviceId;
  o.photo = r.photo && r.photo.serverPath ? r.photo.serverPath.replace('/uploads/', '') : null;
  return o;
}
async function list(kind, filter, page, pageSize) {
  const k = of(kind);
  const r = await store.page(kind, Object.assign({ fields: k.search, timeField: k.timeField, page, pageSize }, filter));
  return { total: r.total, items: r.items.map(clean) };
}
const yesNo = v => (v === true ? 'Yes' : v === false ? 'No' : v);
async function* rows(kind, filter) {
  const k = of(kind);
  for await (const r of store.each(kind, Object.assign({ fields: k.search, timeField: k.timeField }, filter))) { const c = clean(r); yield k.columns.map(x => (Array.isArray(c[x.key]) ? c[x.key].join('; ') : yesNo(c[x.key]))); }
}
const table = (kind, filter) => ({ title: of(kind).label, columns: of(kind).columns, rows: rows(kind, filter) });
const describe = () => Object.entries(KINDS).map(([id, k]) => ({ id, label: k.label, module: k.module, timeField: k.timeField, columns: k.columns.map(c => ({ key: c.key, label: c.label, type: c.type })) }));

module.exports = { KINDS, of, list, table, describe };
