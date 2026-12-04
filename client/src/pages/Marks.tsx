import { useEffect, useState } from 'react';
import { api, can, User } from '../api';
import { Alert, classLabel, Exam, fullName, Panel, SchoolClass, Select, Subject, Table, useAction, useLoad } from '../ui';

export default function Marks({ user }: { user: User }) {
  const classes = useLoad<SchoolClass[]>('/classes', []);
  const subjects = useLoad<Subject[]>('/subjects', []);
  const exams = useLoad<Exam[]>('/exams', []);
  const [classId, setClassId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [examId, setExamId] = useState('');
  const [scores, setScores] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState('');
  const ready = classId && subjectId && examId;
  const sheet = useLoad<any[]>(ready ? `/marks/sheet?class_id=${classId}&subject_id=${subjectId}&exam_id=${examId}` : null, []);
  const action = useAction();
  const target = { classId, subjectId };
  const editable = (row: any) => can(user, row.score == null ? 'marks.create' : 'marks.update', target);
  const exam = exams.data.find(e => e.id === examId);

  useEffect(() => {
    setScores(Object.fromEntries(sheet.data.map(r => [r.student_id, r.score == null ? '' : String(Number(r.score))])));
  }, [sheet.data]);
  useEffect(() => setSaved(''), [classId, subjectId, examId]);

  async function save() {
    setSaved('');
    await action.run(async () => {
      const result = await api<{ saved: number }>('/marks/sheet', {
        method: 'PUT',
        body: JSON.stringify({
          class_id: classId, subject_id: subjectId, exam_id: examId,
          entries: sheet.data.filter(editable).map(r => ({ student_id: r.student_id, score: scores[r.student_id] }))
        })
      });
      setSaved(`${result.saved} ${result.saved === 1 ? 'entry' : 'entries'} saved.`);
      sheet.reload();
    });
  }

  return (
    <Panel title="Mark sheet" hint="Semester and class test marks. To delete a mark, open the student's profile.">
      <div className="form-grid three">
        <Select label="Class" placeholder="Select class" value={classId} onChange={setClassId}
          options={classes.data.map(c => [c.id, `${classLabel(c)} (${c.academic_year})`])} />
        <Select label="Subject" placeholder="Select subject" value={subjectId} onChange={setSubjectId}
          options={subjects.data.map(s => [s.id, s.name])} />
        <Select label="Exam" placeholder="Select exam" value={examId} onChange={setExamId}
          options={exams.data.map(e => [e.id, `${e.name} (out of ${Number(e.max_marks)})`])} />
      </div>
      <Alert message={classes.error || subjects.error || exams.error || sheet.error || action.error} />
      {!ready ? <div className="empty-state">Choose a class, subject and exam.</div> : sheet.loading && !sheet.data.length ? <p className="muted">Loading…</p> : (
        <form onSubmit={e => { e.preventDefault(); save(); }}>
          <Table compact head={['ROLL NO', 'STUDENT', 'MARKS']} count={sheet.data.length} empty="No students in this class.">
            {sheet.data.map(r => {
              const max = Number(r.max_marks ?? exam?.max_marks);
              return (
                <tr key={r.student_id}>
                  <td>{r.roll_no || '—'}</td>
                  <td>{fullName(r)}</td>
                  <td>
                    <input className="score" type="number" inputMode="decimal" min={0} max={max} step="0.01"
                      aria-label={`Marks for ${fullName(r)}`} disabled={!editable(r)}
                      value={scores[r.student_id] ?? ''}
                      onChange={e => setScores({ ...scores, [r.student_id]: e.target.value })} /> / {max}
                  </td>
                </tr>
              );
            })}
          </Table>
          <div className="modal-foot">
            <span className="success" role="status">{saved}</span>
            {sheet.data.some(editable)
              ? <button className="primary" disabled={action.busy}>{action.busy ? 'Saving…' : 'Save marks'}</button>
              : sheet.data.length > 0 && <span className="muted">You can view these marks but not change them.</span>}
          </div>
        </form>
      )}
    </Panel>
  );
}
