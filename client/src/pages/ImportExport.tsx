import { ChangeEvent, useState } from 'react';
import { Download, FileDown, Upload } from 'lucide-react';
import { api, can, User } from '../api';
import { downloadCsv, parseCsv } from '../csv';
import { Alert, classLabel, SchoolClass, useAction } from '../ui';

const columns = ['admission_no', 'roll_no', 'first_name', 'last_name', 'date_of_birth', 'gender',
  'guardian_name', 'guardian_phone', 'address'];

// Excel in India usually writes dates as DD-MM-YYYY or DD/MM/YYYY.
const isoDate = (v: string) => {
  const m = v.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : v;
};

export default function ImportExport({ user, classes, classId, onImported }:
  { user: User; classes: SchoolClass[]; classId: string; onImported: () => void }) {
  const [message, setMessage] = useState('');
  const action = useAction();
  const chosen = classes.find(c => c.id === classId);
  const mayImport = !!chosen && can(user, 'students.create', { classId });

  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file || !chosen) return;
    setMessage('');
    await action.run(async () => {
      const [head, ...body] = parseCsv(await file.text());
      const keys = (head ?? []).map(h => h.trim().toLowerCase().replace(/\s+/g, '_'));
      if (!keys.includes('admission_no') || !keys.includes('first_name')) {
        throw new Error('The first row needs the column names. Download the template to see them.');
      }
      const rows = body.map(cells => {
        const row = Object.fromEntries(keys.map((k, i) => [k, (cells[i] ?? '').trim()]));
        if (row.date_of_birth) row.date_of_birth = isoDate(row.date_of_birth);
        return row;
      });
      if (!window.confirm(`Add ${rows.length} students to ${classLabel(chosen)}?`)) return;
      const result = await api<{ imported: number }>('/students/import',
        { method: 'POST', body: JSON.stringify({ class_id: classId, rows }) });
      setMessage(`${result.imported} students imported.`);
      onImported();
    });
    input.value = '';
  }

  const exportList = () => action.run(async () => {
    const list = await api<any[]>(`/students${classId ? `?class_id=${classId}` : ''}`);
    downloadCsv('students.csv', [
      ['class', ...columns],
      ...list.map(s => [classLabel({ class_name: s.class_name, section: s.section }), ...columns.map(k => s[k])])
    ]);
    if (list.length >= 1000) setMessage('Only the first 1000 students were exported. Export one class at a time.');
  });

  return (
    <section className="panel">
      <div className="toolbar tight">
        <button className="secondary" onClick={exportList} disabled={action.busy}><Download size={15} /> Export to Excel (CSV)</button>
        <button className="secondary" onClick={() => downloadCsv('student-template.csv', [columns])}><FileDown size={15} /> Import template</button>
        {mayImport && (
          <label className="secondary file-button"><Upload size={15} /> Import into {classLabel(chosen!)}
            <input type="file" accept=".csv,text/csv" onChange={upload} disabled={action.busy} />
          </label>
        )}
      </div>
      {!mayImport && <small className="hint">To import, choose a class you manage in the class filter below.</small>}
      <span className="success" role="status">{message}</span>
      <Alert message={action.error} />
    </section>
  );
}
