
import { useEffect, useState } from 'react';
import {
  Plus, Search, Users, ShieldCheck, Pencil, Trash2,
  RotateCcw, LockKeyhole, UserCheck, UserX, X, AlertCircle
} from 'lucide-react';
import { api } from './api';

type Role = {
  id: string;
  name: string;
  is_system?: boolean;
};

type SchoolClass = {
  id: string;
  name: string;
  section?: string;
};

type Subject = {
  id: string;
  name: string;
};

type Assignment = {
  role_id: string;
  class_id: string;
  subject_id: string;
  expires_on: string;
};

type Account = {
  id: string;
  name: string;
  username: string;
  is_active: boolean;
  deleted_at?: string | null;
  roles?: Array<{
    id?: string;
    role_id?: string;
    name?: string;
    role_name?: string;
    class_id?: string | null;
    subject_id?: string | null;
    expires_on?: string | null;
  }>;
};

const emptyAssignment: Assignment = {
  role_id: '',
  class_id: '',
  subject_id: '',
  expires_on: ''
};

const styles = {
  input: {
    width: '100%',
    padding: '11px 12px',
    border: '1px solid var(--border, #dce2ea)',
    borderRadius: '9px',
    background: 'var(--surface, #fff)',
    color: 'inherit',
    fontSize: '14px',
    boxSizing: 'border-box' as const
  },
  label: {
    display: 'block',
    fontSize: '13px',
    fontWeight: 600,
    marginBottom: '7px'
  },
  button: {
    padding: '10px 14px',
    borderRadius: '9px',
    border: '1px solid var(--border, #dce2ea)',
    background: 'var(--surface, #fff)',
    color: 'inherit',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '7px',
    fontWeight: 600
  }
};

