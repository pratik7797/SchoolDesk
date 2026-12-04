import { useState } from 'react';
import { ArrowLeft, Printer, RotateCcw, Trash2 } from 'lucide-react';
import { api, can, User } from '../api';
import { Records } from '../records';
import ImportExport from './ImportExport';
import { Alert, classLabel, Field, fullName, Panel, SchoolClass, Select, Table, useAction, useLoad } from '../ui';

export default function Students({ user }: { user: User }) {
  const [classId, setClassId] = useState('');
  const [open, setOpen] = useState<any>(null);
  const [version, setVersion] = useState(0);
  const classes = useLoad<SchoolClass[]>('/classes', []);
  const options = classes.data.map(c => [c.id, `${classLabel(c)} (${c.academic_year})`] as [string, string]);

  if (open) return <Profile user={user} student={open} onBack={() => setOpen(null)} />;

  return (
    <>
      <Alert message={classes.error} />
      <ImportExport user={user} classes={classes.data} classId={classId} onImported={() => setVersion(v => v + 1)} />
      <Records
        key={version}
        user={user} module="students" path="/students" noun="student"
        extraQuery={classId ? `?class_id=${classId}` : ''}
        targetOf={row => ({ classId: row.class_id })}
        onOpen={setOpen}
        filters={
          <select className="filter" aria-label="Class" value={classId} onChange={e => setClassId(e.target.value)}>
            <option value="">All classes</option>
            {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
        }
        columns={[
          ['ROLL NO', s => <b>{s.roll_no || '—'}</b>],
          ['NAME', s => fullName(s as any)],
          ['CLASS', s => classLabel({ class_name: s.class_name, section: s.section })],
          ['ADMISSION NO', s => s.admission_no],
          ['GUARDIAN', s => <>{s.guardian_name || '—'}<small>{s.guardian_phone}</small></>]
        ]}
        blank={{ admission_no: '', roll_no: '', first_name: '', last_name: '', class_id: '', date_of_birth: '',
          gender: '', guardian_name: '', guardian_phone: '', address: '' }}
        fields={(f, set) => (
          <>
            <Field label="Admission number" required value={f.admission_no} onChange={v => set('admission_no', v)} />
            <Field label="Roll number" value={f.roll_no} onChange={v => set('roll_no', v)} />
            <Field label="First name" required value={f.first_name} onChange={v => set('first_name', v)} />
            <Field label="Last name" value={f.last_name} onChange={v => set('last_name', v)} />
            <Select label="Class" required placeholder="Select class" value={f.class_id} onChange={v => set('class_id', v)}
              options={classes.data
                .filter(c => can(user, 'students.create', { classId: c.id }) || c.id === f.class_id)
                .map(c => [c.id, `${classLabel(c)} (${c.academic_year})`])} />
            <Field label="Date of birth" type="date" value={f.date_of_birth} onChange={v => set('date_of_birth', v)} />
            <Select label="Gender" placeholder="Select gender" value={f.gender} onChange={v => set('gender', v)}
              options={['Male', 'Female', 'Other', 'Prefer not to say'].map(x => [x, x])} />
            <Field label="Guardian name" value={f.guardian_name} onChange={v => set('guardian_name', v)} />
            <Field label="Guardian phone" type="tel" value={f.guardian_phone} onChange={v => set('guardian_phone', v)} />
            <Field label="Address" value={f.address} onChange={v => set('address', v)} />
          </>
        )}
      />
    </>
  );
}

const percent = (rows: any[]) => {
  const max = rows.reduce((n, r) => n + Number(r.max_marks), 0);
  return max ? (100 * rows.reduce((n, r) => n + Number(r.score), 0)) / max : 0;
};

function group(rows: any[], key: (r: any) => string) {
  const map = new Map<string, any[]>();
  rows.forEach(r => map.set(key(r), [...(map.get(key(r)) ?? []), r]));
  return Array.from(map.entries());
}

function Bar({ label, value }: { label: string; value: number }) {
  return (
    <div className="bar-row">
      <span>{label}</span>
      <div className="bar"><i style={{ width: `${value}%` }} /></div>
      <b>{value.toFixed(1)}%</b>
    </div>
  );
}

function Profile({ user, student, onBack }: { user: User; student: any; onBack: () => void }) {
  const showMarks = user.settings.modules.marks && can(user, 'marks.view');
  const showAttendance = user.settings.modules.attendance && can(user, 'attendance.view');
  const [showDeleted, setShowDeleted] = useState(false);
  const marks = useLoad<any[]>(showMarks ? `/marks/student/${student.id}` : null, []);
  const deleted = useLoad<any[]>(showMarks && showDeleted ? `/marks/student/${student.id}?deleted=true` : null, []);
  const attendance = useLoad<any[]>(showAttendance ? `/attendance/student/${student.id}` : null, []);
  const action = useAction();

  const days = attendance.data.reduce((n, r) => n + r.days, 0);
  const attended = attendance.data.filter(r => ['Present', 'Late'].includes(r.status)).reduce((n, r) => n + r.days, 0);

  const change = (path: string, method: string) => action.run(async () => {
    await api(path, { method });
    marks.reload();
    deleted.reload();
  });

  const details: [string, string][] = [
    ['Class', classLabel({ class_name: student.class_name, section: student.section })],
    ['Roll number', student.roll_no], ['Admission number', student.admission_no],
    ['Date of birth', student.date_of_birth], ['Gender', student.gender],
    ['Guardian', student.guardian_name], ['Guardian phone', student.guardian_phone], ['Address', student.address]
  ];

  return (
    <div className="report">
      <div className="toolbar no-print">
        <button className="secondary" onClick={onBack}><ArrowLeft size={15} /> All students</button>
        <button className="secondary" onClick={() => window.print()}><Printer size={15} /> Print report</button>
      </div>
      <Panel title={fullName(student)} hint={user.settings.school_name}>
        <dl className="details">
          {details.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}
        </dl>
      </Panel>
      <Alert message={marks.error || attendance.error || deleted.error || action.error} />
      {showMarks && (
        <>
          {marks.data.length > 0 && (
            <Panel title="Performance" hint={`Overall: ${percent(marks.data).toFixed(1)}%`}>
              <h3>By exam</h3>
              {group(marks.data, m => `${m.exam_name} (${m.academic_year})`).map(([k, rows]) =>
                <Bar key={k} label={k} value={percent(rows)} />)}
              <h3>By subject</h3>
              {group(marks.data, m => m.subject_name).map(([k, rows]) =>
                <Bar key={k} label={k} value={percent(rows)} />)}
            </Panel>
          )}
          <Panel title="All marks" actions={can(user, 'marks.restore') && (
            <button className="secondary no-print" onClick={() => setShowDeleted(!showDeleted)}>
              <Trash2 size={15} /> {showDeleted ? 'Hide deleted' : 'Deleted marks'}
            </button>
          )}>
            <Table head={['EXAM', 'CLASS', 'SUBJECT', 'MARKS', '']} count={marks.data.length} empty="No marks entered yet.">
              {marks.data.map(m => (
                <tr key={m.id}>
                  <td>{m.exam_name}</td>
                  <td>{classLabel(m)} <small>{m.academic_year}</small></td>
                  <td>{m.subject_name}</td>
                  <td><b>{Number(m.score)}</b> / {Number(m.max_marks)}</td>
                  <td>
                    {can(user, 'marks.delete', { classId: m.class_id, subjectId: m.subject_id }) && (
                      <div className="row-actions no-print">
                        <button className="danger" title="Delete marks" disabled={action.busy}
                          onClick={() => window.confirm('Move these marks to the Recycle Bin?') && change(`/marks/${m.id}`, 'DELETE')}>
                          <Trash2 size={15} />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
            {showDeleted && (
              <div className="no-print">
                <h3>Deleted marks</h3>
                <Table head={['EXAM', 'SUBJECT', 'MARKS', 'RESTORE']} count={deleted.data.length} empty="Nothing deleted.">
                  {deleted.data.map(m => (
                    <tr key={m.id}>
                      <td>{m.exam_name}</td><td>{m.subject_name}</td><td>{Number(m.score)} / {Number(m.max_marks)}</td>
                      <td><div className="row-actions">
                        <button title="Restore" onClick={() => change(`/marks/${m.id}/restore`, 'POST')}><RotateCcw size={15} /></button>
                      </div></td>
                    </tr>
                  ))}
                </Table>
              </div>
            )}
          </Panel>
        </>
      )}
      {showAttendance && (
        <Panel title="Attendance" hint={days ? `${((100 * attended) / days).toFixed(1)}% of ${days} marked days` : 'Not marked yet'}>
          <p className="chips">{attendance.data.map(r => <span className="count-pill" key={r.status}>{r.status}: {r.days}</span>)}</p>
        </Panel>
      )}
    </div>
  );
}
