// Server-side validation driven by the same surveySchema.json the app renders.
const schema = require('../data/surveySchema.json');

const likert = v => Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 5;

function validateSurvey(r) {
  const e = [];
  if (!r || typeof r !== 'object') return ['Body must be a JSON object'];
  if (!r.id) e.push('id is required');
  for (const sec of schema.sections) for (const q of sec.questions) {
    if (q.type === 'likertGroup') {
      for (const it of q.items) {
        const v = r[it.id];
        if ((it.required || v !== undefined && v !== null) && !likert(v)) e.push(`${it.number} must be 1-5`);
      }
    } else if (q.type === 'likert') {
      if (!likert(r[q.id])) e.push(`Q${q.number} must be 1-5`);
    } else if (q.type === 'multi') {
      const a = r[q.id];
      if (!Array.isArray(a) || a.length === 0) e.push(`Q${q.number}: select at least one`);
      else if (a.length > q.maxSelect) e.push(`Q${q.number}: select up to ${q.maxSelect}`);
      else if (a.some(x => q.options.indexOf(x) < 0)) e.push(`Q${q.number}: unknown option`);
      else if (a.indexOf('Other') >= 0 && !String(r[q.id + '_other'] || '').trim()) e.push(`Q${q.number}: describe "Other"`);
    } else if (q.type === 'single' || q.type === 'select') {
      if (q.required && q.options.indexOf(r[q.id]) < 0) e.push(`${q.number ? 'Q' + q.number : q.text}: invalid option`);
      if (q.allowOther && r[q.id] === 'Other' && !String(r[q.id + '_other'] || '').trim()) e.push(`Q${q.number}: describe "Other"`);
    } else if (q.type === 'text') {
      if (q.required && !String(r[q.id] || '').trim()) e.push(`Q${q.number} is required`);
    }
  }
  return e;
}

const ACC = {
  vehicleType: ['IAF Vehicle', 'Civilian', 'Both'],
  severity: ['Minor', 'Moderate Injury', 'Critical'],
  weather: ['Clear', 'Rain', 'Fog / Mist', 'Dust / Haze'],
  roadCondition: ['Good / Dry', 'Wet / Slippery', 'Potholes / Damaged', 'Under Construction', 'Poorly Lit'],
};
function validateAccident(r) {
  const e = [];
  if (!r || typeof r !== 'object') return ['Body must be a JSON object'];
  if (!r.id) e.push('id is required');
  if (!isFinite(Date.parse(r.incidentAt))) e.push('incidentAt must be an ISO date');
  else if (Date.parse(r.incidentAt) > Date.now() + 5 * 60000) e.push('incidentAt cannot be in the future');
  if (!String(r.location || '').trim()) e.push('location is required');
  for (const k of Object.keys(ACC)) if (ACC[k].indexOf(r[k]) < 0) e.push(`${k} must be one of: ${ACC[k].join(', ')}`);
  if (!r.anonymous && !String(r.witnessName || '').trim()) e.push('witnessName is required unless reporting anonymously');
  if (String(r.description || '').trim().length < 10) e.push('description must be at least 10 characters');
  return e;
}

module.exports = { validateSurvey, validateAccident };
