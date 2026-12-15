// The charts of the statistics pages, drawn with plain HTML so they reflow on any screen and can be read by keyboard and
// screen reader. They only draw what the statistics engine computed; no figure is calculated here beyond a bar's length.
//
//  - one colour per chart (the module's); red only for critical outcomes, which are always named as well
//  - every mark shows its details on hover and on keyboard focus, and every chart has a table with the same numbers
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { Card, IconButton } from './ui.jsx';
import { num, pct } from '../lib/format.js';

export const MODULE_COLOR = { road: '#1D4ED8', mental: '#0F766E', firing: '#4D5B23' };
// from low to high, for the bands of a score
export const RAMP = { road: ['#93A8F8', '#4F6FE6', '#00308F'], mental: ['#5FBFB3', '#12897F', '#0B4F4A'], firing: ['#A3B06B', '#6E7F35', '#3A4519'] };
const INSIDE = '#1D4ED8', OUTSIDE = '#C2410C';
const sum = a => a.reduce((x, y) => x + y, 0);

// ---------- details of the mark under the pointer ----------
// content: { value, label, lines: [text], parts: [[answer, count]] }
const TipContext = createContext(() => {});
export function TipLayer({ children }) {
  const [tip, setTip] = useState(null), box = useRef(null);
  useLayoutEffect(() => {
    if (!tip) return;
    const el = box.current, w = el.offsetWidth, h = el.offsetHeight, room = document.documentElement.clientWidth;
    const x = Math.max(8, tip.x + 14 + w > room - 8 ? tip.x - w - 14 : tip.x + 14), y = tip.y - h - 14 < 8 ? tip.y + 20 : tip.y - h - 14;
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }, [tip]);
  useEffect(() => {
    if (!tip) return undefined;
    const hide = e => { if (e.type !== 'keydown' || e.key === 'Escape') setTip(null); };
    window.addEventListener('scroll', hide, true); document.addEventListener('keydown', hide);
    return () => { window.removeEventListener('scroll', hide, true); document.removeEventListener('keydown', hide); };
  }, [tip]);
  const c = tip && tip.content, all = c && c.parts ? sum(c.parts.map(p => p[1])) : 0;
  return (
    <TipContext.Provider value={setTip}>
      {children}
      {c ? (
        <div className="tip" ref={box} aria-hidden="true">
          <strong>{c.value}</strong><span>{c.label}</span>
          {(c.lines || []).filter(Boolean).map(l => <small key={l}>{l}</small>)}
          {c.parts ? <table><tbody>{c.parts.map(([l, n]) => <tr key={l}><th>{l}</th><td>{num(n)}</td><td>{pct(all ? n / all : 0)}</td></tr>)}</tbody></table> : null}
        </div>
      ) : null}
    </TipContext.Provider>
  );
}
const spoken = c => [`${c.label}: ${c.value}`].concat((c.lines || []).filter(Boolean), c.parts ? [c.parts.map(([l, n]) => `${l} ${n}`).join(', ')] : []).join('. ');
function mark(show, content) {
  const beside = e => { const r = e.currentTarget.getBoundingClientRect(); show({ x: r.left + Math.min(r.width / 2, 220), y: r.top + 4, content }); };
  const follow = e => show({ x: e.clientX, y: e.clientY, content });
  return { tabIndex: 0, role: 'img', 'aria-label': spoken(content), onPointerEnter: follow, onPointerMove: follow, onPointerLeave: () => show(null), onFocus: beside, onBlur: () => show(null) };
}

// ---------- the card around a chart ----------
export function DataTable({ head, rows }) {
  return (
    <div className="data-wrap" tabIndex={0} role="group" aria-label="Table">
      <table className="data">
        <thead><tr>{head.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => (j ? <td key={j}>{typeof c === 'number' ? num(c) : c}</td> : <th key={j} scope="row">{c}</th>))}</tr>)}</tbody>
      </table>
    </div>
  );
}
export function ChartCard({ title, sub, note, table, children, wide }) {
  const [asTable, setAsTable] = useState(false), [info, setInfo] = useState(false);
  return (
    <Card className={`chart ${wide ? 'is-wide' : ''}`}>
      <div className="card-head">
        <div><h3>{title}</h3>{sub ? <p>{sub}</p> : null}</div>
        <div className="chart-tools">
          {note ? <IconButton icon="info-outline" label="About this chart" aria-pressed={info} onClick={() => setInfo(!info)} /> : null}
          {table ? <IconButton icon={asTable ? 'bar-chart' : 'table-chart'} label={asTable ? 'Show as chart' : 'Show as table'} aria-pressed={asTable} onClick={() => setAsTable(!asTable)} /> : null}
        </div>
      </div>
      {info ? <p className="chart-note">{note}</p> : null}
      {asTable ? <DataTable {...table} /> : children}
    </Card>
  );
}

