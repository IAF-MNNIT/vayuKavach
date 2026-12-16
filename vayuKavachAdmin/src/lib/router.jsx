// A small router on the browser's own history. Filters and page numbers of a list are kept in the history entry
// (usePageState), so Back and Reload bring them back, but never in the address: a search can contain a mobile number.
import { useCallback, useState, useSyncExternalStore } from 'react';

const listeners = new Set();
const changed = () => listeners.forEach(f => f());
window.addEventListener('popstate', changed);
const subscribe = f => { listeners.add(f); return () => listeners.delete(f); };

export function navigate(to, { replace = false } = {}) {
  window.history[replace ? 'replaceState' : 'pushState']({}, '', to);
  changed();
  window.scrollTo(0, 0);
}
export const usePath = () => useSyncExternalStore(subscribe, () => window.location.pathname);

export function Link({ to, children, onClick, ...rest }) {
  return (
    <a href={to} {...rest} onClick={e => {
      if (onClick) onClick(e);
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // "open in a new tab" and the like
      e.preventDefault(); navigate(to);
    }}>{children}</a>
  );
}

// state of a page that belongs to its history entry
export function usePageState(initial) {
  const [state, setState] = useState(() => ({ ...initial, ...((window.history.state || {}).page || {}) }));
  const set = useCallback(change => setState(old => {
    const next = { ...old, ...(typeof change === 'function' ? change(old) : change) };
    window.history.replaceState({ ...window.history.state, page: next }, '');
    return next;
  }), []);
  return [state, set];
}

// '/users/:id' against '/users/USR-1' -> { id: 'USR-1' }, or null
export function match(pattern, path) {
  const a = pattern.split('/'), b = path.replace(/\/+$/, '').split('/');
  if (path === '/') return pattern === '/' ? {} : null;
  if (a.length !== b.length) return null;
  const out = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) { try { out[a[i].slice(1)] = decodeURIComponent(b[i]); } catch { return null; } } else if (a[i] !== b[i]) return null;
  }
  return out;
}
