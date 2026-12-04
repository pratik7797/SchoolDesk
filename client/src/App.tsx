import { FormEvent, useEffect, useState } from 'react';
import {
  BookOpen, CalendarCheck, CalendarDays, ClipboardList, GraduationCap, LayoutDashboard, LogOut,
  Menu, Search, Trophy, ArrowUpCircle, Settings as SettingsIcon, ShieldCheck, Users, UserCog, X, LockKeyhole, Eye, EyeOff, AlertCircle
} from 'lucide-react';
import { api, can, getToken, login, logout, User } from './api';
import UserManagement from './UserManagement';
import Students from './pages/Students';
import Teachers from './pages/Teachers';
import Marks from './pages/Marks';
import Results from './pages/Results';
import Promote from './pages/Promote';
import Attendance from './pages/Attendance';
import { Classes, Subjects, Timetable } from './pages/Academics';
import Roles from './pages/Roles';
import Settings from './pages/Settings';
import { useLoad } from './ui';

type Item = { label: string; icon: typeof Users; show: (u: User) => boolean };

const module = (name: string, permission: string) => (u: User) => u.settings.modules[name] && can(u, permission);
const principal = (u: User) => u.roles.includes('Principal');

const nav: Item[] = [
  { label: 'Dashboard', icon: LayoutDashboard, show: () => true },
  { label: 'Students', icon: GraduationCap, show: u => can(u, 'students.view') },
  { label: 'Marks', icon: ClipboardList, show: module('marks', 'marks.view') },
  { label: 'Results', icon: Trophy, show: module('marks', 'marks.view') },
  { label: 'Attendance', icon: CalendarCheck, show: module('attendance', 'attendance.view') },
  { label: 'Teachers', icon: Users, show: u => can(u, 'teachers.view') },
  { label: 'Classes & Sections', icon: BookOpen, show: u => can(u, 'classes.view') },
  { label: 'Subjects', icon: BookOpen, show: u => can(u, 'subjects.view') },
  { label: 'Timetable', icon: CalendarDays, show: module('timetable', 'timetable.view') },
  { label: 'Promote Students', icon: ArrowUpCircle, show: principal },
  { label: 'Roles & Permissions', icon: ShieldCheck, show: principal },
  { label: 'User Management', icon: UserCog, show: principal },
  { label: 'Settings', icon: SettingsIcon, show: () => true }
];

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(Boolean(getToken()));
  const [active, setActive] = useState('Dashboard');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!getToken()) return;
    api<User>('/me')
      .then(setUser)
      .catch(() => logout())
      .finally(() => setChecking(false));
  }, []);

  // Pick up permission or module changes whenever the user changes screen.
  useEffect(() => {
    if (user) api<User>('/me').then(setUser).catch(() => undefined);
  }, [active]);

  async function handleLogin(username: string, password: string) {
    setError('');
    try {
      setUser(await login(username, password));
      setActive('Dashboard');
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (checking) {
    return (
      <div className="loading-screen">
        <div className="loading-mark"><GraduationCap /></div>
        <b>SchoolDesk</b>
        <span>Checking your secure session…</span>
      </div>
    );
  }

  if (!user) return <LoginScreen onLogin={handleLogin} error={error} />;

  const items = nav.filter(item => item.show(user));
  const page = items.some(i => i.label === active) ? active : 'Dashboard';

  function go(label: string) {
    setActive(label);
    setMobileOpen(false);
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><GraduationCap size={23} /></div>
          <div><b>SchoolDesk</b><small>STUDENT MANAGEMENT</small></div>
          <button className="mobile-close" aria-label="Close menu" onClick={() => setMobileOpen(false)}><X /></button>
        </div>
        <div className="school-switch">
          <div className="school-avatar">{user.settings.school_name.slice(0, 1).toUpperCase()}</div>
          <div><b>{user.settings.school_name}</b><small>Academic year {user.settings.academic_year}</small></div>
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav>
          {items.map(item => (
            <button key={item.label} className={`nav-item ${page === item.label ? 'active' : ''}`} onClick={() => go(item.label)}>
              <item.icon size={18} /><span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="profile">
            <div className="avatar">{user.name.slice(0, 1).toUpperCase()}</div>
            <div><b>{user.name}</b><small>{user.roles.join(', ') || 'No assigned role'}</small></div>
            <button title="Log out" onClick={() => { logout(); setUser(null); }}><LogOut size={17} /></button>
          </div>
        </div>
      </aside>

      {mobileOpen && <div className="scrim" onClick={() => setMobileOpen(false)} />}

      <main className="main">
        <header className="topbar">
          <button className="mobile-menu" aria-label="Open menu" onClick={() => setMobileOpen(true)}><Menu /></button>
          <div className="crumb">Workspace <span>/</span> <b>{page}</b></div>
          <div className="top-actions">
            {can(user, 'students.view') && (
              <button className="icon-btn" title="Search students" onClick={() => go('Students')}><Search size={18} /></button>
            )}
          </div>
        </header>
        <div className="page">
          <div className="welcome-row">
            <div>
              <div className="eyebrow">{user.settings.school_name.toUpperCase()}</div>
              <h1>{page === 'Dashboard' ? `Welcome, ${user.name}` : page}</h1>
            </div>
          </div>
          {page === 'Dashboard' && <Dashboard user={user} items={items} go={go} />}
          {page === 'Students' && <Students user={user} />}
          {page === 'Marks' && <Marks user={user} />}
          {page === 'Results' && <Results user={user} />}
          {page === 'Promote Students' && <Promote />}
          {page === 'Attendance' && <Attendance user={user} />}
          {page === 'Teachers' && <Teachers user={user} />}
          {page === 'Classes & Sections' && <Classes user={user} />}
          {page === 'Subjects' && <Subjects user={user} />}
          {page === 'Timetable' && <Timetable user={user} />}
          {page === 'Roles & Permissions' && <Roles />}
          {page === 'User Management' && <UserManagement />}
          {page === 'Settings' && <Settings user={user} onSaved={settings => setUser({ ...user, settings })} />}
        </div>
        <footer>SchoolDesk · Student Management System</footer>
      </main>
    </div>
  );
}

function Dashboard({ user, items, go }: { user: User; items: Item[]; go: (label: string) => void }) {
  const students = useLoad<any[]>(can(user, 'students.view') ? '/students' : null, []);
  const teachers = useLoad<any[]>(can(user, 'teachers.view') ? '/teachers' : null, []);
  const classes = useLoad<any[]>(can(user, 'classes.view') ? '/classes' : null, []);
  const count = (list: { loading: boolean; data: any[] }) =>
    list.loading ? '…' : list.data.length >= 1000 ? '1000+' : String(list.data.length);

  return (
    <>
      <section className="stats">
        <Stat icon={<GraduationCap />} label="Students" value={count(students)} />
        <Stat icon={<Users />} label="Teachers" value={count(teachers)} />
        <Stat icon={<BookOpen />} label="Classes" value={count(classes)} />
        <Stat icon={<ShieldCheck />} label="Signed in as" value={user.roles[0] || 'Unassigned'} />
      </section>
      <div className="panel">
        <div className="panel-head"><div><h2>Quick actions</h2></div></div>
        <div className="quick-grid">
          {items.filter(i => i.label !== 'Dashboard').map(i => (
            <button key={i.label} className="quick-action" onClick={() => go(i.label)}>
              <span><i.icon size={18} /></span><b>{i.label}</b><span className="arrow">↗</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

function LoginScreen({
  onLogin,
  error
}: {
  onLogin: (u: string, p: string) => void;
  error: string;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    Promise.resolve(onLogin(username, password)).finally(() => setBusy(false));
  }

  return (
    <div className="login-screen">
      <div className="login-decoration">
        <div className="login-orbit orbit-one" />
        <div className="login-orbit orbit-two" />
        <div className="login-brand">
          <div className="brand-mark"><GraduationCap size={25} /></div>
          <div>
            <b>SchoolDesk</b>
            <small>STUDENT MANAGEMENT</small>
          </div>
        </div>

        <div className="login-message">
          <span>ONE WORKSPACE. YOUR WHOLE SCHOOL.</span>
          <h1>Make every school day<br />run a little smoother.</h1>
          <p>
            Manage students, teachers, timetables and school operations
            with clear, role-based access.
          </p>
        </div>

        <div className="login-footer">
          A connected workspace for your school.
        </div>
      </div>

      <div className="login-form-side">
        <form className="login-card" onSubmit={submit}>
          <div className="login-icon"><LockKeyhole /></div>
          <h2>Welcome back</h2>
          <p>Sign in to your school workspace.</p>

          {error && (
            <div className="alert">
              <AlertCircle size={15} /> {error}
            </div>
          )}

          <label className="field">
            <span>Username</span>
            <input
              autoComplete="username"
              value={username}
              onChange={e => setUsername(e.target.value)}
              required
            />
          </label>

          <label className="field password-field">
            <span>Password</span>
            <div>
              <input
                type={show ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
              />
              <button type="button" onClick={() => setShow(!show)}>
                {show ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </label>

          <button className="primary login-submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in securely'}
          </button>

          <small className="login-note">
            Your account access is managed by your school Principal.
          </small>
        </form>
      </div>
    </div>
  );
}

function Stat({ icon, label, value }: { icon: JSX.Element; label: string; value: string }) {
  return (
    <div className="stat-card">
      <div className="stat-icon blue">{icon}</div>
      <div><small>{label}</small><strong>{value}</strong></div>
    </div>
  );
}
