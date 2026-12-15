// How numbers, times and names appear in the portal.
import { showMobile, COMMAND_NAMES } from '@app/store/authCore';

const whole = new Intl.NumberFormat('en-IN');
export const num = v => (typeof v === 'number' && Number.isFinite(v) ? whole.format(v) : '–');
export const pct = v => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) + '%' : '–');
// a 0-100 score to one decimal, rounded down, so that 49.96 never looks as if it had reached the limit of 50
export const score = v => (typeof v === 'number' && Number.isFinite(v) ? (Math.floor(v * 10 + 1e-9) / 10).toFixed(1) : '–');
export const plural = (n, one, many = one + 's') => `${num(n)} ${n === 1 ? one : many}`;

// times in India, wherever the computer thinks it is: the phones and the statistics count in Indian time too
const TZ = 'Asia/Kolkata';
const DAY = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric' });
const TIME = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
const SECONDS = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const valid = v => { const t = v ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : null; };
export const day = v => { const t = valid(v); return t === null ? '–' : DAY.format(t); };
export const time = v => { const t = valid(v); return t === null ? '–' : TIME.format(t); };
export const dateTime = v => { const t = valid(v); return t === null ? '–' : `${DAY.format(t)}, ${TIME.format(t)}`; };
export const exactTime = v => { const t = valid(v); return t === null ? '–' : `${DAY.format(t)}, ${SECONDS.format(t)}`; };
// '2026-12-15' (from a date field) as the first moment of that day in India; `add` days later for an exclusive end
export const dayStart = (d, add = 0) => (/^\d{4}-\d\d-\d\d$/.test(d || '') ? new Date(Date.parse(d + 'T00:00:00+05:30') + add * 86400000).toISOString() : '');
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(Date.now());

export const mobile = m => (m ? showMobile(m) : 'No number');
export const withMobiles = text => String(text).replace(/\+91\d{10}/g, m => showMobile(m)); // numbers inside a longer text
export const command = c => (c ? (COMMAND_NAMES[c] ? `${COMMAND_NAMES[c]} (${c})` : c) : '–');
export const person = p => [p.rank, p.name].filter(Boolean).join(' ') || 'Unnamed';
export const duration = s => (s % 3600 === 0 ? plural(s / 3600, 'hour') : s % 60 === 0 ? plural(s / 60, 'minute') : plural(s, 'second'));
