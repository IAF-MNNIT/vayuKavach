// Loading data for a page.
import { useCallback, useEffect, useRef, useState } from 'react';

// Runs `fetcher` at once and whenever something in `deps` changes. While new data is on its way the old stays (the page
// shows it dimmed), and only the newest request counts. `error` belongs to the last attempt.
export function useLoad(fetcher, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true, at: 0 });
  const turn = useRef(0), run = useRef(fetcher); run.current = fetcher;
  const reload = useCallback(async () => {
    const mine = ++turn.current;
    setState(s => ({ ...s, loading: true }));
    try { const data = await run.current(); if (mine === turn.current) setState({ data, error: null, loading: false, at: Date.now() }); }
    catch (error) { if (mine === turn.current) setState(s => ({ ...s, error, loading: false })); }
  }, []);
  useEffect(() => { reload(); return () => { turn.current++; }; }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  const setData = useCallback(data => { turn.current++; setState({ data, error: null, loading: false, at: Date.now() }); }, []);
  return { ...state, reload, setData };
}

// Calls `fn` every `seconds`, but only while the page is visible; after a longer time in the background once at return.
// The interval comes from the server (15 minutes unless an administrator changed it). Pages without it load on demand.
export function usePolling(fn, seconds) {
  const call = useRef(fn); call.current = fn;
  useEffect(() => {
    let last = Date.now();
    const due = () => { if (document.visibilityState === 'visible' && Date.now() - last >= seconds * 1000 - 500) { last = Date.now(); call.current(); } };
    const t = setInterval(due, Math.min(seconds, 60) * 1000);
    document.addEventListener('visibilitychange', due);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', due); };
  }, [seconds]);
}

// the value, once it has not changed for a moment (for search fields)
export function useSettled(value, ms = 350) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}
