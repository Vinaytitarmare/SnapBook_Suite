const LEGACY_POSTS_KEY = 'snapbook_posts';
const API_KEY_KEY = 'snapbook_api_key';
const GEMINI_MODEL_KEY = 'snapbook_gemini_model';
const AUTO_DELETE_KEY = 'snapbook_auto_delete';

export const DEFAULT_GEMINI_MODEL = 'gemini-2.0-flash';

const userPostsKey = (userId) => (userId ? `snapbook_posts_${userId}` : '');

export const storage = {
  getPosts(userId) {
    const key = userPostsKey(userId);
    if (!key) return [];
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  saveAllPosts(posts, userId) {
    const key = userPostsKey(userId);
    if (!key) return posts;
    try {
      localStorage.setItem(key, JSON.stringify(posts));
    } catch (e) {
      console.error('Failed to save posts to localStorage:', e);
    }
    return posts;
  },

  clearPosts(userId) {
    const key = userPostsKey(userId);
    if (key) localStorage.removeItem(key);
    localStorage.removeItem(LEGACY_POSTS_KEY);
  },

  clearLegacyPosts() {
    localStorage.removeItem(LEGACY_POSTS_KEY);
  },

  getApiKey() {
    return localStorage.getItem(API_KEY_KEY) || '';
  },

  saveApiKey(key) {
    localStorage.setItem(API_KEY_KEY, key.trim());
  },

  getGeminiModel() {
    const model = localStorage.getItem(GEMINI_MODEL_KEY);
    return model && model.trim() ? model.trim() : DEFAULT_GEMINI_MODEL;
  },

  saveGeminiModel(model) {
    const clean = model && model.trim() ? model.trim() : DEFAULT_GEMINI_MODEL;
    localStorage.setItem(GEMINI_MODEL_KEY, clean);
  },

  getAutoDeletePeriod() {
    return localStorage.getItem(AUTO_DELETE_KEY) || 'never';
  },

  saveAutoDeletePeriod(period) {
    localStorage.setItem(AUTO_DELETE_KEY, period);
  }
};

export const mergePosts = (existingPosts, incomingPosts) => {
  const map = new Map();
  for (const post of existingPosts) {
    if (post && post.id) {
      map.set(post.id, post);
    }
  }

  let addedCount = 0;
  for (const post of incomingPosts) {
    if (!post || !post.id || !post.url) continue;
    if (!map.has(post.id)) {
      map.set(post.id, post);
      addedCount++;
    }
  }

  const merged = Array.from(map.values()).sort((a, b) => {
    const ta = new Date(a.createdAt || 0).getTime() || 0;
    const tb = new Date(b.createdAt || 0).getTime() || 0;
    return tb - ta;
  });

  return { merged, addedCount };
};
