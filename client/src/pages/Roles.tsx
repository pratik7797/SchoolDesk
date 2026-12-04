import { useState } from 'react';
import { api } from '../api';
import { Alert, Panel, Select, useAction, useLoad } from '../ui';

type Role = { id: string; name: string; is_system: boolean; permissions: string[] };

export default function Roles() {
  const roles = useLoad<Role[]>('/roles', []);
  const catalog = useLoad<Record<string, string[]>>('/permissions', {});
  const users = useLoad<any[]>('/users', []);
  const [roleId, setRoleId] = useState('');
  const [userId, setUserId] = useState('');
  const [newRole, setNewRole] = useState('');
  const overrides = useLoad<Record<string, boolean>>(userId ? `/permissions/users/${userId}` : null, {});
  const action = useAction();
  const role = roles.data.find(r => r.id === roleId);

  const send = (path: string, method: string, body?: unknown) =>
    action.run(async () => {
      await api(path, { method, body: body ? JSON.stringify(body) : undefined });
      roles.reload();
      overrides.reload();
    });

  const toggle = (r: Role, key: string, on: boolean) =>
    send(`/roles/${r.id}/permissions`, 'PUT',
      { permissions: on ? [...r.permissions, key] : r.permissions.filter(k => k !== key) });

  const rows = Object.entries(catalog.data);

  return (
    <>
      <Alert message={roles.error || catalog.error || users.error || overrides.error || action.error} />
      <Panel title="Role permissions" hint="Changes are saved immediately. Class and Subject Teachers can only edit their own class or subject.">
        <div className="form-grid">
          <Select label="Role" placeholder="Select role" value={roleId} onChange={setRoleId}
            options={roles.data.filter(r => r.name !== 'Principal').map(r => [r.id, r.name])} />
          <form className="inline-form" onSubmit={async e => {
            e.preventDefault();
            if (await send('/roles', 'POST', { name: newRole })) setNewRole('');
          }}>
            <label className="field"><span>New custom role</span>
              <input value={newRole} required onChange={e => setNewRole(e.target.value)} /></label>
            <button className="secondary" disabled={action.busy}>Create</button>
          </form>
        </div>
        {role && (
          <>
            <div className="permissions">
              {rows.map(([module, actions]) => (
                <fieldset key={module}>
                  <legend>{module}</legend>
                  {actions.map(a => (
                    <label key={a}>
                      <input type="checkbox" disabled={action.busy} checked={role.permissions.includes(`${module}.${a}`)}
                        onChange={e => toggle(role, `${module}.${a}`, e.target.checked)} /> {a}
                    </label>
                  ))}
                </fieldset>
              ))}
            </div>
            {!role.is_system && (
              <div className="modal-foot">
                <button className="delete-btn" onClick={async () => {
                  if (window.confirm(`Delete the role "${role.name}"?`) && await send(`/roles/${role.id}`, 'DELETE')) setRoleId('');
                }}>Delete role</button>
              </div>
            )}
          </>
        )}
      </Panel>
      <Panel title="Individual exceptions" hint="Give or remove one permission for one person. 'Allow' applies to every class and subject.">
        <div className="form-grid">
          <Select label="Account" placeholder="Select account" value={userId} onChange={setUserId}
            options={users.data.filter(u => !u.roles.some((r: any) => r.role_name === 'Principal'))
              .map(u => [u.id, `${u.name} (${u.username})`])} />
        </div>
        {userId && (
          <div className="permissions">
            {rows.map(([module, actions]) => (
              <fieldset key={module}>
                <legend>{module}</legend>
                {actions.map(a => {
                  const key = `${module}.${a}`;
                  const value = key in overrides.data ? String(overrides.data[key]) : '';
                  return (
                    <label key={a} className="override">
                      {a}
                      <select value={value} disabled={action.busy} onChange={e => send(`/permissions/users/${userId}`, 'PUT',
                        { permission_key: key, allowed: e.target.value === '' ? null : e.target.value === 'true' })}>
                        <option value="">From role</option>
                        <option value="true">Allow</option>
                        <option value="false">Block</option>
                      </select>
                    </label>
                  );
                })}
              </fieldset>
            ))}
          </div>
        )}
      </Panel>
    </>
  );
}
