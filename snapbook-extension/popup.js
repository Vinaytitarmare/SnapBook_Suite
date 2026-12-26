const SETTINGS_KEY = 'snapbook_settings';
const POSTS_KEY = 'snapbook_posts';
const AUTH_KEY = 'snapbook_auth';
const DEFAULT_MODEL = 'gemini-2.0-flash';
const DEFAULT_WEB_URL =
  (globalThis.SNAPBOOK_CONFIG && globalThis.SNAPBOOK_CONFIG.DEFAULT_WEB_URL) ||
  'http://localhost:5173';

let authSession = { token: '', user: null };

const PLATFORM_COLORS = {
  youtube: '#B42318',
  linkedin: '#1D4E89',
  instagram: '#9D174D',
  medium: '#2F5D50',
  twitter: '#334155',
  web: '#5C5850'
};

let pageMeta = {
  url: '',
  domain: '',
  platform: 'web',
  title: '',
  description: '',
  selection: ''
};

let settings = {
  apiKey: '',
  model: DEFAULT_MODEL,
  webAppUrl: DEFAULT_WEB_URL
};

const $ = (id) => document.getElementById(id);

function getDomain(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return 'webpage';
  }
}

function getYoutubeVideoId(url) {
  const regExp = /^.*(youtu\.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=|shorts\/)([^#&?]*).*/;
  const match = (url || '').match(regExp);
  return match && match[2] && match[2].length === 11 ? match[2] : null;
}

function detectPlatform(url) {
  const domain = getDomain(url);
  if (getYoutubeVideoId(url) || domain.includes('youtube.com') || domain.includes('youtu.be')) {
    return 'youtube';
  }
  if (domain.includes('linkedin.com')) return 'linkedin';
  if (domain.includes('instagram.com')) return 'instagram';
  if (domain.includes('medium.com')) return 'medium';
  if (domain.includes('twitter.com') || domain.includes('x.com')) return 'twitter';
  return 'web';
}

function createId() {
  return Math.random().toString(36).substring(2, 11) + Date.now().toString(36);
}

function normalizeUrl(raw) {
  return (raw || '').trim().replace(/\/+$/, '') || DEFAULT_WEB_URL;
}

function showStatus(elId, text, isWarn = false) {
  const el = $(elId);
  el.textContent = text;
  el.classList.toggle('warn', isWarn);
  el.hidden = false;
}

function updateSaveButtonLabel() {
  $('saveBtn').textContent = settings.apiKey ? 'Save & Summarize' : 'Save to Snapbook';
}

function highlightModelPreset(model) {
  document.querySelectorAll('.preset').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.model === model);
  });
}

function switchView(view) {
  const inSettings = view === 'settings';
  const inAccount = view === 'account';
  const inSubView = inSettings || inAccount;

  $('tabBar').hidden = inSubView;
  $('saveView').hidden = view !== 'save';
  $('savedView').hidden = view !== 'saved';
  $('settingsView').hidden = !inSettings;
  $('accountView').hidden = !inAccount;
  $('settingsBtn').classList.toggle('active', inSettings);

  $('accountBtn').hidden = view !== 'save';

  document.querySelectorAll('.tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === view);
  });

  if (view === 'saved') {
    renderSavedList();
  }
  if (inSettings) {
    $('settingsStatus').hidden = true;
    highlightModelPreset($('modelInput').value.trim());
  }
  if (inAccount) {
    $('authStatus').hidden = true;
    renderAuthState();
  }
}

async function getStoredPosts() {
  const res = await chrome.storage.local.get([POSTS_KEY]);
  return Array.isArray(res[POSTS_KEY]) ? res[POSTS_KEY] : [];
}

async function refreshSavedCount() {
  if (!authSession?.token) {
    $('savedCount').textContent = '0';
    return;
  }
  const posts = await getStoredPosts();
  $('savedCount').textContent = String(posts.length);
}

async function loadAuth() {
  const res = await chrome.storage.local.get([AUTH_KEY]);
  authSession = res[AUTH_KEY] || { token: '', user: null };
  renderAuthState();
}

function renderAuthState() {
  const signedIn = Boolean(authSession?.token && authSession?.user?.email);
  $('authSignedOut').hidden = signedIn;
  $('authSignedIn').hidden = !signedIn;
  $('accountDot').hidden = !signedIn;
  if (signedIn) {
    $('accountEmailText').textContent = authSession.user.email;
  }
}

async function clearAuth() {
  authSession = { token: '', user: null };
  await chrome.storage.local.remove([AUTH_KEY, POSTS_KEY]);
  await new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'SNAPBOOK_PUSH_POSTS', posts: [] }, () => resolve());
  });
  renderAuthState();
  await refreshSavedCount();
}

