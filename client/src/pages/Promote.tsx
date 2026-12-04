import { useEffect, useState } from 'react';
import { api } from '../api';
import { Alert, classLabel, fullName, Panel, SchoolClass, Select, Table, useAction, useLoad } from '../ui';

export default function Promote() {
  const classes = useLoad<SchoolClass[]>('/classes', []);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const students = useLoad<any[]>(from ? `/students?class_id=${from}` : null, []);
  const action = useAction();
  const options = classes.data.map(c => [c.id, `${classLabel(c)} (${c.academic_year})`] as [string, string]);

  useEffect(() => setSelected(students.data.map(s => s.id)), [students.data]);

  async function move() {
    const target = classes.data.find(c => c.id === to);
    if (!target || !window.confirm(`Move ${selected.length} students to ${classLabel(target)} (${target.academic_year})?`)) return;
    setMessage('');
    await action.run(async () => {
      const result = await api<{ moved: number }>('/students/promote', {
        method: 'POST', body: JSON.stringify({ from_class_id: from, to_class_id: to, student_ids: selected })
      });
      setMessage(`${result.moved} students moved.`);
      students.reload();
    });
  }

  return (
    <Panel title="Promote students"
      hint="Create next year's class first. Untick anyone who is repeating the year. Earlier marks are kept.">
      <div className="form-grid">
        <Select label="From class" placeholder="Select class" value={from} onChange={v => { setFrom(v); setMessage(''); }} options={options} />
        <Select label="To class" placeholder="Select class" value={to} onChange={setTo} options={options.filter(o => o[0] !== from)} />
      </div>
      <Alert message={classes.error || students.error || action.error} />
      {from && (
        <Table compact head={['MOVE', 'ROLL NO', 'STUDENT']} count={students.data.length} empty="No students in this class.">
          {students.data.map(s => (
            <tr key={s.id}>
              <td><input type="checkbox" aria-label={`Move ${fullName(s)}`} checked={selected.includes(s.id)}
                onChange={e => setSelected(e.target.checked ? [...selected, s.id] : selected.filter(x => x !== s.id))} /></td>
              <td>{s.roll_no || '—'}</td>
              <td>{fullName(s)}</td>
            </tr>
          ))}
        </Table>
      )}
      <div className="modal-foot">
        <span className="success" role="status">{message}</span>
        <button className="primary" disabled={action.busy || !from || !to || !selected.length} onClick={move}>
          Move {selected.length || ''} students
        </button>
      </div>
    </Panel>
  );
}
