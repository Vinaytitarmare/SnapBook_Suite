const TOKEN_KEY = 'snapbook_auth_token';
const USER_KEY = 'snapbook_auth_user';

export const authStorage = {
  getToken() {
    return localStorage.getItem(TOKEN_KEY) || '';
  },
  getUser() {
    try {
      const raw = localStorage.getItem(USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  setSession(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  },
  clearSession() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  }
};

async function apiRequest(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const activeToken = token !== undefined ? token : authStorage.getToken();
  if (activeToken) {
    headers.Authorization = `Bearer ${activeToken}`;
  }

  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  register(email, password, name) {
    return apiRequest('/api/auth/register', {
      method: 'POST',
      body: { email, password, name },
      token: ''
    });
  },
  login(email, password) {
    return apiRequest('/api/auth/login', {
      method: 'POST',
      body: { email, password },
      token: ''
    });
  },
  me() {
    return apiRequest('/api/auth/me');
  },
  getCards() {
    return apiRequest('/api/cards');
  },
  saveCard(card) {
    return apiRequest('/api/cards', {
      method: 'POST',
      body: { card }
    });
  },
  updateCard(id, patch) {
    return apiRequest(`/api/cards/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: patch
    });
  },
  deleteCard(id) {
    return apiRequest(`/api/cards/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
  },
  syncCards(cards) {
    return apiRequest('/api/cards/sync', {
      method: 'POST',
      body: { cards }
    });
  }
};