function getApiBase() {
  const url = normalizeUrl(settings.webAppUrl);
  try {
    return new URL(url).origin;
  } catch {
    return DEFAULT_WEB_URL;
  }
}

async function cloudRequest(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const activeToken = token !== undefined ? token : authSession.token;
  if (activeToken) {
    headers.Authorization = `Bearer ${activeToken}`;
  }
  const res = await fetch(`${getApiBase()}${path}`, {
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

async function handleAuth(mode) {
  const email = $('authEmailInput').value.trim();
  const password = $('authPasswordInput').value;
  if (!email || !password) {
    showStatus('authStatus', 'Enter both email and password.', true);
    return;
  }

  $('loginBtn').disabled = true;
  $('registerBtn').disabled = true;
  $('authStatus').hidden = true;

  try {
    const path = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
    const data = await cloudRequest(path, {
      method: 'POST',
      body: { email, password },
      token: ''
    });

    authSession = { token: data.token, user: data.user };
    await chrome.storage.local.set({ [AUTH_KEY]: authSession });
    $('authPasswordInput').value = '';
    renderAuthState();

    const cloudData = await cloudRequest('/api/cards', { token: data.token }).catch(() => null);
    const userCards = Array.isArray(cloudData?.cards) ? cloudData.cards : [];
    await new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: 'SNAPBOOK_PUSH_POSTS', posts: userCards }, () => resolve());
    });
    await refreshSavedCount();
    showStatus('authStatus', `Signed in as ${data.user.email}`);
  } catch (err) {
    showStatus('authStatus', err.message || 'Sign in failed.', true);
  } finally {
    $('loginBtn').disabled = false;
    $('registerBtn').disabled = false;
  }
}

async function loadSettings() {
  const res = await chrome.storage.local.get([SETTINGS_KEY]);
  settings = {
    apiKey: res[SETTINGS_KEY]?.apiKey || '',
    model: res[SETTINGS_KEY]?.model || DEFAULT_MODEL,
    webAppUrl: res[SETTINGS_KEY]?.webAppUrl || DEFAULT_WEB_URL
  };
  $('apiKeyInput').value = settings.apiKey;
  $('modelInput').value = settings.model;
  $('webUrlInput').value = settings.webAppUrl;
  highlightModelPreset(settings.model);
  updateSaveButtonLabel();
}

async function captureActiveTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url || !/^https?:\/\//i.test(tab.url)) {
      $('platformBadge').textContent = 'PAGE';
      $('pageDomain').textContent = 'unsupported';
      $('pageTitle').textContent = 'Open a standard webpage (http/https) to save it.';
      $('saveBtn').disabled = true;
      return;
    }

    const domain = getDomain(tab.url);
    const platform = detectPlatform(tab.url);
    pageMeta = {
      url: tab.url,
      domain,
      platform,
      title: tab.title || domain,
      description: '',
      selection: ''
    };

    const badge = $('platformBadge');
    badge.textContent = platform.toUpperCase();
    badge.style.color = PLATFORM_COLORS[platform] || '#5C5850';
    $('pageDomain').textContent = domain;
    $('pageTitle').textContent = pageMeta.title;

    if (tab.id) {
      try {
        const [{ result }] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => {
            const meta = (sel) =>
              document.querySelector(sel)?.getAttribute('content')?.trim() || '';
            return {
              title:
                meta('meta[property="og:title"]') ||
                meta('meta[name="twitter:title"]') ||
                document.title ||
                '',
              description:
                meta('meta[property="og:description"]') ||
                meta('meta[name="description"]') ||
                meta('meta[name="twitter:description"]') ||
                '',
              selection: (window.getSelection?.()?.toString() || '').trim().slice(0, 400)
            };
          }
        });

        if (result) {
          if (result.title) {
            pageMeta.title = result.title;
            $('pageTitle').textContent = result.title;
          }
          if (result.description) pageMeta.description = result.description;
          if (result.selection) pageMeta.selection = result.selection;
        }
      } catch {
      }
    }
  } catch (err) {
    console.error('Tab capture failed:', err);
  }
}

