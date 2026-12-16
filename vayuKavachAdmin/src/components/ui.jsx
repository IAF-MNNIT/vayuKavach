// The building blocks of every page, in the colours and shapes of the Vayu Kavach app (styles.css).
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { Link } from '../lib/router.jsx';
import { num } from '../lib/format.js';
import { download } from '../lib/api.js';

// the app's emblem
export const Emblem = ({ size = 40 }) => (
  <svg width={size} height={size} viewBox="262 236 500 560" aria-hidden="true">
    <path d="M512 250 C584 292 646 302 708 300 L708 518 C708 642 622 726 512 778 C402 726 316 642 316 518 L316 300 C378 302 440 292 512 250 Z" fill="#F4F8FF" />
    <path d="M512 352 L612 598 L512 546 L412 598 Z" fill="#00308F" />
    <path d="M512 600 L592 664 L512 640 L432 664 Z" fill="#38BDF8" />
  </svg>
);

// ---------- buttons ----------
export function Button({ kind = 'primary', icon, busy, children, className = '', type = 'button', disabled, ...rest }) {
  return (
    <button type={type} className={`btn btn-${kind} ${className}`} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <Icon name="autorenew" size={18} className="spin" /> : icon ? <Icon name={icon} size={18} /> : null}
      <span>{children}</span>
    </button>
  );
}
export const IconButton = ({ icon, label, className = '', ...rest }) => (
  <button type="button" className={`icon-btn ${className}`} title={label} {...rest}><Icon name={icon} size={20} label={label} /></button>
);
// one of a few choices (a filter, or the parts of a page)
export function Segmented({ label, options, value, onChange }) {
  const id = useId();
  return (
    <div className="part">
      <span id={id}>{label}</span>
      <div className="segmented" role="group" aria-labelledby={id}>
        {options.map(o => (
          <button key={String(o.value)} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
            {o.icon ? <Icon name={o.icon} size={18} /> : null}<span>{o.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- forms ----------
export function Field({ label, hint, error, children, className = '' }) {
  const id = useId(), about = [hint ? id + 'h' : null, error ? id + 'e' : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`field ${error ? 'has-error' : ''} ${className}`}>
      <label htmlFor={id}>{label}</label>
      {children({ id, 'aria-invalid': !!error || undefined, 'aria-describedby': about })}
      {hint ? <p className="hint" id={id + 'h'}>{hint}</p> : null}
      {error ? <p className="error" id={id + 'e'} role="alert"><Icon name="error-outline" size={16} />{error}</p> : null}
    </div>
  );
}
export const TextField = ({ label, hint, error, value, onChange, prefix, className, ...rest }) => (
  <Field {...{ label, hint, error, className }}>
    {a => (prefix
      ? <div className="with-prefix"><span aria-hidden="true">{prefix}</span><input {...a} {...rest} value={value} onChange={e => onChange(e.target.value)} /></div>
      : <input {...a} {...rest} value={value} onChange={e => onChange(e.target.value)} />)}
  </Field>
);
export const MobileField = props => <TextField label="Mobile number" prefix="+91" type="tel" inputMode="numeric" autoComplete="off" placeholder="98765 43210" {...props} />;
export function PasswordField({ label, hint, error, value, onChange, autoComplete, autoFocus }) {
  const [shown, setShown] = useState(false);
  return (
    <Field {...{ label, hint, error }}>
      {a => (
        <div className="with-button">
          <input {...a} type={shown ? 'text' : 'password'} value={value} onChange={e => onChange(e.target.value)} autoComplete={autoComplete} autoFocus={autoFocus} spellCheck="false" autoCapitalize="none" maxLength={200} />
          <IconButton icon={shown ? 'visibility-off' : 'visibility'} label={shown ? 'Hide password' : 'Show password'} aria-pressed={shown} onClick={() => setShown(!shown)} />
        </div>
      )}
    </Field>
  );
}
export const SelectField = ({ label, hint, error, value, onChange, options, className, ...rest }) => (
  <Field {...{ label, hint, error, className }}>
    {a => <select {...a} {...rest} value={value} onChange={e => onChange(e.target.value)}>{options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>}
  </Field>
);
export const TextArea = ({ label, hint, error, value, onChange, ...rest }) => (
  <Field {...{ label, hint, error }}>{a => <textarea {...a} rows={2} {...rest} value={value} onChange={e => onChange(e.target.value)} />}</Field>
);
export function Switch({ label, hint, checked, onChange, disabled, title }) {
  const id = useId();
  return (
    <label className={`switch ${disabled ? 'is-disabled' : ''}`} title={title}>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} aria-describedby={hint ? id : undefined} />
      <span className="track" aria-hidden="true" />
      <span className="switch-text"><span className="switch-label">{label}</span>{hint ? <span className="hint" id={id}>{hint}</span> : null}</span>
    </label>
  );
}
export function Search({ value, onChange, label, placeholder }) {
  return (
    <div className="search">
      <Icon name="search" size={20} />
      <input type="search" aria-label={label} placeholder={placeholder || label} value={value} maxLength={80} autoComplete="off" onChange={e => onChange(e.target.value)} />
    </div>
  );
}

// ---------- surfaces ----------
export const Card = ({ children, className = '', as: As = 'section', ...rest }) => <As className={`card ${className}`} {...rest}>{children}</As>;
// `tab`: what the browser's tab and history show instead of the title, for pages titled with a person's name
export function PageHead({ title, tab = title, sub, back, children }) {
  useEffect(() => { document.title = `${tab} · vayuKavachAdmin`; }, [tab]);
  return (
    <header className="page-head">
      <div>
        {back ? <Link to={back.to} className="back"><Icon name="arrow-back" size={18} />{back.label}</Link> : null}
        <h1>{title}</h1>
        {sub ? <p>{sub}</p> : null}
      </div>
      {children ? <div className="actions">{children}</div> : null}
    </header>
  );
}
export const CardHead = ({ title, sub, children }) => (
  <div className="card-head"><div><h2>{title}</h2>{sub ? <p>{sub}</p> : null}</div>{children ? <div className="actions">{children}</div> : null}</div>
);
const NOTICE_ICON = { info: 'info-outline', positive: 'check-circle-outline', warning: 'warning-amber', critical: 'error-outline' };
export const Notice = ({ tone = 'info', icon, title, children, role }) => (
  <div className={`notice tone-${tone}`} role={role}>
    <Icon name={icon || NOTICE_ICON[tone]} size={20} />
    <div>{title ? <strong>{title}</strong> : null}{children ? <div>{children}</div> : null}</div>
  </div>
);
export const Badge = ({ tone = 'info', icon, children }) => <span className={`badge tone-${tone}`}>{icon ? <Icon name={icon} size={14} /> : null}{children}</span>;
export const Empty = ({ icon = 'info-outline', title, children }) => (
  <div className="empty"><Icon name={icon} size={32} /><strong>{title}</strong>{children ? <p>{children}</p> : null}</div>
);
export const ErrorBox = ({ error, onRetry }) => (
  <div className="notice tone-critical" role="alert">
    <Icon name="error-outline" size={20} />
    <div><strong>{error.message}</strong></div>
    {onRetry && error.code !== 'FORBIDDEN' ? <Button kind="quiet" icon="refresh" onClick={onRetry}>Try again</Button> : null}
  </div>
);
export const Loading = ({ rows = 3 }) => <div className="loading" role="status" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <span key={i} />)}</div>;
// names and values
export const Facts = ({ items }) => (
  <dl className="facts">{items.filter(Boolean).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v === null || v === undefined || v === '' ? '–' : v}</dd></div>)}</dl>
);
export function Stat({ label, value, sub, icon, tone = 'primary', to }) {
  const inner = <><span className="stat-label">{label}{icon ? <span className={`stat-icon tone-${tone}`}><Icon name={icon} size={20} /></span> : null}</span><span className="stat-value">{typeof value === 'number' ? num(value) : value}</span>{sub ? <span className="stat-sub">{sub}</span> : null}</>;
  return to ? <Link to={to} className="stat">{inner}</Link> : <div className="stat">{inner}</div>;
}

// ---------- tables ----------
// On narrow screens every row becomes a small card, with the column names beside the values (styles.css).
// columns: [{ key, label, render(row), align, strong }]; `onRow` makes the whole row a shortcut for its first link
export function Table({ caption, columns, rows, rowKey = r => r.id, onRow, busy }) {
  return (
    <div className={`table-wrap ${busy ? 'is-busy' : ''}`} aria-busy={busy || undefined}>
      <table className="table">
        <caption className="sr-only">{caption}</caption>
        <thead><tr>{columns.map(c => <th key={c.key} scope="col" className={c.align === 'right' ? 'right' : undefined}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={rowKey(r)} className={onRow ? 'is-link' : undefined} onClick={onRow ? e => { if (!e.target.closest('a,button,input')) onRow(r); } : undefined}>
              {columns.map(c => <td key={c.key} data-label={c.label} className={`${c.align === 'right' ? 'right' : ''} ${c.strong ? 'strong' : ''}`}><div>{c.render ? c.render(r) : r[c.key] ?? '–'}</div></td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Pager({ page, pageSize, total, onPage, what }) {
  const pages = Math.max(1, Math.ceil(total / pageSize)), from = total ? (page - 1) * pageSize + 1 : 0, to = Math.min(total, page * pageSize);
  return (
    <nav className="pager" aria-label="Pages">
      <span>{total ? `${num(from)}–${num(to)} of ${num(total)} ${what}` : `0 ${what}`}</span>
      <div>
        <Button kind="secondary" icon="chevron-left" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
        <span className="pager-page">Page {num(page)} of {num(pages)}</span>
        <Button kind="secondary" icon="chevron-right" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</Button>
      </div>
    </nav>
  );
}

// ---------- dialogs ----------
export function Modal({ title, children, onClose, busy, wide, closeOutside }) {
  const ref = useRef(null), id = useId();
  // A layout effect, so that the dialog is closed while it is still on the page: only then does the browser put the
  // keyboard back on the button that opened it.
  useLayoutEffect(() => {
    const d = ref.current; if (!d.open) d.showModal();
    const field = d.querySelector(':is(input, select, textarea):not(:disabled, [hidden])'); if (field) field.focus();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} className={`modal ${wide ? 'is-wide' : ''}`} aria-labelledby={id}
      onCancel={e => { e.preventDefault(); if (!busy) onClose(); }} onMouseDown={e => { if (closeOutside && e.target === ref.current) onClose(); }}>
      <div className="modal-body">
        <header><h2 id={id}>{title}</h2><IconButton icon="close" label="Close" onClick={onClose} disabled={busy} /></header>
        {children}
      </div>
    </dialog>
  );
}
// asks before something happens; `onConfirm` may be async, and what goes wrong is shown in the dialog
export function Confirm({ title, children, action, danger, icon, onConfirm, onClose, disabled }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(null);
  const go = async e => {
    e.preventDefault(); setBusy(true); setError(null);
    try { await onConfirm(); onClose(); } catch (x) { setError(x); setBusy(false); }
  };
  return (
    <Modal title={title} onClose={onClose} busy={busy}>
      <form onSubmit={go}>
        <div className="stack">{children}{error ? <Notice tone="critical" role="alert" title={error.message} /> : null}</div>
        <footer><Button kind="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" kind={danger ? 'danger' : 'primary'} icon={icon} busy={busy} disabled={disabled}>{action}</Button></footer>
      </form>
    </Modal>
  );
}

// ---------- short messages ----------
const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);
export function ToastProvider({ children }) {
  const [list, setList] = useState([]), next = useRef(0);
  const toast = useCallback((text, tone = 'positive') => {
    const id = ++next.current;
    setList(l => l.slice(-2).concat({ id, text, tone }));
    setTimeout(() => setList(l => l.filter(t => t.id !== id)), tone === 'critical' ? 9000 : 5000);
  }, []);
  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div className="toasts" role="status" aria-live="polite">{list.map(t => <div key={t.id} className={`toast tone-${t.tone}`}><Icon name={NOTICE_ICON[t.tone]} size={20} />{t.text}</div>)}</div>
    </ToastContext.Provider>
  );
}

// ---------- exports ----------
const FORMATS = { xlsx: ['Excel (.xlsx)', 'table-chart'], csv: ['CSV (.csv)', 'description'], json: ['JSON (.json)', 'description'] };
export function ExportButton({ path, params, formats = ['xlsx', 'csv'], label = 'Export' }) {
  const toast = useToast(), box = useRef(null);
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    const away = e => { if (e.type === 'keydown' ? e.key === 'Escape' : !box.current.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', away);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', away); };
  }, [open]);
  const go = async format => {
    setOpen(false); setBusy(true);
    try { toast(`Saved as ${await download(path, { ...params, format })}`); } catch (e) { toast(e.message, 'critical'); }
    setBusy(false);
  };
  return (
    <div className="menu" ref={box}>
      <Button kind="secondary" icon="file-download" busy={busy} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(!open)}>{label}</Button>
      {open ? <div className="menu-list">{formats.map(f => <button key={f} type="button" onClick={() => go(f)}><Icon name={FORMATS[f][1]} size={18} />{FORMATS[f][0]}</button>)}</div> : null}
    </div>
  );
}
