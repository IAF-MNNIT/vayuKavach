// Valid test records of all five kinds, as the app's forms make them.
const path = require('path');
const DATA = path.join(__dirname, '..', 'backend-node', 'data');
const road = require(DATA + '/surveySchema.json'), mental = require(DATA + '/mentalSchema.json'), firing = require(DATA + '/firingSchema.json');
const RUN = Date.now().toString(36); let n = 0;
const id = p => `${p}-${RUN}-${String(++n).padStart(5, '0')}`;
const iso = (msAgo = 3600000) => new Date(Date.now() - msAgo).toISOString();
const JPEG = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0, 16, 0x4A, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xFF, 0xD9]);
function survey(schema, prefix, extra) {
  const r = { id: id(prefix), timestamp: iso(), source: 'app' };
  schema.sections.forEach(s => s.questions.forEach(q => {
    // vary the answers, but never pick "Other" (it needs a description)
    if (q.type === 'single' || q.type === 'select') { const o = q.options.filter(x => !/^other/i.test(x)); r[q.id] = o[n % o.length]; }
    else if (q.type === 'likertGroup') q.items.forEach((it, i) => { r[it.id] = 1 + ((n + i) % 5); });
    else if (q.type === 'likert') r[q.id] = 1 + (n % 5);
    else if (q.type === 'multi') r[q.id] = [q.options[0]];
    else if (q.type === 'text' && q.required) r[q.id] = 'Comment ' + n;
  }));
  return Object.assign(r, extra);
}
const accident = extra => Object.assign({ id: id('ACC'), incidentAt: iso(7200000), reportedAt: iso(), anonymous: true, location: 'Main Gate', landmark: '', vehicleType: 'Civilian', vehicleCategory: 'Two-wheeler', severity: 'Minor', weather: 'Clear', roadCondition: 'Good / Dry', casualties: 0, description: 'Two-wheeler skidded near the gate.', source: 'app' }, extra);
function firingReport(extra) {
  const r = { id: id('IFR'), incidentAt: iso(7200000), reportedAt: iso(), anonymous: false, witnessName: 'Cpl Test', serviceId: 'SVC123', place: 'Bay 2', rounds: 1, casualties: 0, description: 'Round discharged during unloading at the bay.', source: 'app' };
  firing.report.fields.forEach(f => { r[f.id] = f.options[0]; });
  return Object.assign(r, extra);
}
const photo = () => ({ uri: 'file://p.jpg', base64: JPEG.toString('base64'), mime: 'image/jpeg' });
const MAKERS = { surveys: e => survey(road, 'SRV', e), accidents: accident, firingSurveys: e => survey(firing, 'WHS', e), firingReports: firingReport, mentalSurveys: e => survey(mental, 'MHS', e) };
module.exports = { MAKERS, JPEG, photo, schemas: { road, mental, firing } };
