// Rule-based (dictionary) text analytics: no AI/ML. Mirrored in Java: TextAnalytics.java
export const THEMES = [
  { theme: 'Distraction / mobile phone', keys: ['phone', 'mobile', 'call', 'text', 'distract', 'navigation', 'whatsapp', 'earphone'] },
  { theme: 'Speeding', keys: ['speed', 'fast', 'overspeed', 'racing', 'race'] },
  { theme: 'Alcohol', keys: ['alcohol', 'drunk', 'drink', 'liquor', 'intoxicat'] },
  { theme: 'Fatigue / night driving', keys: ['tired', 'sleep', 'fatigue', 'drowsy', 'exhaust', 'night'] },
  { theme: 'Road infrastructure', keys: ['pothole', 'road', 'bend', 'narrow', 'construction', 'divider', 'signage', 'sign', 'light', 'dark', 'unlit', 'speedbreaker', 'breaker'] },
  { theme: 'Stray animals', keys: ['cattle', 'cow', 'dog', 'animal', 'stray', 'buffalo'] },
  { theme: 'Weak enforcement', keys: ['police', 'enforcement', 'challan', 'fine', 'penalt', 'checking'] },
  { theme: 'Weather / visibility', keys: ['fog', 'rain', 'dust', 'visib', 'wet', 'mist', 'smog'] },
  { theme: 'Vehicle condition', keys: ['brake', 'tyre', 'tire', 'maintenance', 'headlight', 'servic'] },
  { theme: 'Pedestrians', keys: ['pedestrian', 'crossing', 'footpath', 'walker'] },
  { theme: 'Helmet / seat-belt', keys: ['helmet', 'belt', 'seatbelt'] },
  { theme: 'Overtaking / lane discipline', keys: ['overtak', 'lane', 'wrong', 'cutting', 'zigzag'] },
  { theme: 'Heavy vehicles', keys: ['truck', 'bus', 'heavy', 'tractor', 'dumper'] },
  { theme: 'Time pressure / leave travel', keys: ['hurry', 'late', 'rush', 'leave', 'deadline', 'pressure'] },
  { theme: 'Inexperience / training', keys: ['training', 'skill', 'learner', 'inexperien', 'licence', 'license', 'young'] },
];

export const STOPWORDS = ['the', 'and', 'for', 'are', 'that', 'this', 'with', 'from', 'have', 'has', 'was', 'were', 'they', 'their', 'there', 'which', 'what', 'when', 'while', 'will', 'would', 'should', 'could', 'into', 'also', 'more', 'most', 'very', 'many', 'much', 'some', 'such', 'than', 'then', 'them', 'these', 'those', 'being', 'been', 'because', 'about', 'other', 'only', 'even', 'like', 'just', 'over', 'outside', 'inside', 'campus', 'accident', 'accidents', 'road', 'roads', 'increasing', 'increase', 'people', 'reason', 'reasons', 'driving', 'drivers', 'driver', 'vehicle', 'vehicles', 'does', 'make', 'lack', 'not', 'any'];

export function tokens(t) {
  const out = []; const parts = String(t || '').toLowerCase().split(/[^a-z]+/);
  for (const p of parts) if (p.length >= 3) out.push(p);
  return out;
}

export function extractThemes(texts) {
  const n = texts.length;
  const res = THEMES.map(th => {
    let count = 0; const examples = [];
    for (const t of texts) {
      const tk = tokens(t);
      const hit = tk.some(w => th.keys.some(k => w.indexOf(k) === 0));
      if (hit) { count++; if (examples.length < 2) examples.push(t); }
    }
    return { theme: th.theme, count, pct: n ? count / n : 0, examples };
  }).filter(x => x.count > 0);
  res.sort((a, b) => b.count - a.count || (a.theme < b.theme ? -1 : 1));
  return res;
}

// document frequency of content words
export function topTerms(texts, k) {
  const df = {};
  for (const t of texts) {
    const seen = {};
    for (const w of tokens(t)) { if (w.length < 4 || STOPWORDS.indexOf(w) >= 0 || seen[w]) continue; seen[w] = true; df[w] = (df[w] || 0) + 1; }
  }
  const arr = Object.keys(df).map(w => ({ term: w, count: df[w] }));
  arr.sort((a, b) => b.count - a.count || (a.term < b.term ? -1 : 1));
  return arr.slice(0, k);
}
