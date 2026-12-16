import { analyzeSurveys } from './survey';
import { analyzeAccidents } from './accident';

export const ENGINE_VERSION = '2.0.0';

// filters: { rankGroup: 'all'|'Officers'|'Airmen', command: 'all'|'WAC'..., days: 0|30|90, now }
export function analyze(surveys, accidents, filters) {
  const f = filters || {};
  const now = f.now || Date.now();
  const opts = { rankGroup: f.rankGroup || 'all', command: f.command || 'all', days: f.days || 0, now };
  return {
    engine: 'js', version: ENGINE_VERSION, generatedAt: new Date(now).toISOString(), filters: opts,
    survey: analyzeSurveys(surveys || [], opts), accident: analyzeAccidents(accidents || [], { days: f.days || 0, now }),
  };
}
