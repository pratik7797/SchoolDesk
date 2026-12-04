import { FormEvent, ReactNode, useCallback, useEffect, useState } from 'react';
import { AlertCircle, X, Trash2 } from 'lucide-react';
import { api } from './api';

export type SchoolClass = { id: string; name: string; section: string; academic_year: string };
export type Subject = { id: string; name: string; code?: string | null };
export type Exam = { id: string; name: string; max_marks: string };

export const classLabel = (c: { name?: string; class_name?: string; section?: string }) =>
  [c.class_name ?? c.name, c.section].filter(Boolean).join(' - ') || '—';

export const fullName = (s: { first_name: string; last_name?: string | null }) =>
  [s.first_name, s.last_name].filter(Boolean).join(' ');

// Loads a list from the API and reloads when the path changes. A null path loads nothing.
export function useLoad<T>(path: string | null, initial: T) {
  const [data, setData] = useState<T>(initial);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let current = true;
    setError('');
    if (!path) { setData(initial); return; }
    setLoading(true);
    api<T>(path)
      .then(d => { if (current) setData(d); })
      .catch(e => { if (current) { setData(initial); setError(e.message); } })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [path, version]);

  const reload = useCallback(() => setVersion(v => v + 1), []);
  return { data, error, loading, reload };
}

// Runs a change, keeping track of progress and any error message.
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try { await action(); return true; }
    catch (e) { setError((e as Error).message); return false; }
    finally { setBusy(false); }
  }
  return { busy, error, run, setError };
}

export function Alert({ message }: { message: string }) {
  return message ? <div className="alert" role="alert"><AlertCircle size={16} /> {message}</div> : null;
}

export function Panel({ title, hint, actions, children }:
  { title: string; hint?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <div><h2>{title}</h2>{hint && <p>{hint}</p>}</div>
        {actions && <div className="actions">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

export function Table({ head, empty, children, count, compact = false }:
  { head: string[]; empty: string; count: number; children: ReactNode; compact?: boolean }) {
  return (
    <div className={compact ? 'table-wrap compact' : 'table-wrap'}>
      <table>
        <thead><tr>{head.map(x => <th key={x}>{x}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
      {!count && <div className="empty-state">{empty}</div>}
    </div>
  );
}

export function Field({ label, value, onChange, type = 'text', required = false }:
  { label: string; value: string; onChange: (v: string) => void; type?: string; required?: boolean }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input type={type} value={value} required={required} onChange={e => onChange(e.target.value)} />
    </label>
  );
}

export function Select({ label, value, onChange, options, placeholder, required = false }:
  { label: string; value: string; onChange: (v: string) => void;
    options: [string, string][]; placeholder?: string; required?: boolean }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} required={required} onChange={e => onChange(e.target.value)}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );
}

export function Modal({ title, hint, error, busy, onClose, onSubmit, children }:
  { title: string; hint?: string; error: string; busy: boolean; onClose: () => void;
    onSubmit: () => void; children: ReactNode }) {
  return (
    <div className="modal-backdrop">
      <form className="modal" onSubmit={(e: FormEvent) => { e.preventDefault(); onSubmit(); }}>
        <div className="modal-head">
          <div><h2>{title}</h2>{hint && <p>{hint}</p>}</div>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><X /></button>
        </div>
        <Alert message={error} />
        <div className="form-grid">{children}</div>
        <div className="modal-foot">
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </div>
  );
}

export function Confirm({ title, text, busy, onCancel, onConfirm }:
  { title: string; text: string; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  return (
    <div className="modal-backdrop">
      <div className="confirm-modal">
        <div className="confirm-icon"><Trash2 /></div>
        <h2>{title}</h2>
        <p>{text}</p>
        <div className="modal-foot">
          <button className="secondary" onClick={onCancel}>Cancel</button>
          <button className="delete-btn" disabled={busy} onClick={onConfirm}>Move to Recycle Bin</button>
        </div>
      </div>
    </div>
  );
}
