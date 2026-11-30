import { analyzeSurveys } from './survey';
import { analyzeAccidents } from './accident';
import { surveyInsights, accidentInsights, crossInsights } from './insights';

export const ENGINE_VERSION = '1.0.0';

// filters: { rankGroup: 'all'|'Officers'|'Airmen', command: 'all'|'WAC'..., days: 0|30|90, now }
export function analyze(surveys, accidents, filters) {
  const f = filters || {};
  const now = f.now || Date.now();
  const opts = { rankGroup: f.rankGroup || 'all', command: f.command || 'all', days: f.days || 0, now };
  const s = analyzeSurveys(surveys || [], opts);
  const a = analyzeAccidents(accidents || [], { days: f.days || 0, now });
  const si = surveyInsights(s), ai = accidentInsights(a), xi = crossInsights(s, a);
  const all = xi.concat(si, ai).sort((x, y) => y.priority - x.priority || (x.id < y.id ? -1 : 1));
  return {
    engine: 'js', version: ENGINE_VERSION, generatedAt: new Date(now).toISOString(), filters: opts,
    survey: s, accident: a,
    insights: { survey: si, accident: ai, cross: xi, top: all.slice(0, 6) },
  };
}
