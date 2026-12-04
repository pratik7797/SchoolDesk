import { User } from '../api';
import { Records } from '../records';
import { Field, Select } from '../ui';

const options = (list: string[]) => list.map(x => [x, x] as [string, string]);

export default function Teachers({ user }: { user: User }) {
  return (
    <Records user={user} module="teachers" path="/teachers" noun="teacher"
      columns={[
        ['EMPLOYEE CODE', t => <b>{t.employee_code || '—'}</b>],
        ['NAME', t => t.name],
        ['DESIGNATION', t => t.designation || '—'],
        ['PHONE', t => t.phone || '—'],
        ['EMAIL', t => t.email || '—'],
        ['STATUS', t => t.employment_status]
      ]}
      blank={{ employee_code: '', name: '', phone: '', email: '', date_of_birth: '', gender: '', address: '',
        photo_url: '', qualification: '', experience_years: '', designation: '', joining_date: '', employment_status: 'Active' }}
      fields={(f, set) => (
        <>
          <Field label="Employee code" value={f.employee_code} onChange={v => set('employee_code', v)} />
          <Field label="Full name" required value={f.name} onChange={v => set('name', v)} />
          <Field label="Phone number" type="tel" value={f.phone} onChange={v => set('phone', v)} />
          <Field label="Email address" type="email" value={f.email} onChange={v => set('email', v)} />
          <Field label="Date of birth" type="date" value={f.date_of_birth} onChange={v => set('date_of_birth', v)} />
          <Select label="Gender" placeholder="Select gender" value={f.gender} onChange={v => set('gender', v)}
            options={options(['Male', 'Female', 'Other', 'Prefer not to say'])} />
          <Field label="Qualification" value={f.qualification} onChange={v => set('qualification', v)} />
          <Field label="Experience (years)" type="number" value={f.experience_years} onChange={v => set('experience_years', v)} />
          <Field label="Designation" value={f.designation} onChange={v => set('designation', v)} />
          <Field label="Joining date" type="date" value={f.joining_date} onChange={v => set('joining_date', v)} />
          <Select label="Employment status" value={f.employment_status} onChange={v => set('employment_status', v)}
            options={options(['Active', 'On Leave', 'Resigned'])} />
          <Field label="Photo URL" value={f.photo_url} onChange={v => set('photo_url', v)} />
          <Field label="Address" value={f.address} onChange={v => set('address', v)} />
        </>
      )} />
  );
}
