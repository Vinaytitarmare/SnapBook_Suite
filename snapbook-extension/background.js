importScripts('config.js');

const POSTS_KEY = 'snapbook_posts';
const SETTINGS_KEY = 'snapbook_settings';
const DEFAULT_MODEL = 'gemini-2.0-flash';
const DEFAULT_WEB_URL =
  (globalThis.SNAPBOOK_CONFIG && globalThis.SNAPBOOK_CONFIG.DEFAULT_WEB_URL) ||
  'http://localhost:5173';

const LOCAL_MATCHES = [
  'http://localhost:5173/*',
  'http://127.0.0.1:5173/*',
  'http://localhost:4173/*',
  'http://127.0.0.1:4173/*',
  'http://localhost:3000/*',
  'http://127.0.0.1:3000/*'
];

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
  const ytId = getYoutubeVideoId(url);
  if (ytId || domain.includes('youtube.com') || domain.includes('youtu.be')) return 'youtube';
  if (domain.includes('linkedin.com')) return 'linkedin';
  if (domain.includes('instagram.com')) return 'instagram';
  if (domain.includes('medium.com')) return 'medium';
  if (domain.includes('twitter.com') || domain.includes('x.com')) return 'twitter';
  return 'web';
}

function createId() {
  return Math.random().toString(36).substring(2, 11) + Date.now().toString(36);
}

async function getPosts() {
  const res = await chrome.storage.local.get([POSTS_KEY]);
  return Array.isArray(res[POSTS_KEY]) ? res[POSTS_KEY] : [];
}

async function savePosts(posts) {
  await chrome.storage.local.set({ [POSTS_KEY]: posts });
  updateBadge(posts.length);
  broadcastToWebTabs(posts);
  return posts;
}

function updateBadge(count) {
  chrome.action.setBadgeText({ text: count > 0 ? String(count) : '' });
  chrome.action.setBadgeBackgroundColor({ color: '#181715' });
}

async function getActiveUserId() {
  const res = await chrome.storage.local.get(['snapbook_auth']);
  return res?.snapbook_auth?.user?.id || null;
}

async function broadcastToWebTabs(posts) {
  try {
    const userId = await getActiveUserId();
    const settings = await getSettings();
    const patterns = new Set(LOCAL_MATCHES);
    for (const urlStr of [DEFAULT_WEB_URL, settings.webAppUrl]) {
      try {
        if (urlStr) patterns.add(`${new URL(urlStr).origin}/*`);
      } catch {
      }
    }
    const tabs = await chrome.tabs.query({ url: Array.from(patterns) });
    for (const tab of tabs) {
      if (tab.id) {
        chrome.tabs
          .sendMessage(tab.id, { type: 'SNAPBOOK_EXTENSION_SYNC', userId, posts })
          .catch(() => {});
      }
    }
  } catch {
  }
}

async function getSettings() {
  const res = await chrome.storage.local.get([SETTINGS_KEY]);
  return {
    apiKey: res[SETTINGS_KEY]?.apiKey || '',
    model: res[SETTINGS_KEY]?.model || DEFAULT_MODEL,
    webAppUrl: res[SETTINGS_KEY]?.webAppUrl || DEFAULT_WEB_URL
  };
}

async function summarizeWithGemini(meta, userNote, apiKey, modelName) {
  const cleanModel = (modelName || DEFAULT_MODEL).trim();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${cleanModel}:generateContent?key=${apiKey}`;

  const prompt = `
You are a smart content organizer. Analyze the following webpage bookmark and return ONLY valid JSON.

URL: ${meta.url}
Platform: ${meta.platform}
Title: ${meta.title}
Description: ${meta.description}
Selected Snippet: ${meta.selection || 'None'}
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
    throw new Error(`Gemini error ${response.status}`);
  }
  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Empty Gemini response');
  return JSON.parse(text.trim());
}

chrome.runtime.onInstalled.addListener(async () => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'snapbook-save-page',
      title: 'Save Page to Snapbook',
      contexts: ['page', 'selection']
    });
    chrome.contextMenus.create({
      id: 'snapbook-save-link',
      title: 'Save Link to Snapbook',
      contexts: ['link']
    });
  });

  const posts = await getPosts();
  updateBadge(posts.length);
});

chrome.runtime.onStartup.addListener(async () => {
  const posts = await getPosts();
  updateBadge(posts.length);
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const url = info.menuItemId === 'snapbook-save-link' ? info.linkUrl : info.pageUrl || tab?.url;
  if (!url || !/^https?:\/\//i.test(url)) return;

  const platform = detectPlatform(url);
  const domain = getDomain(url);
  const title = info.menuItemId === 'snapbook-save-link'
    ? (info.selectionText || `${platform.toUpperCase()} Link — ${domain}`)
    : (tab?.title || `${platform.toUpperCase()} Page — ${domain}`);
  const userNote = info.selectionText && info.menuItemId === 'snapbook-save-page'
    ? info.selectionText.slice(0, 500)
    : '';

  const settings = await getSettings();
  let card = {
    id: createId(),
    url,
    name: title,
    platform,
    summary: userNote || `Saved from ${domain} via Snapbook extension.`,
    emotion: 'Saved 🔖',
    keywords: [platform],
    timestamps: [],
    userNote,
    isStarred: false,
    isQueued: false,
    createdAt: new Date().toISOString()
  };

  if (settings.apiKey) {
    try {
      const ai = await summarizeWithGemini(
        { url, platform, title, description: `Saved from ${domain}`, selection: userNote },
        userNote,
        settings.apiKey,
        settings.model
      );
      card = {
        ...card,
        name: ai.name || card.name,
        platform: ai.platform || platform,
        summary: ai.summary || card.summary,
        emotion: ai.emotion || 'Curious 🤔',
        keywords: Array.isArray(ai.keywords) && ai.keywords.length ? ai.keywords : card.keywords,
        timestamps: Array.isArray(ai.timestamps) ? ai.timestamps : []
      };
    } catch {
      card.isQueued = true;
      card.emotion = 'Queued ⏳';
    }
  }

  const posts = await getPosts();
  await savePosts([card, ...posts]);

  try {
    const authRes = await chrome.storage.local.get(['snapbook_auth']);
    const token = authRes?.snapbook_auth?.token;
    if (token) {
      const apiBase = new URL(settings.webAppUrl || DEFAULT_WEB_URL).origin;
      await fetch(`${apiBase}/api/cards`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ card })
      });
    }
  } catch {
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'SNAPBOOK_GET_POSTS') {
    Promise.all([getPosts(), getActiveUserId()]).then(([posts, userId]) =>
      sendResponse({ posts, userId })
    );
    return true;
  }

  if (message?.type === 'SNAPBOOK_PUSH_POSTS' && Array.isArray(message.posts)) {
    if ('userId' in message) {
      getActiveUserId().then(async (activeId) => {
        if (!activeId || !message.userId || activeId !== message.userId) {
          sendResponse({ ok: false, skipped: true });
          return;
        }
        const posts = await savePosts(message.posts);
        sendResponse({ ok: true, count: posts.length });
      });
    } else {
      savePosts(message.posts).then((posts) => sendResponse({ ok: true, count: posts.length }));
    }
    return true;
  }

  if (message?.type === 'SNAPBOOK_ADD_POST' && message.post) {
    getPosts().then(async (posts) => {
      const next = [message.post, ...posts.filter((p) => p.id !== message.post.id)];
      await savePosts(next);
      sendResponse({ ok: true, posts: next });
    });
    return true;
  }

  return false;
});
