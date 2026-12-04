
// By default the API is on the same computer that served the page (port 4100),
// so the app also works from a phone on the same network.
const API_URL = import.meta.env.VITE_API_URL ||
  `${window.location.protocol}//${window.location.hostname}:4100/api`;

export type User = {
  id: string;
  name: string;
  username?: string;
  roles: string[];
  grants: { key: string; class_id: string | null; subject_id: string | null }[];
  overrides: Record<string, boolean>;
  settings: Settings;
};

export type Settings = {
  school_name: string;
  academic_year: string;
  modules: Record<string, boolean>;
  pass_percent: string | number;
};

// Mirrors the server rule. It only decides which buttons to show; the server enforces access.
export function can(
  user: User,
  permission: string,
  target?: { classId?: string | null; subjectId?: string | null }
) {
  if (!user.roles.length) return false;
  if (permission in user.overrides) return user.overrides[permission];
  return user.grants.some(g =>
    (g.key === '*' || g.key === permission) &&
    (!target ||
      ((!g.class_id || g.class_id === target.classId) &&
        (!g.subject_id || g.subject_id === target.subjectId)))
  );
}

export function getToken() {
  return sessionStorage.getItem('schooldesk_token');
}

export async function api<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken();

  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });

  if (response.status === 204) return undefined as T;

  const payload = await response.json().catch(() => ({}));

  // An expired session goes back to the sign-in screen.
  if (response.status === 401 && token && path !== '/auth/login') {
    logout();
    window.location.reload();
  }

  if (!response.ok) {
    throw new Error(payload.error || `Request failed (${response.status})`);
  }

  return payload as T;
}

export async function login(username: string, password: string) {
  const result = await api<{ token: string }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });

  sessionStorage.setItem('schooldesk_token', result.token);

  try {
    // Load the complete user profile, including assigned roles.
    return await api<User>('/me');
  } catch (error) {
    logout();
    throw error;
  }
}

export function logout() {
  sessionStorage.removeItem('schooldesk_token');
}
