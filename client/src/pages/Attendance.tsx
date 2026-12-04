import { useEffect, useState } from 'react';
import { api, can, User } from '../api';
import { Alert, classLabel, Field, fullName, Panel, SchoolClass, Select, Table, useAction, useLoad } from '../ui';

const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

export default function Attendance({ user }: { user: User }) {
  const classes = useLoad<SchoolClass[]>('/classes', []);
  const [classId, setClassId] = useState('');
  const [day, setDay] = useState(today);
  const [status, setStatus] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState('');
  const list = useLoad<any[]>(classId && day ? `/attendance?class_id=${classId}&day=${day}` : null, []);
  const action = useAction();
  const editable = can(user, 'attendance.mark', { classId });

  useEffect(() => {
    setStatus(Object.fromEntries(list.data.map(r => [r.student_id, r.status ?? ''])));
  }, [list.data]);
  useEffect(() => setSaved(''), [classId, day]);

  return (
    <Panel title="Daily attendance">
      <div className="form-grid">
        <Select label="Class" placeholder="Select class" value={classId} onChange={setClassId}
          options={classes.data.map(c => [c.id, `${classLabel(c)} (${c.academic_year})`])} />
        <Field label="Date" type="date" value={day} onChange={setDay} />
      </div>
      <Alert message={classes.error || list.error || action.error} />
      {!classId ? <div className="empty-state">Choose a class.</div> : (
        <>
          {editable && list.data.length > 0 && (
            <div className="toolbar">
              <button className="secondary" onClick={() => setStatus(Object.fromEntries(list.data.map(r => [r.student_id, 'Present'])))}>
                Mark all present
              </button>
            </div>
          )}
          <Table compact head={['ROLL NO', 'STUDENT', 'STATUS']} count={list.data.length} empty="No students in this class.">
            {list.data.map(r => (
              <tr key={r.student_id}>
                <td>{r.roll_no || '—'}</td><td>{fullName(r)}</td>
                <td>
                  <select className="filter" aria-label={`Status of ${fullName(r)}`} disabled={!editable}
                    value={status[r.student_id] ?? ''} onChange={e => setStatus({ ...status, [r.student_id]: e.target.value })}>
                    <option value="">Not marked</option>
                    {['Present', 'Absent', 'Late', 'Leave'].map(x => <option key={x}>{x}</option>)}
                  </select>
                </td>
              </tr>
            ))}
          </Table>
          {editable && list.data.length > 0 && (
            <div className="modal-foot">
              <span className="success" role="status">{saved}</span>
              <button className="primary" disabled={action.busy} onClick={() => action.run(async () => {
                await api('/attendance', { method: 'PUT', body: JSON.stringify({
                  class_id: classId, day, entries: list.data.map(r => ({ student_id: r.student_id, status: status[r.student_id] })) }) });
                setSaved('Attendance saved.');
              })}>Save attendance</button>
            </div>
          )}
        </>
      )}
    </Panel>
  );
}