export default function UserManagement() {
  const [users, setUsers] = useState<Account[]>([]);
  const [deletedUsers, setDeletedUsers] = useState<Account[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);

  const [showRecycleBin, setShowRecycleBin] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [assignments, setAssignments] = useState<Assignment[]>([
    { ...emptyAssignment }
  ]);

  useEffect(() => {
    loadReferenceData();
  }, []);

  useEffect(() => {
    loadUsers();
  }, [showRecycleBin]);

  async function loadReferenceData() {
    try {
      const [roleData, classData, subjectData] = await Promise.all([
        api<Role[]>('/roles'),
        api<SchoolClass[]>('/classes'),
        api<Subject[]>('/subjects')
      ]);

      setRoles(roleData);
      setClasses(classData);
      setSubjects(subjectData);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function loadUsers() {
    setBusy(true);
    setError('');

    try {
      const data = await api<Account[]>(
        showRecycleBin ? '/users/recycle-bin' : '/users'
      );

      if (showRecycleBin) {
        setDeletedUsers(data);
      } else {
        setUsers(data);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function resetForm() {
    setName('');
    setUsername('');
    setPassword('');
    setAssignments([{ ...emptyAssignment }]);
    setEditing(null);
    setShowForm(false);
  }

  function openCreate() {
    setName('');
    setUsername('');
    setPassword('');
    setAssignments([{ ...emptyAssignment }]);
    setEditing(null);
    setError('');
    setShowForm(true);
  }

  function openEditRoles(account: Account) {
    const currentAssignments = (account.roles || []).map(item => ({
      role_id: item.role_id || item.id || '',
      class_id: item.class_id || '',
      subject_id: item.subject_id || '',
      expires_on: item.expires_on
        ? String(item.expires_on).slice(0, 10)
        : ''
    })).filter(item => item.role_id);

    setEditing(account);
    setName(account.name);
    setUsername(account.username);
    setPassword('');
    setAssignments(
      currentAssignments.length ? currentAssignments : [{ ...emptyAssignment }]
    );
    setError('');
    setShowForm(true);
  }

  function updateAssignment(
    index: number,
    field: keyof Assignment,
    value: string
  ) {
    setAssignments(current =>
      current.map((item, i) =>
        i === index ? { ...item, [field]: value } : item
      )
    );
  }

  function addAssignment() {
    setAssignments(current => [...current, { ...emptyAssignment }]);
  }

  function removeAssignment(index: number) {
    setAssignments(current =>
      current.length > 1
        ? current.filter((_, i) => i !== index)
        : current
    );
  }

  async function saveAccount(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!name.trim() || !username.trim()) {
      setError('Name and username are required.');
      return;
    }

    if (!editing && password.length < 12) {
      setError('The password must contain at least 12 characters.');
      return;
    }

    if (assignments.some(item => !item.role_id)) {
      setError('Please select a role for every assignment.');
      return;
    }

    const payloadAssignments = assignments.map(item => ({
      role_id: item.role_id,
      class_id: item.class_id || null,
      subject_id: item.subject_id || null,
      expires_on: item.expires_on || null
    }));

    setBusy(true);

    try {
      if (editing) {
        await api(`/users/${editing.id}/roles`, {
          method: 'PUT',
          body: JSON.stringify({ roles: payloadAssignments })
        });
        setSuccess('Role assignments updated successfully.');
      } else {
        await api('/users', {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim(),
            username: username.trim(),
            password,
            assignments: payloadAssignments
          })
        });
        setSuccess('User account created successfully.');
      }

      resetForm();
      await loadUsers();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(account: Account) {
    const action = account.is_active ? 'deactivate' : 'activate';

    if (!window.confirm(`Are you sure you want to ${action} ${account.name}?`)) {
      return;
    }

    setError('');
    setSuccess('');
    setBusy(true);

    try {
      await api(`/users/${account.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !account.is_active })
      });

      setSuccess(`Account ${action}d successfully.`);
      await loadUsers();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword(account: Account) {
    const newPassword = window.prompt(
      `Enter a new password for ${account.name} (minimum 12 characters):`
    );

    if (newPassword === null) return;

    if (newPassword.length < 12) {
      setError('The new password must contain at least 12 characters.');
      return;
    }

    setError('');
    setSuccess('');
    setBusy(true);

    try {
      await api(`/users/${account.id}/password`, {
        method: 'PATCH',
        body: JSON.stringify({ password: newPassword })
      });

      setSuccess('Password reset successfully.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteAccount(account: Account) {
    if (!window.confirm(
      `Move ${account.name} to the Recycle Bin? This will disable the account.`
    )) return;

    setError('');
    setSuccess('');
    setBusy(true);

    try {
      await api(`/users/${account.id}`, { method: 'DELETE' });
      setSuccess('Account moved to the Recycle Bin.');
      await loadUsers();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function restoreAccount(account: Account) {
    if (!window.confirm(`Restore ${account.name}?`)) return;

    setError('');
    setSuccess('');
    setBusy(true);

    try {
      await api(`/users/${account.id}/restore`, { method: 'POST' });
      setSuccess('Account restored successfully.');
      await loadUsers();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const visibleUsers = (showRecycleBin ? deletedUsers : users).filter(account => {
    const q = search.toLowerCase();

    return (
      account.name.toLowerCase().includes(q) ||
      account.username.toLowerCase().includes(q) ||
      (account.roles || []).some(role =>
        (role.name || role.role_name || '').toLowerCase().includes(q)
      )
    );
  });

  function roleNames(account: Account) {
    return (account.roles || [])
      .map(role => role.name || role.role_name || 'Assigned role')
      .join(', ') || 'No roles assigned';
  }

  function requiresClass(roleId: string) {
    const role = roles.find(item => item.id === roleId);
    return role?.name.toLowerCase() === 'class teacher';
  }

  function requiresSubject(roleId: string) {
    const role = roles.find(item => item.id === roleId);
    return role?.name.toLowerCase() === 'subject teacher';
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <section className="stats">
        <div className="stat-card">
          <div className="stat-icon blue"><Users /></div>
          <div>
            <small>Total accounts</small>
            <strong>{users.length}</strong>
            <span>Active and inactive accounts</span>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon blue"><UserCheck /></div>
          <div>
            <small>Active accounts</small>
            <strong>{users.filter(user => user.is_active).length}</strong>
            <span>Currently enabled</span>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon blue"><ShieldCheck /></div>
          <div>
            <small>Available roles</small>
            <strong>{roles.length}</strong>
            <span>Role types in your school</span>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>{showRecycleBin ? 'User Recycle Bin' : 'User accounts'}</h2>
            <p>
              {showRecycleBin
                ? 'Restore accounts that were previously deleted.'
                : 'Create and manage login accounts, roles and access.'}
            </p>
          </div>

          {!showRecycleBin && (
            <button className="primary" onClick={openCreate}>
              <Plus size={17} /> Create user
            </button>
          )}
        </div>

        {error && (
          <div className="alert">
            <AlertCircle size={16} /> {error}
          </div>
        )}

        {success && (
          <div className="alert" style={{ color: '#16794b' }}>
            {success}
          </div>
        )}

        <div style={{
          display: 'flex',
          gap: 10,
          flexWrap: 'wrap',
          alignItems: 'center',
          margin: '18px 0'
        }}>
          <div className="search-box" style={{ flex: 1, minWidth: 220 }}>
            <Search size={17} />
            <input
              placeholder="Search by name, username or role..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>

          <button
            className="secondary"
            onClick={() => {
              setShowRecycleBin(value => !value);
              setSearch('');
              setError('');
              setSuccess('');
            }}
          >
            {showRecycleBin
              ? <><Users size={16} /> Active accounts</>
              : <><Trash2 size={16} /> Recycle Bin</>}
          </button>
        </div>

        {busy ? (
          <p className="muted">Loading accounts…</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>NAME</th>
                  <th>USERNAME</th>
                  <th>ASSIGNED ROLES</th>
                  {!showRecycleBin && <th>STATUS</th>}
                  <th>ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {visibleUsers.map(account => (
                  <tr key={account.id}>
                    <td><b>{account.name}</b></td>
                    <td>{account.username}</td>
                    <td>{roleNames(account)}</td>
                    {!showRecycleBin && (
                      <td>
                        <span className="subject-pill">
                          {account.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                    )}
                    <td>
                      <div className="row-actions">
                        {showRecycleBin ? (
                          <button
                            title="Restore account"
                            onClick={() => restoreAccount(account)}
                            disabled={busy}
                          >
                            <RotateCcw size={16} />
                          </button>
                        ) : (
                          <>
                            <button
                              title="Edit role assignments"
                              onClick={() => openEditRoles(account)}
                              disabled={busy}
                            >
                              <Pencil size={16} />
                            </button>

                            <button
                              title="Reset password"
                              onClick={() => resetPassword(account)}
                              disabled={busy}
                            >
                              <LockKeyhole size={16} />
                            </button>

                            <button
                              title={account.is_active ? 'Deactivate account' : 'Activate account'}
                              onClick={() => changeStatus(account)}
                              disabled={busy}
                            >
                              {account.is_active
                                ? <UserX size={16} />
                                : <UserCheck size={16} />}
                            </button>

                            <button
                              className="danger"
                              title="Move to Recycle Bin"
                              onClick={() => deleteAccount(account)}
                              disabled={busy}
                            >
                              <Trash2 size={16} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {visibleUsers.length === 0 && (
              <div className="empty-state">
                {showRecycleBin
                  ? 'The Recycle Bin is empty.'
                  : 'No user accounts found. Create the first account to get started.'}
              </div>
            )}
          </div>
        )}
      </section>

      {showForm && (
        <div className="modal-backdrop">
          <form className="modal" onSubmit={saveAccount}>
            <div className="modal-head">
              <div>
                <h2>{editing ? 'Edit role assignments' : 'Create user account'}</h2>
                <p>
                  {editing
                    ? 'Update this account’s assigned roles and scopes.'
                    : 'Create an individual login and assign school roles.'}
                </p>
              </div>

              <button
                type="button"
                className="icon-btn"
                onClick={resetForm}
              >
                <X />
              </button>
            </div>

            <div style={{ display: 'grid', gap: 15 }}>
              <label>
                <span style={styles.label}>Full name</span>
                <input
                  style={styles.input}
                  value={name}
                  onChange={e => setName(e.target.value)}
                  required
                  disabled={Boolean(editing)}
                />
              </label>

              <label>
                <span style={styles.label}>Username</span>
                <input
                  style={styles.input}
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                  required
                  disabled={Boolean(editing)}
                />
              </label>

              {!editing && (
                <label>
                  <span style={styles.label}>Initial password (minimum 12 characters)</span>
                  <input
                    style={styles.input}
                    type="password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    minLength={12}
                    required
                    autoComplete="new-password"
                  />
                </label>
              )}

              <div>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                  marginBottom: 12
                }}>
                  <b>Role assignments</b>
                  <button
                    type="button"
                    style={styles.button}
                    onClick={addAssignment}
                  >
                    <Plus size={15} /> Add role
                  </button>
                </div>

                {assignments.map((item, index) => (
                  <div
                    key={index}
                    style={{
                      border: '1px solid var(--border, #dce2ea)',
                      borderRadius: 10,
                      padding: 13,
                      marginBottom: 10,
                      display: 'grid',
                      gap: 11
                    }}
                  >
                    <div style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center'
                    }}>
                      <b style={{ fontSize: 13 }}>Assignment {index + 1}</b>
                      {assignments.length > 1 && (
                        <button
                          type="button"
                          style={styles.button}
                          onClick={() => removeAssignment(index)}
                        >
                          <X size={15} /> Remove
                        </button>
                      )}
                    </div>

                    <label>
                      <span style={styles.label}>Role</span>
                      <select
                        style={styles.input}
                        value={item.role_id}
                        onChange={e => updateAssignment(index, 'role_id', e.target.value)}
                        required
                      >
                        <option value="">Select a role</option>
                        {roles.map(role => (
                          <option key={role.id} value={role.id}>{role.name}</option>
                        ))}
                      </select>
                    </label>

                    {requiresClass(item.role_id) && (
                      <label>
                        <span style={styles.label}>Assigned class</span>
                        <select
                          style={styles.input}
                          value={item.class_id}
                          onChange={e => updateAssignment(index, 'class_id', e.target.value)}
                          required
                        >
                          <option value="">Select a class</option>
                          {classes.map(schoolClass => (
                            <option key={schoolClass.id} value={schoolClass.id}>
                              {schoolClass.name}{schoolClass.section ? ` - ${schoolClass.section}` : ''}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    {requiresSubject(item.role_id) && (
                      <label>
                        <span style={styles.label}>Assigned subject</span>
                        <select
                          style={styles.input}
                          value={item.subject_id}
                          onChange={e => updateAssignment(index, 'subject_id', e.target.value)}
                          required
                        >
                          <option value="">Select a subject</option>
                          {subjects.map(subject => (
                            <option key={subject.id} value={subject.id}>
                              {subject.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    <label>
                      <span style={styles.label}>Role expiry date (optional)</span>
                      <input
                        style={styles.input}
                        type="date"
                        value={item.expires_on}
                        onChange={e => updateAssignment(index, 'expires_on', e.target.value)}
                      />
                    </label>
                  </div>
                ))}
              </div>
            </div>

            <div className="modal-foot">
              <button
                type="button"
                className="secondary"
                onClick={resetForm}
              >
                Cancel
              </button>
              <button className="primary" disabled={busy}>
                {busy ? 'Saving…' : editing ? 'Save role assignments' : 'Create account'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
