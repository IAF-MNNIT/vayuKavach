// Plain-language view of the analytics findings.
// The engines (JS on the phone, Java on the server, kept in exact parity) write each finding together with its
// statistical working: test names, p-values, confidence intervals and an "evidence" line, so that analysts can
// check it. People using the app need the finding itself, so the app shows it without that working. The engines
// and the API are unchanged. Every function here is pure and idempotent (tests/plain-text.test.mjs).

// findings that describe only the statistics themselves, not the people or the incidents
const TECHNICAL = { 's-alpha': true };

// statistical notation: a bracket that contains any of these is working, not part of the finding. The patterns
// are narrow (e.g. "mean 4.2", not "mean") so that place names and other words reported by people are left alone.
const STAT = /\bCI\b|\bp\s*[=<>]|\bp = n\/a|ρ|χ²|Cramér|Kruskal|Rayleigh|Fisher|ε²|\bSD -?\d|\bmean -?\d|\bconsensus -?\d|frequency score|Spearman|Wilcoxon|McNemar|\bR\s*=|R²|\bz\s*=|α|\bH\s*=|\bEPDO\b|\bdf\s*=/;

// sentences that only report a statistic; the sentence around them already says what it means
const DROP = [/severity-weighted harm score/, /would occur with probability \d/, /^The relative risk is \d/, /^The circular mean time\b/, /^Circular mean time\b/, /^Patterns marked "significant"/];

const SIG = [
  [/\bis (?:highly|statistically) significant\b/g, 'is unlikely to be chance'],
  [/\bis marginally significant\b/g, 'may still be chance'],
  [/\bis not yet statistically significant\b/g, 'could still be chance'],
  [/\bis not testable yet\b/g, 'cannot be judged yet'],
  [/\bdoes not differ significantly\b/g, 'does not clearly differ'],
  [/\bdiffers significantly\b/g, 'clearly differs'],
  [/;? ?with this few reports, treat the test as indicative/g, '; with this few reports, this may still change'],
  [/ with an? (?:negligible|small|medium|large|unknown) effect\b/g, ''],
];

const WORDS = [
  [/\breceives the lowest mean\b/g, 'is rated lowest'],
  [/\bMedian risk index\b/g, 'Typical risk index'],
  [/\bthe median delay\b/g, 'the typical delay'],
  [/ and \d+% of severity-weighted harm\b/g, ''],
  [/,\s*lift -?\d+(\.\d+)?/g, ''], // "(4 respondents, lift 1.22)" keeps "(4 respondents)"
];

// split on sentence ends, but not on decimal points ("3.5") or inside numbers
function sentences(t) {
  const out = []; let cur = '';
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]; cur += ch;
    if ((ch === '.' || ch === '!' || ch === '?') && (i + 1 === t.length || t[i + 1] === ' ')) { out.push(cur.trim()); cur = ''; }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function stripBrackets(t) {
  let s = t.replace(/,\s*95% CI [^)\]]*/g, ''); // "(62%, 95% CI 31%–86%)" keeps "(62%)"
  // innermost brackets first; a bracket of statistics, or a bare "(4.20/5)" score, is removed with its leading space
  for (let k = 0; k < 3; k++) {
    s = s.replace(/\s*([([])([^()[\]]*)([)\]])/g, (m, o, inner) => (STAT.test(inner) || /^\s*-?\d+(\.\d+)?\s*\/\s*\d+\s*$/.test(inner)) ? '' : m);
  }
  return s;
}

function tidy(t) {
  return t.replace(/\s{2,}/g, ' ').replace(/\s+([.,;:])/g, '$1').replace(/[;,]\./g, '.').trim();
}

export function plainText(body) {
  if (typeof body !== 'string' || !body) return '';
  let s = body;
  for (const [re, to] of SIG) s = s.replace(re, to);
  for (const [re, to] of WORDS) s = s.replace(re, to);
  s = stripBrackets(s);
  s = sentences(s).filter(x => !DROP.some(re => re.test(x))).join(' ');
  return tidy(s);
}

const baseId = id => String(id || '').replace(/^(mental|firing)-/, '');

export function plainInsight(ins) {
  if (ins.plain) return ins; // already simplified
  const id = baseId(ins.id);
  let title = plainText(ins.title), body = plainText(ins.body);
  if (id === 's-sample') {
    const m = /based on (\d+) responses/.exec(ins.body || '');
    title = 'Few responses so far';
    body = (m ? 'These results come from ' + m[1] + ' responses, so' : 'There are few responses, so') + ' they can still change as more people take part. Treat them as a first indication.';
  } else if (id === 's-attr') {
    const human = /^Personnel blame driver behaviour/.test(ins.title || '');
    const rest = sentences(body).filter(x => !/attribution index/i.test(x)).join(' ');
    body = tidy((human ? 'On average, personnel rate driver behaviour as a bigger cause of accidents than road and weather conditions.'
      : 'On average, personnel rate road and weather conditions as a bigger cause of accidents than driver behaviour.') + ' ' + rest.replace(/^The difference\b/, 'This difference'));
  }
  return Object.assign({}, ins, { title, body, evidence: '', plain: true });
}

// one list for display: technical findings out, duplicates (the overview merges two lists) out, text simplified
export function plainInsights(list) {
  const seen = {};
  return (list || []).filter(i => {
    if (!i || seen[i.id] || TECHNICAL[baseId(i.id)]) return false;
    seen[i.id] = true; return true;
  }).map(plainInsight);
}

// what a plain finding must never contain (used by the test, and handy when writing new templates)
export const STAT_TOKENS = /\bCI\b|\bp\s*[=<>]|p = n\/a|ρ|χ²|Cramér|Kruskal|Wallis|Rayleigh|Fisher|ε²|\bSD\b|Spearman|Wilcoxon|McNemar|\bR\s*=|R²|\bz\s*=|α|\bH\s*=|EPDO|consensus \d|\bmean \d|\(\d+(\.\d+)?\/5\)|(?:statistically|highly|marginally) significant|significantly|[Cc]ircular mean|severity-weighted harm score|probability \d|attribution index|Normalised|\blift \d/;
