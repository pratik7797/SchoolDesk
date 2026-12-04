import { ReactNode, useState } from 'react';
import { Pencil, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { api, can, User } from './api';
import { Alert, Confirm, Modal, Panel, Table, useAction, useLoad } from './ui';

type Form = Record<string, string>;
type Row = { id: string } & Record<string, any>;

// A list screen with search, add, edit, delete, Recycle Bin and restore.
export function Records({ user, module, path, noun, columns, blank, fields, extraQuery = '', filters, onOpen, targetOf }: {
  user: User;
  module: string;
  path: string;
  noun: string;
  columns: [string, (row: Row) => ReactNode][];
  blank: Form;
  fields: (form: Form, set: (key: string, value: string) => void) => ReactNode;
  extraQuery?: string;
  filters?: ReactNode;
  onOpen?: (row: Row) => void;
  targetOf?: (row: Row) => { classId?: string; subjectId?: string };
}) {
  const [bin, setBin] = useState(false);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<{ id: string | null; form: Form } | null>(null);
  const [removing, setRemoving] = useState<Row | null>(null);
  const list = useLoad<Row[]>(bin ? `${path}/recycle-bin` : `${path}${extraQuery}`, []);
  const action = useAction();

  const allowed = (name: string, row?: Row) =>
    can(user, `${module}.${name}`, row && targetOf ? targetOf(row) : undefined);

  const rows = list.data.filter(row =>
    Object.values(row).join(' ').concat(' ', `${row.first_name ?? ''} ${row.last_name ?? ''}`)
      .toLowerCase().includes(search.trim().toLowerCase()));

  const change = (work: () => Promise<unknown>) =>
    action.run(async () => { await work(); list.reload(); });

  async function save() {
    if (!editing) return;
    const ok = await change(() => api(editing.id ? `${path}/${editing.id}` : path,
      { method: editing.id ? 'PUT' : 'POST', body: JSON.stringify(editing.form) }));
    if (ok) setEditing(null);
  }

  function edit(row: Row) {
    const form = Object.fromEntries(Object.keys(blank).map(k => [k, row[k] == null ? '' : String(row[k])]));
    // Time fields arrive with seconds.
    for (const k of ['starts_at', 'ends_at']) if (form[k]) form[k] = form[k].slice(0, 5);
    action.setError('');
    setEditing({ id: row.id, form });
  }

  return (
    <Panel
      title={bin ? 'Recycle Bin' : `${noun[0].toUpperCase()}${noun.slice(1)} records`}
      hint={`${rows.length} ${rows.length === 1 ? 'record' : 'records'}`}
      actions={!bin && allowed('create') && (
        <button className="primary" onClick={() => { action.setError(''); setEditing({ id: null, form: { ...blank } }); }}>
          <Plus size={16} /> Add {noun}
        </button>
      )}
    >
      <div className="toolbar">
        <div className="search-box">
          <Search size={16} />
          <input placeholder="Search…" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        {!bin && filters}
        {allowed('restore') && (
          <button className="secondary" onClick={() => { setBin(!bin); setSearch(''); }}>
            {bin ? 'Back to records' : <><Trash2 size={15} /> Recycle Bin</>}
          </button>
        )}
      </div>
      <Alert message={list.error || (editing ? '' : action.error)} />
      {list.loading && !list.data.length ? <p className="muted">Loading…</p> : (
        <Table head={[...columns.map(c => c[0]), 'ACTIONS']} count={rows.length}
          empty={bin ? 'The Recycle Bin is empty.' : search ? 'Nothing matches your search.' : `No ${noun} records yet.`}>
          {rows.map(row => (
            <tr key={row.id}>
              {columns.map(([title, show]) => <td key={title}>{show(row)}</td>)}
              <td>
                <div className="row-actions">
                  {bin ? (
                    <button title="Restore" disabled={action.busy}
                      onClick={() => change(() => api(`${path}/${row.id}/restore`, { method: 'POST' }))}>
                      <RotateCcw size={16} />
                    </button>
                  ) : (
                    <>
                      {onOpen && <button className="text-action" onClick={() => onOpen(row)}>View</button>}
                      {allowed('update', row) && <button title="Edit" onClick={() => edit(row)}><Pencil size={16} /></button>}
                      {allowed('delete', row) && (
                        <button title="Delete" className="danger" onClick={() => { action.setError(''); setRemoving(row); }}>
                          <Trash2 size={16} />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </Table>
      )}
      {editing && (
        <Modal title={`${editing.id ? 'Edit' : 'Add'} ${noun}`} error={action.error} busy={action.busy}
          onClose={() => setEditing(null)} onSubmit={save}>
          {fields(editing.form, (k, v) => setEditing(e => e && { ...e, form: { ...e.form, [k]: v } }))}
        </Modal>
      )}
      {removing && (
        <Confirm title={`Delete ${noun}?`} text="You can restore it later from the Recycle Bin." busy={action.busy}
          onCancel={() => setRemoving(null)}
          onConfirm={async () => {
            await change(() => api(`${path}/${removing.id}`, { method: 'DELETE' }));
            setRemoving(null);
          }} />
      )}
    </Panel>
  );
}