// ---------- charts ----------
// Shares, most important first. items: [{ key, label, value (0-1), count, alert, tip: { lines, parts } }]
export function Bars({ items, color, limit = 8, label }) {
  const show = useContext(TipContext), [all, setAll] = useState(false);
  const list = all ? items : items.slice(0, limit), max = Math.max(1e-9, ...items.map(i => i.value || 0));
  return (
    <>
      <div className="bars" role="group" aria-label={label} style={{ '--bar': color }}>
        {list.map(i => (
          <div key={i.key} className={`bar-row ${i.alert ? 'is-alert' : ''}`} {...mark(show, { value: pct(i.value), label: i.label, ...i.tip })}>
            <span className="bar-label">{i.label}</span>
            <span className="bar-line">
              <span className="bar" style={{ '--v': (i.value || 0) / max }} />
              <span className="bar-value">{pct(i.value)}{i.count !== undefined ? <small>{num(i.count)}</small> : null}</span>
            </span>
          </div>
        ))}
      </div>
      {items.length > limit ? <button type="button" className="more" onClick={() => setAll(!all)}><Icon name={all ? 'expand-less' : 'expand-more'} size={18} />{all ? 'Show fewer' : `Show all ${items.length}`}</button> : null}
    </>
  );
}

// Counts over hours, weekdays or months. `names`: what the details call each column; `every`: label every n-th column
export function Columns({ values, labels, names = labels, unit, color, height = 132, every = 1, label }) {
  const show = useContext(TipContext), max = Math.max(1, ...values), total = sum(values), many = values.length > 12;
  return (
    <div className={`columns ${many ? 'is-dense' : ''}`} role="group" aria-label={label} style={{ '--bar': color }}>
      {values.map((v, i) => (
        <div key={i} className="column" {...mark(show, { value: `${num(v)} ${v === 1 ? unit : unit + 's'}`, label: names[i], lines: [total ? `${pct(v / total)} of all ${num(total)}` : null] })}>
          <span className="column-plot" style={{ height }}>
            {!many || (v === max && v > 0) ? <span className={`column-value ${v ? '' : 'is-zero'}`}>{num(v)}</span> : null}
            <span className="column-bar" style={{ '--v': v / max }} />
          </span>
          <span className="column-label">{i % every === 0 ? labels[i] : ' '}</span>
        </div>
      ))}
    </div>
  );
}

// The same habit in two places. rows: [{ key, label, inside, outside, tip }]
export function InsideOutside({ rows, label }) {
  const show = useContext(TipContext);
  return (
    <div className="pairs" role="group" aria-label={label}>
      <div className="legend"><span><i className="dot is-in" style={{ background: INSIDE }} />Inside campus</span><span><i className="dot is-out" style={{ background: OUTSIDE }} />Outside campus</span></div>
      {rows.map(r => {
        const lo = Math.min(r.inside, r.outside), hi = Math.max(r.inside, r.outside);
        return (
          <div key={r.key} className="pair-row" {...mark(show, { value: `${pct(r.inside)} inside, ${pct(r.outside)} outside`, label: r.label, ...r.tip })}>
            <span className="bar-label">{r.label}</span>
            <span className="pair-track">
              <span className="pair-line" style={{ left: lo * 100 + '%', width: (hi - lo) * 100 + '%' }} />
              <span className="dot is-in" style={{ left: r.inside * 100 + '%', background: INSIDE }} />
              <span className="dot is-out" style={{ left: r.outside * 100 + '%', background: OUTSIDE }} />
            </span>
            <span className="pair-values"><span>{pct(r.inside)}</span><Icon name={r.outside < r.inside ? 'trending-down' : r.outside > r.inside ? 'trending-up' : 'trending-flat'} size={16} /><span>{pct(r.outside)}</span></span>
          </div>
        );
      })}
      <div className="pair-axis" aria-hidden="true"><span>0%</span><span>50%</span><span>100%</span></div>
    </div>
  );
}

// People in bands from low to high. parts: [{ label, range, count }]
export function Bands({ parts, colors, label }) {
  const show = useContext(TipContext), total = sum(parts.map(p => p.count));
  const share = p => (total ? p.count / total : 0);
  return (
    <div role="group" aria-label={label}>
      <div className="bands">
        {parts.map((p, i) => (p.count ? <span key={p.label} style={{ flexGrow: p.count, background: colors[i] }} {...mark(show, { value: pct(share(p)), label: p.label, lines: [p.range, `${num(p.count)} of ${num(total)} people`] })} /> : null))}
      </div>
      <ul className="band-list">
        {parts.map((p, i) => <li key={p.label}><i style={{ background: colors[i] }} /><span>{p.label}<small>{p.range}</small></span><strong>{pct(share(p))}</strong><small>{num(p.count)}</small></li>)}
      </ul>
    </div>
  );
}
