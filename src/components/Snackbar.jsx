import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const SnackbarContext = createContext(() => {});
export const useSnackbar = () => useContext(SnackbarContext);
const textOf = value => Array.isArray(value) ? value.map(textOf).join('') : React.isValidElement(value) ? textOf(value.props.children) : value == null || typeof value === 'boolean' ? '' : String(value);

export function SnackbarNotice({ children, severity = 'error' }) {
  const notify = useSnackbar();
  const message = textOf(children);
  useEffect(() => { if (message) notify(message, severity); }, [message, severity, notify]);
  return null;
}

function SnackbarItem({ item, dismiss }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(() => dismiss(item.id), item.severity === 'error' ? 9000 : 5000);
    return () => clearTimeout(timer);
  }, [item, paused, dismiss]);
  return <div className={`snackbar snackbar-${item.severity}`} role={item.severity === 'error' ? 'alert' : 'status'}
    onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false); }}>
    <span className="snackbar-icon" aria-hidden="true">{item.severity === 'success' ? '✓' : item.severity === 'error' ? '!' : 'i'}</span>
    <span className="snackbar-message">{item.message}</span>
    <button type="button" aria-label="Dismiss notification" onClick={() => dismiss(item.id)}>×</button>
  </div>;
}

export function SnackbarProvider({ children }) {
  const [items, setItems] = useState([]);
  const sequence = useRef(0);
  const recent = useRef(new Map());
  const notify = useCallback((message, severity = 'info') => {
    if (!message) return;
    const key = `${severity}:${message}`, now = Date.now();
    if (now - (recent.current.get(key) || 0) < 1000) return;
    recent.current = new Map([...recent.current].filter(([, time]) => now - time < 1000));
    recent.current.set(key, now);
    const item = { id: ++sequence.current, message, severity };
    setItems(current => [...current.filter(other => other.message !== message), item].slice(-3));
  }, []);
  const dismiss = useCallback(id => setItems(current => current.filter(item => item.id !== id)), []);
  return <SnackbarContext.Provider value={notify}>{children}{createPortal(
    <div className="snackbar-stack" aria-label="Notifications">{items.map(item => <SnackbarItem key={item.id} item={item} dismiss={dismiss} />)}</div>, document.body
  )}</SnackbarContext.Provider>;
}
