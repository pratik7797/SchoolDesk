import { useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { User } from '../api';
import { downloadCsv } from '../csv';
import { Alert, classLabel, Exam, fullName, Panel, SchoolClass, Select, Table, useLoad } from '../ui';

type Result = {
  subjects: number;
  pass_percent: number;
  rows: any[];
};

export default function Results({ user }: { user: User }) {
  const classes = useLoad<SchoolClass[]>('/classes', []);
  const exams = useLoad<Exam[]>('/exams', []);
  const [classId, setClassId] = useState('');
  const [examId, setExamId] = useState('');
  const ready = classId && examId;
  const result = useLoad<Result | null>(ready ? `/marks/results?class_id=${classId}&exam_id=${examId}` : null, null);
  const rows = result.data?.rows ?? [];
  const average = rows.length ? rows.reduce((n, r) => n + r.percent, 0) / rows.length : 0;
  const chosen = classes.data.find(c => c.id === classId);
  const exam = exams.data.find(e => e.id === examId);

  return (
    <div className="report">
      <div className="no-print">
        <Panel title="Class results" hint="Ranks, percentage and pass or fail for one exam.">
          <div className="form-grid">
            <Select label="Class" placeholder="Select class" value={classId} onChange={setClassId}
              options={classes.data.map(c => [c.id, `${classLabel(c)} (${c.academic_year})`])} />
            <Select label="Exam" placeholder="Select exam" value={examId} onChange={setExamId}
              options={exams.data.map(e => [e.id, e.name])} />
          </div>
        </Panel>
      </div>
      <Alert message={classes.error || exams.error || result.error} />
      {ready && chosen && exam && (
        <Panel title={`${classLabel(chosen)}: ${exam.name}`}
          hint={`${user.settings.school_name} · pass mark ${result.data?.pass_percent ?? ''}% in each subject`}
          actions={rows.length > 0 && (
            <span className="actions no-print">
              <button className="secondary" onClick={() => window.print()}><Printer size={15} /> Print</button>
              <button className="secondary" onClick={() => downloadCsv('results.csv', [
                ['rank', 'roll_no', 'name', 'marks', 'out_of', 'percent', 'result'],
                ...rows.map(r => [r.rank, r.roll_no, fullName(r), r.score, r.max, r.percent, r.result])
              ])}><Download size={15} /> Export</button>
            </span>
          )}>
          {rows.length > 0 && (
            <p className="chips">
              <span className="count-pill">Students: {rows.length}</span>
              <span className="count-pill">Class average: {average.toFixed(1)}%</span>
              <span className="count-pill">Passed: {rows.filter(r => r.result === 'Pass').length}</span>
              <span className="count-pill">Failed: {rows.filter(r => r.result === 'Fail').length}</span>
              <span className="count-pill">Incomplete: {rows.filter(r => r.result === 'Incomplete').length}</span>
            </p>
          )}
          <Table head={['RANK', 'ROLL NO', 'STUDENT', 'MARKS', 'PERCENT', 'RESULT']} count={rows.length}
            empty={result.loading ? 'Loading…' : 'No marks entered for this exam yet.'}>
            {rows.map(r => (
              <tr key={r.student_id}>
                <td><b>{r.rank ?? '—'}</b></td>
                <td>{r.roll_no || '—'}</td>
                <td>{fullName(r)}</td>
                <td>{r.score} / {r.max}<small>{r.subjects} of {result.data!.subjects} subjects</small></td>
                <td>{r.percent}%</td>
                <td><span className={`result ${r.result.toLowerCase()}`}>{r.result}</span></td>
              </tr>
            ))}
          </Table>
        </Panel>
      )}
    </div>
  );
}