async function summarizeWithGemini(meta, userNote) {
  const model = (settings.model || DEFAULT_MODEL).trim();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${settings.apiKey}`;
  const prompt = `
You are a smart content organizer. Analyze the following webpage bookmark and return ONLY valid JSON.

URL: ${meta.url}
Platform: ${meta.platform}
Title: ${meta.title}
Description: ${meta.description || `Saved from ${meta.domain}`}
Highlighted Text: ${meta.selection || 'None'}
User Note: ${userNote || 'None'}

JSON Schema:
{
  "name": "Clean, concise title",
  "platform": "youtube" | "linkedin" | "instagram" | "medium" | "twitter" | "web",
  "summary": "A concise 2-to-3 sentence summary of this content.",
  "emotion": "Single word mood paired with one emoji (e.g. Educational 💡)",
  "keywords": ["tag1", "tag2", "tag3"],
  "timestamps": [
    { "time": "MM:SS", "seconds": 0, "label": "Section topic" }
  ]
}
If platform is NOT youtube, return [] for timestamps.
`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.2
      }
    })
  });

  if (!response.ok) {
    throw new Error(`Gemini error (${response.status})`);
  }
  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Invalid Gemini response');
  return JSON.parse(text.trim());
}

async function handleSave() {
  if (!pageMeta.url) return;
  if (!authSession?.token) {
    switchView('account');
    showStatus('authStatus', 'Sign in to save pages to your account.', true);
    return;
  }

  const userNote = $('noteInput').value.trim();
  const btn = $('saveBtn');
  btn.disabled = true;
  btn.textContent = settings.apiKey ? 'Summarizing...' : 'Saving...';
  $('saveStatus').hidden = true;

  try {
    let card = {
      id: createId(),
      url: pageMeta.url,
      name: pageMeta.title || pageMeta.domain,
      platform: pageMeta.platform,
      summary:
        pageMeta.description ||
        pageMeta.selection ||
        `Saved from ${pageMeta.domain}.`,
      emotion: 'Saved 🔖',
      keywords: [pageMeta.platform],
      timestamps: [],
      userNote,
      isStarred: false,
      isQueued: false,
      createdAt: new Date().toISOString()
    };

    let warnMessage = '';
    if (settings.apiKey) {
      try {
        const ai = await summarizeWithGemini(pageMeta, userNote);
        card = {
          ...card,
          name: ai.name || card.name,
          platform: ai.platform || pageMeta.platform,
          summary: ai.summary || card.summary,
          emotion: ai.emotion || 'Curious 🤔',
          keywords:
            Array.isArray(ai.keywords) && ai.keywords.length
              ? ai.keywords
              : card.keywords,
          timestamps: Array.isArray(ai.timestamps) ? ai.timestamps : []
        };
      } catch (err) {
        console.warn('Gemini failed:', err);
        card.isQueued = true;
        card.emotion = 'Queued ⏳';
        warnMessage = 'Saved without AI summary (check API key/model in Settings).';
      }
    }

    await new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: 'SNAPBOOK_ADD_POST', post: card }, () => resolve());
    });

    if (authSession.token) {
      try {
        await cloudRequest('/api/cards', { method: 'POST', body: { card } });
      } catch (err) {
        if (err.status === 401) {
          await clearAuth();
          warnMessage = 'Saved locally — session expired. Sign in again in Settings.';
        } else {
          warnMessage = warnMessage || 'Saved locally (cloud sync unavailable).';
        }
      }
    }

    await refreshSavedCount();
    $('noteInput').value = '';
    showStatus(
      'saveStatus',
      warnMessage ||
        (authSession.token
          ? settings.apiKey
            ? 'Saved, summarized & synced!'
            : 'Saved & synced to Supabase!'
          : settings.apiKey
          ? 'Saved & summarized!'
          : 'Saved to Snapbook!'),
      Boolean(warnMessage)
    );
    btn.textContent = 'Saved ✓';
    setTimeout(() => {
      btn.disabled = false;
      updateSaveButtonLabel();
    }, 1000);
  } catch (err) {
    showStatus('saveStatus', `Failed to save: ${err.message}`, true);
    btn.disabled = false;
    updateSaveButtonLabel();
  }
}

async function renderSavedList() {
  const container = $('savedList');
  if (!authSession?.token) {
    container.innerHTML =
      '<div class="empty-state">Sign in using the user icon on the Save tab to view your saved pages.</div>';
    return;
  }

  try {
    const data = await cloudRequest('/api/cards');
    if (Array.isArray(data.cards)) {
      await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          { type: 'SNAPBOOK_PUSH_POSTS', posts: data.cards },
          () => resolve()
        );
      });
      await refreshSavedCount();
    }
  } catch (err) {
    if (err.status === 401) {
      await clearAuth();
      container.innerHTML =
        '<div class="empty-state">Session expired. Sign in using the user icon on the Save tab.</div>';
      return;
    }
  }
  const posts = await getStoredPosts();
  container.innerHTML = '';

  if (posts.length === 0) {
    container.innerHTML =
      '<div class="empty-state">No saved pages yet.<br/>Open any webpage and save it from the Save tab.</div>';
    return;
  }

  for (const post of posts.slice(0, 50)) {
    const item = document.createElement('div');
    item.className = 'saved-item';

    const top = document.createElement('div');
    top.className = 'saved-item-top';

    const title = document.createElement('div');
    title.className = 'saved-item-title';
    title.textContent = post.name || post.url;

    const plat = document.createElement('span');
    plat.className = 'saved-item-platform';
    plat.textContent = (post.platform || 'web').toUpperCase();
    plat.style.color = PLATFORM_COLORS[post.platform] || '#5C5850';

    top.appendChild(title);
    top.appendChild(plat);
    item.appendChild(top);

    if (post.summary) {
      const summary = document.createElement('div');
      summary.className = 'saved-item-summary';
      summary.textContent = post.summary;
      item.appendChild(summary);
    }

    if (post.userNote) {
      const note = document.createElement('div');
      note.className = 'saved-item-note';
      note.textContent = `"${post.userNote}"`;
      item.appendChild(note);
    }

    const footer = document.createElement('div');
    footer.className = 'saved-item-footer';

    const link = document.createElement('a');
    link.className = 'saved-link';
    link.href = post.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'Open page ↗';

    const del = document.createElement('button');
    del.className = 'delete-btn';
    del.textContent = 'Delete';
    del.addEventListener('click', async () => {
      if (authSession.token) {
        try {
          await cloudRequest(`/api/cards/${encodeURIComponent(post.id)}`, { method: 'DELETE' });
        } catch (err) {
          if (err.status === 401) await clearAuth();
        }
      }
      const current = await getStoredPosts();
      const next = current.filter((p) => p.id !== post.id);
      await new Promise((resolve) => {
        chrome.runtime.sendMessage({ type: 'SNAPBOOK_PUSH_POSTS', posts: next }, () => resolve());
      });
      await refreshSavedCount();
      renderSavedList();
    });

    footer.appendChild(link);
    footer.appendChild(del);
    item.appendChild(footer);
    container.appendChild(item);
  }
}

function openWebsite() {
  chrome.tabs.create({ url: normalizeUrl(settings.webAppUrl) });
}

document.addEventListener('DOMContentLoaded', async () => {
  await loadSettings();
  await loadAuth();
  await refreshSavedCount();
  await captureActiveTab();

  $('accountBtn').addEventListener('click', () => switchView('account'));
  $('accountBackBtn').addEventListener('click', () => switchView('save'));
  $('loginBtn').addEventListener('click', () => handleAuth('login'));
  $('registerBtn').addEventListener('click', () => handleAuth('register'));
  $('logoutBtn').addEventListener('click', async () => {
    await clearAuth();
    showStatus('authStatus', 'Signed out.');
  });

  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.tab));
  });

  $('settingsBtn').addEventListener('click', () => {
    const isHidden = $('settingsView').hidden;
    switchView(isHidden ? 'settings' : 'save');
  });

  $('backBtn').addEventListener('click', () => switchView('save'));
  $('openWebBtn').addEventListener('click', openWebsite);
  $('openDashboardBtn').addEventListener('click', openWebsite);
  $('saveBtn').addEventListener('click', handleSave);

  $('copyJsonBtn').addEventListener('click', async () => {
    const posts = await getStoredPosts();
    try {
      await navigator.clipboard.writeText(JSON.stringify(posts, null, 2));
      const btn = $('copyJsonBtn');
      btn.textContent = 'Copied ✓';
      setTimeout(() => (btn.textContent = 'Copy JSON'), 1200);
    } catch {
    }
  });

  document.querySelectorAll('.preset').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('modelInput').value = btn.dataset.model;
      highlightModelPreset(btn.dataset.model);
    });
  });

  $('modelInput').addEventListener('input', () => {
    highlightModelPreset($('modelInput').value.trim());
  });

  $('resetEnvBtn').addEventListener('click', () => {
    $('webUrlInput').value = DEFAULT_WEB_URL;
  });

  $('saveSettingsBtn').addEventListener('click', async () => {
    const next = {
      apiKey: $('apiKeyInput').value.trim(),
      model: $('modelInput').value.trim() || DEFAULT_MODEL,
      webAppUrl: normalizeUrl($('webUrlInput').value)
    };
    await chrome.storage.local.set({ [SETTINGS_KEY]: next });
    settings = next;
    $('webUrlInput').value = next.webAppUrl;
    updateSaveButtonLabel();
    showStatus('settingsStatus', 'Settings saved!');
  });
});
