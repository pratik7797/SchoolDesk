import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { api, Settings as SchoolSettings, User } from '../api';
import { Alert, Exam, Field, Panel, Table, useAction, useLoad } from '../ui';

const modules: [string, string][] = [
  ['marks', 'Marks and performance'],
  ['attendance', 'Attendance'],
  ['timetable', 'Timetable']
];

export default function Settings({ user, onSaved }: { user: User; onSaved: (s: SchoolSettings) => void }) {
  const principal = user.roles.includes('Principal');
  return (
    <>
      {principal && <School user={user} onSaved={onSaved} />}
      {principal && <Exams />}
      <Password />
      {principal && <Activity />}
    </>
  );
}

function School({ user, onSaved }: { user: User; onSaved: (s: SchoolSettings) => void }) {
  const [form, setForm] = useState(user.settings);
  const [saved, setSaved] = useState('');
  const action = useAction();
  return (
    <Panel title="School and optional modules" hint="Switch off anything your school does not use. Its data is kept.">
      <form onSubmit={e => {
        e.preventDefault();
        setSaved('');
        action.run(async () => {
          onSaved(await api<SchoolSettings>('/settings', { method: 'PUT', body: JSON.stringify(form) }));
          setSaved('Settings saved.');
        });
      }}>
        <div className="form-grid">
          <Field label="School name" required value={form.school_name} onChange={v => setForm({ ...form, school_name: v })} />
          <Field label="Current academic year" required value={form.academic_year} onChange={v => setForm({ ...form, academic_year: v })} />
          <Field label="Pass mark (%)" type="number" required value={String(form.pass_percent)} onChange={v => setForm({ ...form, pass_percent: v })} />
        </div>
        <div className="toggles">
          {modules.map(([key, label]) => (
            <label key={key}>
              <input type="checkbox" checked={!!form.modules[key]}
                onChange={e => setForm({ ...form, modules: { ...form.modules, [key]: e.target.checked } })} /> {label}
            </label>
          ))}
        </div>
        <Alert message={action.error} />
        <div className="modal-foot">
          <span className="success" role="status">{saved}</span>
          <button className="primary" disabled={action.busy}>Save settings</button>
        </div>
      </form>
    </Panel>
  );
}

function Exams() {
  const exams = useLoad<Exam[]>('/exams', []);
  const [name, setName] = useState('');
  const [max, setMax] = useState('100');
  const action = useAction();
  const change = (path: string, method: string, body?: unknown) => action.run(async () => {
    await api(path, { method, body: body ? JSON.stringify(body) : undefined });
    exams.reload();
  });
  return (
    <Panel title="Exams" hint="Semesters and class tests used on mark sheets. Removing one keeps marks already entered.">
      <Alert message={exams.error || action.error} />
      <Table head={['EXAM', 'MAXIMUM MARKS', 'REMOVE']} count={exams.data.length} empty="No exams yet.">
        {exams.data.map(e => (
          <tr key={e.id}>
            <td><b>{e.name}</b></td><td>{Number(e.max_marks)}</td>
            <td><div className="row-actions">
              <button className="danger" title="Remove exam"
                onClick={() => window.confirm(`Remove ${e.name}? Add the same name again to bring it back.`) && change(`/exams/${e.id}`, 'DELETE')}>
                <Trash2 size={15} />
              </button>
            </div></td>
          </tr>
        ))}
      </Table>
      <form className="inline-form" onSubmit={async e => {
        e.preventDefault();
        if (await change('/exams', 'POST', { name, max_marks: max })) setName('');
      }}>
        <Field label="Exam name" required value={name} onChange={setName} />
        <Field label="Maximum marks" type="number" required value={max} onChange={setMax} />
        <button className="secondary" disabled={action.busy}>Add exam</button>
      </form>
    </Panel>
  );
}

function Password() {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [saved, setSaved] = useState('');
  const action = useAction();
  return (
    <Panel title="Change my password" hint="At least 12 characters.">
      <form onSubmit={e => {
        e.preventDefault();
        setSaved('');
        action.run(async () => {
          await api('/me/password', { method: 'POST', body: JSON.stringify({ current, password }) });
          setCurrent(''); setPassword(''); setSaved('Password changed.');
        });
      }}>
        <div className="form-grid">
          <Field label="Current password" type="password" required value={current} onChange={setCurrent} />
          <Field label="New password" type="password" required value={password} onChange={setPassword} />
        </div>
        <Alert message={action.error} />
        <div className="modal-foot">
          <span className="success" role="status">{saved}</span>
          <button className="primary" disabled={action.busy}>Change password</button>
        </div>
      </form>
    </Panel>
  );
}

function Activity() {
  const log = useLoad<any[]>('/activity', []);
  return (
    <Panel title="Recent activity" hint="The latest 50 changes.">
      <Alert message={log.error} />
      <Table head={['WHEN', 'WHO', 'ACTION', 'ON']} count={log.data.length} empty="No activity yet.">
        {log.data.map(a => (
          <tr key={a.id}>
            <td>{new Date(a.created_at).toLocaleString()}</td><td>{a.actor || '—'}</td><td>{a.action}</td><td>{a.entity_type}</td>
          </tr>
        ))}
      </Table>
    </Panel>
  );
}
