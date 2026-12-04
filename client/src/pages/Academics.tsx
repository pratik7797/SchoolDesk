import { User } from '../api';
import { Records } from '../records';
import { Alert, classLabel, Field, SchoolClass, Select, Subject, useLoad } from '../ui';

export function Classes({ user }: { user: User }) {
  return (
    <Records user={user} module="classes" path="/classes" noun="class"
      targetOf={row => ({ classId: row.id })}
      columns={[['CLASS', r => <b>{r.name}</b>], ['SECTION', r => r.section], ['ACADEMIC YEAR', r => r.academic_year]]}
      blank={{ name: '', section: '', academic_year: user.settings.academic_year }}
      fields={(f, set) => (
        <>
          <Field label="Class name" required value={f.name} onChange={v => set('name', v)} />
          <Field label="Section" required value={f.section} onChange={v => set('section', v)} />
          <Field label="Academic year" required value={f.academic_year} onChange={v => set('academic_year', v)} />
        </>
      )} />
  );
}

export function Subjects({ user }: { user: User }) {
  return (
    <Records user={user} module="subjects" path="/subjects" noun="subject"
      columns={[['SUBJECT', r => <b>{r.name}</b>], ['CODE', r => r.code || '—']]}
      blank={{ name: '', code: '' }}
      fields={(f, set) => (
        <>
          <Field label="Subject name" required value={f.name} onChange={v => set('name', v)} />
          <Field label="Code" value={f.code} onChange={v => set('code', v)} />
        </>
      )} />
  );
}

const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function Timetable({ user }: { user: User }) {
  const classes = useLoad<SchoolClass[]>('/classes', []);
  const subjects = useLoad<Subject[]>('/subjects', []);
  const teachers = useLoad<any[]>('/teachers', []);
  return (
    <>
      <Alert message={classes.error || subjects.error} />
      <Records user={user} module="timetable" path="/timetable" noun="timetable slot"
        targetOf={row => ({ classId: row.class_id, subjectId: row.subject_id })}
        columns={[
          ['DAY & TIME', r => <><b>{days[r.day_of_week - 1]}</b><small>{r.starts_at.slice(0, 5)} – {r.ends_at.slice(0, 5)}</small></>],
          ['CLASS', r => classLabel({ class_name: r.class_name, section: r.section })],
          ['SUBJECT', r => <span className="subject-pill">{r.subject_name}</span>],
          ['TEACHER', r => r.teacher_name || '—'],
          ['ROOM', r => r.room || '—']
        ]}
        blank={{ class_id: '', subject_id: '', teacher_id: '', day_of_week: '1', starts_at: '09:00', ends_at: '09:45', room: '' }}
        fields={(f, set) => (
          <>
            <Select label="Class" required placeholder="Select class" value={f.class_id} onChange={v => set('class_id', v)}
              options={classes.data.map(c => [c.id, classLabel(c)])} />
            <Select label="Subject" required placeholder="Select subject" value={f.subject_id} onChange={v => set('subject_id', v)}
              options={subjects.data.map(s => [s.id, s.name])} />
            <Select label="Teacher" placeholder="Not assigned" value={f.teacher_id} onChange={v => set('teacher_id', v)}
              options={teachers.data.map(t => [t.id, t.name])} />
            <Select label="Day" value={f.day_of_week} onChange={v => set('day_of_week', v)}
              options={days.map((d, i) => [String(i + 1), d])} />
            <Field label="Start time" type="time" required value={f.starts_at} onChange={v => set('starts_at', v)} />
            <Field label="End time" type="time" required value={f.ends_at} onChange={v => set('ends_at', v)} />
            <Field label="Room" value={f.room} onChange={v => set('room', v)} />
          </>
        )} />
    </>
  );
}
