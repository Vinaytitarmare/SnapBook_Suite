import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Bookmark,
  Plus,
  Search,
  Settings,
  Star,
  Trash2,
  ExternalLink,
  Copy,
  Download,
  Upload,
  RefreshCw,
  X,
  Edit3,
  Clock,
  MessageSquare,
  Globe,
  Video,
  Linkedin,
  Instagram,
  Twitter,
  FileText,
  Sparkles,
  Check,
  Play,
  Share2,
  AlertTriangle,
  Plug,
  User,
  LogOut,
  Cloud,
  Smartphone
} from 'lucide-react';
import { storage, mergePosts, DEFAULT_GEMINI_MODEL } from './utils/storage';
import { api, authStorage } from './utils/api';
import { DOWNLOAD_LINKS } from './config/links';
import {
  detectPlatformAndDomain,
  extractMetadataWeb,
  summarizeContent,
  PLATFORM_META
} from './utils/gemini';

const FILTERS = ['all', 'starred', 'youtube', 'linkedin', 'instagram', 'medium', 'twitter', 'web'];

const PlatformIcon = ({ platform, size = 15 }) => {
  const color = PLATFORM_META[platform]?.color || '#94a3b8';
  switch (platform) {
    case 'youtube':
      return <Video size={size} color={color} />;
    case 'linkedin':
      return <Linkedin size={size} color={color} />;
    case 'instagram':
      return <Instagram size={size} color={color} />;
    case 'medium':
      return <FileText size={size} color={color} />;
    case 'twitter':
      return <Twitter size={size} color={color} />;
    default:
      return <Globe size={size} color={color} />;
  }
};

const DownloadsSection = ({ compact = false }) => {
  const hasEdge = Boolean(DOWNLOAD_LINKS.edgeExtensionUrl);
  const hasMobile = Boolean(DOWNLOAD_LINKS.mobileAppUrl);

  return (
    <section className={`downloads-section ${compact ? 'compact' : ''}`}>
      <div className="downloads-header">
        <span className="downloads-eyebrow">Get Snapbook</span>
        {!compact && <p>Save pages from Edge or capture links from your Android phone.</p>}
      </div>
      <div className="downloads-grid">
        {hasEdge ? (
          <a
            className="download-tile"
            href={DOWNLOAD_LINKS.edgeExtensionUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <div className="download-icon">
              <Globe size={18} />
            </div>
            <div className="download-meta">
              <span className="download-title">Edge Extension</span>
              <span className="download-sub">Microsoft Edge Add-ons</span>
            </div>
            <ExternalLink size={14} className="download-arrow" />
          </a>
        ) : (
          <div className="download-tile disabled">
            <div className="download-icon">
              <Globe size={18} />
            </div>
            <div className="download-meta">
              <span className="download-title">Edge Extension</span>
              <span className="download-sub">Link coming soon</span>
            </div>
          </div>
        )}

        {hasMobile ? (
          <a
            className="download-tile"
            href={DOWNLOAD_LINKS.mobileAppUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <div className="download-icon">
              <Smartphone size={18} />
            </div>
            <div className="download-meta">
              <span className="download-title">Mobile App</span>
              <span className="download-sub">Download Android APK</span>
            </div>
            <Download size={14} className="download-arrow" />
          </a>
        ) : (
          <div className="download-tile disabled">
            <div className="download-icon">
              <Smartphone size={18} />
            </div>
            <div className="download-meta">
              <span className="download-title">Mobile App</span>
              <span className="download-sub">Link coming soon</span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};

const createId = () =>
  Math.random().toString(36).substring(2, 11) + Date.now().toString(36);

export default function App() {
  const [authUser, setAuthUser] = useState(() => authStorage.getUser());
  const [authToken, setAuthToken] = useState(() => authStorage.getToken());
  const [posts, setPosts] = useState(() => {
    storage.clearLegacyPosts();
    const u = authStorage.getUser();
    const t = authStorage.getToken();
    return u?.id && t ? storage.getPosts(u.id) : [];
  });
  const [apiKey, setApiKey] = useState(() => storage.getApiKey());
  const [geminiModel, setGeminiModel] = useState(() => storage.getGeminiModel());
  const [autoDeletePeriod, setAutoDeletePeriod] = useState(() => storage.getAutoDeletePeriod());

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState('all');
  const [selectedPost, setSelectedPost] = useState(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  const [newUrl, setNewUrl] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newNote, setNewNote] = useState('');
  const [newTags, setNewTags] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSyncingQueue, setIsSyncingQueue] = useState(false);

  const [apiKeyInput, setApiKeyInput] = useState(apiKey);
  const [geminiModelInput, setGeminiModelInput] = useState(geminiModel);
  const [importJsonText, setImportJsonText] = useState('');

  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editKeywords, setEditKeywords] = useState('');

  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState('login');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  const [extensionConnected, setExtensionConnected] = useState(false);
  const [toast, setToast] = useState(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [showSplash, setShowSplash] = useState(true);
  const [splashFading, setSplashFading] = useState(false);

  const fileInputRef = useRef(null);
  const toastTimerRef = useRef(null);

  useEffect(() => {
    const fadeTimer = setTimeout(() => setSplashFading(true), 2650);
    const hideTimer = setTimeout(() => setShowSplash(false), 3000);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(hideTimer);
    };
  }, []);

  const showToast = (message, type = 'info') => {
    setToast({ message, type });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3600);
  };

  const clearActiveUserData = (prevUserId) => {
    storage.clearPosts(prevUserId);
    setPosts([]);
    setSelectedPost(null);
    setIsEditing(false);
    setSearchQuery('');
    setSelectedFilter('all');
    setShowAddModal(false);
    setShowSettingsModal(false);
  };

  const handleAuthExpired = (err) => {
    if (err?.status === 401) {
      const prevId = authUser?.id;
      authStorage.clearSession();
      setAuthToken('');
      setAuthUser(null);
      clearActiveUserData(prevId);
      showToast('Session expired. Please sign in again.', 'warning');
      return true;
    }
    return false;
  };

  const loadCloudCards = async (userId = authUser?.id) => {
    if (!userId) return;
    try {
      const res = await api.getCards();
      if (Array.isArray(res.cards)) {
        storage.saveAllPosts(res.cards, userId);
        setPosts(res.cards);
      }
    } catch (err) {
      if (!handleAuthExpired(err)) {
        showToast(err.message || 'Could not load cloud cards.', 'warning');
      }
    }
  };

  useEffect(() => {
    if (authToken && authUser?.id) {
      loadCloudCards(authUser.id);
    } else {
      setPosts([]);
    }
  }, [authToken, authUser?.id]);

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      const res =
        authMode === 'register'
          ? await api.register(authEmail.trim(), authPassword, authName.trim())
          : await api.login(authEmail.trim(), authPassword);

      authStorage.setSession(res.token, res.user);
      setAuthToken(res.token);
      setAuthUser(res.user);
      setPosts(storage.getPosts(res.user.id));
      setShowAuthModal(false);
      setAuthPassword('');
      setAuthName('');
      showToast(
        authMode === 'register'
          ? `Account created! Signed in as ${res.user.email}`
          : `Signed in as ${res.user.email}`,
        'success'
      );

      const cloudRes = await api.getCards();
      if (Array.isArray(cloudRes.cards)) {
        storage.saveAllPosts(cloudRes.cards, res.user.id);
        setPosts(cloudRes.cards);
      }
    } catch (err) {
      setAuthError(err.message || 'Authentication failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    const prevId = authUser?.id;
    authStorage.clearSession();
    setAuthToken('');
    setAuthUser(null);
    clearActiveUserData(prevId);
    showToast('Signed out.', 'info');
  };

  const commitPosts = (nextPosts, syncToExtension = false) => {
    if (!authUser?.id) return;
    storage.saveAllPosts(nextPosts, authUser.id);
    setPosts(nextPosts);
    if (syncToExtension) {
      window.postMessage(
        { type: 'SNAPBOOK_WEB_PUSH_POSTS', userId: authUser.id, posts: nextPosts },
        '*'
      );
    }
  };

  const applyAutoDelete = (list, period) => {
    if (!period || period === 'never' || list.length === 0) return list;
    const msMap = {
      '1_week': 7 * 86400000,
      '1_month': 30 * 86400000,
      '3_months': 90 * 86400000,
      '6_months': 180 * 86400000
    };
    const limit = msMap[period];
    if (!limit) return list;
    const cutoff = Date.now() - limit;
    return list.filter((p) => {
      if (!p?.createdAt) return true;
      const t = new Date(p.createdAt).getTime();
      return Number.isNaN(t) || t >= cutoff;
    });
  };

  useEffect(() => {
    if (!authUser?.id) return;
    const userCards = storage.getPosts(authUser.id);
    const cleaned = applyAutoDelete(userCards, autoDeletePeriod);
    if (cleaned.length !== userCards.length) {
      commitPosts(cleaned);
    }
  }, [authUser?.id]);

  useEffect(() => {
    const handleMessage = (event) => {
      if (event.source !== window || !event.data || typeof event.data !== 'object') return;

      if (event.data.type === 'SNAPBOOK_EXTENSION_READY') {
        setExtensionConnected(true);
        window.postMessage({ type: 'SNAPBOOK_WEB_REQUEST_SYNC' }, '*');
      }

      if (event.data.type === 'SNAPBOOK_EXTENSION_SYNC' && Array.isArray(event.data.posts)) {
        setExtensionConnected(true);
        const activeUser = authStorage.getUser();
        const activeToken = authStorage.getToken();
        if (!activeToken || !activeUser?.id) return;
        if (!event.data.userId || event.data.userId !== activeUser.id) return;

        setPosts((current) => {
          const { merged, addedCount } = mergePosts(current, event.data.posts);
          if (addedCount > 0) {
            storage.saveAllPosts(merged, activeUser.id);
            api.syncCards(event.data.posts).catch(() => {});
            showToast(`Synced ${addedCount} new card${addedCount > 1 ? 's' : ''} from browser extension!`, 'success');
            return merged;
          }
          return current;
        });
      }
    };

    window.addEventListener('message', handleMessage);
    window.postMessage({ type: 'SNAPBOOK_WEB_REQUEST_SYNC' }, '*');

    return () => window.removeEventListener('message', handleMessage);
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setShowAddModal(false);
        setShowSettingsModal(false);
        setShowAuthModal(false);
        setSelectedPost(null);
        setIsEditing(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleRequestExtensionSync = () => {
    window.postMessage({ type: 'SNAPBOOK_WEB_REQUEST_SYNC' }, '*');
    if (extensionConnected) {
      showToast('Requested latest cards from Snapbook extension.', 'info');
    } else {
      showToast('Extension not detected yet. Install snapbook-extension or import a JSON backup.', 'warning');
    }
  };

  const handleAddSnap = async (e) => {
    e.preventDefault();
    const urlTrimmed = newUrl.trim();
    if (!urlTrimmed) return;

    try {
      new URL(urlTrimmed);
    } catch {
      showToast('Please enter a valid URL starting with https:// or http://', 'warning');
      return;
    }

    setIsAnalyzing(true);
    try {
      const meta = await extractMetadataWeb(urlTrimmed);
      if (newTitle.trim()) {
        meta.title = newTitle.trim();
      }
      const userTags = newTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      let post;
      if (apiKey) {
        try {
          const ai = await summarizeContent(meta, newNote.trim(), apiKey, geminiModel);
          post = {
            id: createId(),
            url: urlTrimmed,
            name: newTitle.trim() || ai.name || meta.title,
            platform: ai.platform || meta.platform || 'web',
            summary: ai.summary || meta.description,
            emotion: ai.emotion || 'Curious 🤔',
            keywords: Array.isArray(ai.keywords) && ai.keywords.length ? ai.keywords : userTags,
            timestamps: Array.isArray(ai.timestamps) ? ai.timestamps : [],
            userNote: newNote.trim(),
            isStarred: false,
            isQueued: false,
            createdAt: new Date().toISOString()
          };
          showToast('Snap analyzed with Gemini and saved!', 'success');
        } catch (aiErr) {
          console.warn('Gemini failed, saving queued snap:', aiErr);
          post = {
            id: createId(),
            url: urlTrimmed,
            name: newTitle.trim() || meta.title,
            platform: meta.platform || 'web',
            summary: meta.description,
            emotion: 'Queued ⏳',
            keywords: userTags.length ? userTags : ['queued'],
            timestamps: [],
            userNote: newNote.trim(),
            isStarred: false,
            isQueued: true,
            createdAt: new Date().toISOString()
          };
          showToast('Saved to queue (Gemini request failed).', 'warning');
        }
      } else {
        post = {
          id: createId(),
          url: urlTrimmed,
          name: newTitle.trim() || meta.title,
          platform: meta.platform || 'web',
          summary: newNote.trim()
            ? `${meta.description}`
            : `Saved from ${meta.domain}. Add a Gemini API key in Settings to generate an AI summary.`,
          emotion: 'Saved 🔖',
          keywords: userTags.length ? userTags : [meta.platform],
          timestamps: [],
          userNote: newNote.trim(),
          isStarred: false,
          isQueued: false,
          createdAt: new Date().toISOString()
        };
        showToast('Card saved to Snapbook Web!', 'success');
      }

      const next = [post, ...posts];
      commitPosts(next, extensionConnected);
      if (authToken) {
        api.saveCard(post).catch((err) => {
          if (!handleAuthExpired(err)) {
            showToast('Saved locally; cloud sync failed.', 'warning');
          }
        });
      }
      setShowAddModal(false);
      setNewUrl('');
      setNewTitle('');
      setNewNote('');
      setNewTags('');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSyncQueue = async () => {
    const queued = posts.filter((p) => p.isQueued);
    if (queued.length === 0) {
      showToast('All cards are already processed!', 'info');
      return;
    }
    if (!apiKey) {
      setShowSettingsModal(true);
      showToast('Add your Gemini API key first to summarize queued cards.', 'warning');
      return;
    }

    setIsSyncingQueue(true);
    let updatedCount = 0;
    const nextPosts = [...posts];

    for (let i = 0; i < nextPosts.length; i++) {
      const item = nextPosts[i];
      if (!item.isQueued) continue;
      try {
        const meta = await extractMetadataWeb(item.url);
        const ai = await summarizeContent(
          { ...meta, title: item.name || meta.title, description: item.summary || meta.description },
          item.userNote || '',
          apiKey,
          geminiModel
        );
        nextPosts[i] = {
          ...item,
          name: ai.name || item.name,
          platform: ai.platform || item.platform || meta.platform,
          summary: ai.summary || item.summary,
          emotion: ai.emotion || 'Curious 🤔',
          keywords: Array.isArray(ai.keywords) && ai.keywords.length ? ai.keywords : item.keywords,
          timestamps: Array.isArray(ai.timestamps) ? ai.timestamps : [],
          isQueued: false
        };
        updatedCount++;
      } catch (err) {
        console.warn('Queue item summarization failed:', item.url, err);
      }
    }

    commitPosts(nextPosts, extensionConnected);
    if (authToken && updatedCount > 0) {
      api.syncCards(nextPosts).catch((err) => handleAuthExpired(err));
    }
    if (selectedPost) {
      const updatedSelected = nextPosts.find((p) => p.id === selectedPost.id);
      if (updatedSelected) setSelectedPost(updatedSelected);
    }
    setIsSyncingQueue(false);
    showToast(
      updatedCount > 0
        ? `Summarized ${updatedCount} queued card${updatedCount > 1 ? 's' : ''}!`
        : 'Could not summarize queued cards. Check your API key or model.',
      updatedCount > 0 ? 'success' : 'warning'
    );
  };

  const handleToggleStar = (post, e) => {
    if (e) e.stopPropagation();
    const newVal = !post.isStarred;
    const next = posts.map((p) => (p.id === post.id ? { ...p, isStarred: newVal } : p));
    commitPosts(next, extensionConnected);
    if (authToken) {
      api.updateCard(post.id, { isStarred: newVal }).catch((err) => handleAuthExpired(err));
    }
    if (selectedPost && selectedPost.id === post.id) {
      setSelectedPost({ ...selectedPost, isStarred: newVal });
    }
  };

  const handleDeletePost = (id) => {
    const next = posts.filter((p) => p.id !== id);
    commitPosts(next, extensionConnected);
    if (authToken) {
      api.deleteCard(id).catch((err) => handleAuthExpired(err));
    }
    setSelectedPost(null);
    setIsEditing(false);
    showToast('Card deleted.', 'info');
  };

  const startEditing = () => {
    if (!selectedPost) return;
    setEditName(selectedPost.name || '');
    setEditSummary(selectedPost.summary || '');
    setEditNote(selectedPost.userNote || '');
    setEditKeywords(Array.isArray(selectedPost.keywords) ? selectedPost.keywords.join(', ') : '');
    setIsEditing(true);
  };

  const saveEdits = (e) => {
    e.preventDefault();
    if (!editName.trim()) {
      showToast('Title cannot be empty.', 'warning');
      return;
    }
    const keywords = editKeywords
      .split(',')
      .map((kw) => kw.trim())
      .filter(Boolean);

    const patch = {
      name: editName.trim(),
      summary: editSummary.trim(),
      userNote: editNote.trim(),
      keywords
    };
    const next = posts.map((p) =>
      p.id === selectedPost.id ? { ...p, ...patch } : p
    );
    commitPosts(next, extensionConnected);
    if (authToken) {
      api.updateCard(selectedPost.id, patch).catch((err) => handleAuthExpired(err));
    }
    setSelectedPost(next.find((p) => p.id === selectedPost.id));
    setIsEditing(false);
    showToast('Card updated!', 'success');
  };

  const handleCopySummary = async (post) => {
    const text = `📌 ${post.name} (${(post.platform || 'web').toUpperCase()})\n\n💡 Summary: ${post.summary || ''}\n\n🧠 Tone: ${post.emotion || 'Saved'}\n\n📝 Note: ${post.userNote || 'None'}\n\n🔗 ${post.url}`;
    try {
      await navigator.clipboard.writeText(text);
      showToast('Summary copied to clipboard!', 'success');
    } catch {
      showToast('Could not access clipboard.', 'warning');
    }
  };

  const handleSaveSettings = (e) => {
    e.preventDefault();
    const key = apiKeyInput.trim();
    const model = geminiModelInput.trim() || DEFAULT_GEMINI_MODEL;
    storage.saveApiKey(key);
    storage.saveGeminiModel(model);
    storage.saveAutoDeletePeriod(autoDeletePeriod);
    setApiKey(key);
    setGeminiModel(model);

    const cleaned = applyAutoDelete(posts, autoDeletePeriod);
    if (cleaned.length !== posts.length) {
      commitPosts(cleaned, extensionConnected);
    }

    setShowSettingsModal(false);
    showToast(`Settings saved (model: ${model}).`, 'success');
  };

  const handleCopyBackupJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(posts, null, 2));
      showToast('Backup JSON copied to clipboard! Paste into mobile app Restore Backup.', 'success');
    } catch {
      showToast('Failed to copy backup JSON.', 'warning');
    }
  };

  const handleDownloadBackupJson = () => {
    const blob = new Blob([JSON.stringify(posts, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `snapbook-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Downloaded JSON backup file.', 'success');
  };

  const importJsonArray = (rawText) => {
    try {
      const parsed = JSON.parse(rawText.trim());
      if (!Array.isArray(parsed)) {
        showToast('Backup must be a JSON array of cards.', 'warning');
        return;
      }
      const valid = parsed.every((item) => item && item.id && item.url && item.name);
      if (!valid) {
        showToast('Invalid card schema. Each item needs id, url, and name.', 'warning');
        return;
      }
      const { merged, addedCount } = mergePosts(posts, parsed);
      commitPosts(merged, extensionConnected);
      if (authToken) {
        api.syncCards(parsed).catch((err) => handleAuthExpired(err));
      }
      setImportJsonText('');
      showToast(`Imported ${addedCount} new card${addedCount === 1 ? '' : 's'} (${parsed.length} total in file).`, 'success');
    } catch {
      showToast('Could not parse JSON backup text.', 'warning');
    }
  };

  const handleFileImport = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      importJsonArray(String(reader.result || ''));
    };
    reader.readAsText(file);
  };

  const handleOpenTimestamp = (url, seconds) => {
    const cleaned = (url || '').replace(/[?&]t=\d+s?/, '');
    const sep = cleaned.includes('?') ? '&' : '?';
    window.open(`${cleaned}${sep}t=${seconds}s`, '_blank', 'noopener,noreferrer');
  };

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return posts.filter((post) => {
      if (!post) return false;
      const matchesSearch =
        !q ||
        (post.name || '').toLowerCase().includes(q) ||
        (post.summary || '').toLowerCase().includes(q) ||
        (post.userNote || '').toLowerCase().includes(q) ||
        (post.url || '').toLowerCase().includes(q) ||
        (Array.isArray(post.keywords) &&
          post.keywords.some((kw) => String(kw).toLowerCase().includes(q)));

      const matchesFilter =
        selectedFilter === 'all'
          ? true
          : selectedFilter === 'starred'
          ? post.isStarred === true
          : (post.platform || 'web') === selectedFilter;

      return matchesSearch && matchesFilter;
    });
  }, [posts, searchQuery, selectedFilter]);

  const stats = useMemo(() => {
    const starred = posts.filter((p) => p.isStarred).length;
    const queued = posts.filter((p) => p.isQueued).length;
    const platforms = new Set(posts.map((p) => p.platform || 'web')).size;
    return { total: posts.length, starred, queued, platforms };
  }, [posts]);

  if (showSplash) {
    return (
      <div className={`splash-screen ${splashFading ? 'fading' : ''}`}>
        <div className="splash-inner">
          <div className="splash-logo">
            <Bookmark size={28} color="#F6F4EF" fill="#F6F4EF" />
          </div>
          <h1 className="splash-title">Snapbook</h1>
          <div className="splash-track">
            <div className="splash-bar" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`app-shell ${isDraggingFile ? 'dragging-file' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFile(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFile(false);
        const file = e.dataTransfer?.files?.[0];
        if (file) handleFileImport(file);
      }}
    >
      {isDraggingFile && (
        <div className="drop-overlay">
          <Upload size={44} />
          <p>Drop your Snapbook JSON backup file to import cards</p>
        </div>
      )}

      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-icon">
              <Bookmark size={16} color="#F6F4EF" fill="#F6F4EF" />
            </div>
            <div>
              <h1>Snapbook</h1>
              <span className="brand-subtitle">Web Cards Dashboard</span>
            </div>
          </div>

          <div className="topbar-actions">
            {authUser ? (
              <div className="account-chip" title={`Signed in as ${authUser.email} (Supabase synced)`}>
                <Cloud size={14} className="cloud-icon" />
                <span className="account-email">{authUser.name || authUser.email}</span>
                <button
                  className="chip-logout"
                  onClick={handleLogout}
                  title="Sign out"
                >
                  <LogOut size={13} />
                </button>
              </div>
            ) : (
              <button
                className="ext-pill"
                onClick={() => {
                  setAuthError('');
                  setAuthMode('login');
                  setShowAuthModal(true);
                }}
                title="Sign in to sync cards with Supabase"
              >
                <User size={14} />
                <span>Sign In</span>
              </button>
            )}

            {authUser && (
              <>
                <button
                  className={`ext-pill ${extensionConnected ? 'connected' : ''}`}
                  onClick={handleRequestExtensionSync}
                  title="Sync cards saved from the Snapbook Chrome extension"
                >
                  <Plug size={14} />
                  <span>{extensionConnected ? 'Extension Synced' : 'Sync Extension'}</span>
                </button>

                <button
                  className="icon-btn"
                  onClick={() => {
                    setApiKeyInput(apiKey);
                    setGeminiModelInput(geminiModel);
                    setShowSettingsModal(true);
                  }}
                  title="Settings & Backup"
                >
                  <Settings size={18} />
                </button>

                <button
                  className="primary-btn"
                  onClick={() => setShowAddModal(true)}
                >
                  <Plus size={18} />
                  <span>New Snap</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {!authUser || !authToken ? (
        <main className="auth-gate">
          <div className="auth-gate-card">
            <div className="auth-gate-header">
              <h2>{authMode === 'register' ? 'Create your archive' : 'Sign in to Snapbook'}</h2>
              <p>Each account has its own private Supabase card library.</p>
            </div>

            <div className="segment-group">
              <button
                type="button"
                className={`segment-btn ${authMode === 'login' ? 'active' : ''}`}
                onClick={() => {
                  setAuthMode('login');
                  setAuthError('');
                }}
              >
                Sign In
              </button>
              <button
                type="button"
                className={`segment-btn ${authMode === 'register' ? 'active' : ''}`}
                onClick={() => {
                  setAuthMode('register');
                  setAuthError('');
                }}
              >
                Sign Up
              </button>
            </div>

            <form className="auth-gate-form" onSubmit={handleAuthSubmit}>
              {authMode === 'register' && (
                <label>
                  Name (Optional)
                  <input
                    type="text"
                    placeholder="Your name"
                    value={authName}
                    onChange={(e) => setAuthName(e.target.value)}
                  />
                </label>
              )}

              <label>
                Email
                <input
                  type="email"
                  required
                  placeholder="you@example.com"
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                />
              </label>

              <label>
                Password
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="Minimum 6 characters"
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                />
              </label>

              {authError && <div className="auth-error">{authError}</div>}

              <button type="submit" className="submit-btn" disabled={authLoading}>
                {authLoading
                  ? 'Please wait...'
                  : authMode === 'register'
                  ? 'Create Account'
                  : 'Sign In'}
              </button>
            </form>
          </div>

          <DownloadsSection />
        </main>
      ) : (
      <main className="main-container">
        <section className="hero-controls">
          <div className="search-box">
            <Search size={18} className="search-icon" />
            <input
              type="text"
              placeholder="Search titles, summaries, notes, URLs, or #keywords..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button className="clear-search" onClick={() => setSearchQuery('')}>
                <X size={16} />
              </button>
            )}
          </div>

          <div className="stats-strip">
            <div className="stat-chip">
              <span className="stat-val">{stats.total}</span>
              <span className="stat-lbl">Cards</span>
            </div>
            <div className="stat-chip">
              <span className="stat-val starred">{stats.starred}</span>
              <span className="stat-lbl">Starred</span>
            </div>
            <div className="stat-chip">
              <span className="stat-val">{stats.platforms}</span>
              <span className="stat-lbl">Platforms</span>
            </div>
            {stats.queued > 0 && (
              <div className="stat-chip queued">
                <span className="stat-val">{stats.queued}</span>
                <span className="stat-lbl">Queued</span>
              </div>
            )}
          </div>
        </section>

        <div className="filter-row">
          {FILTERS.map((filter) => (
            <button
              key={filter}
              className={`filter-pill ${selectedFilter === filter ? 'active' : ''}`}
              onClick={() => setSelectedFilter(filter)}
            >
              {filter === 'all'
                ? 'All Snaps'
                : filter === 'starred'
                ? '⭐ Starred'
                : PLATFORM_META[filter]?.label || filter}
            </button>
          ))}
        </div>

        {!apiKey && (
          <div className="banner banner-amber" onClick={() => setShowSettingsModal(true)}>
            <AlertTriangle size={18} />
            <div className="banner-text">
              <strong>Gemini AI Optional:</strong> Cards save immediately with webpage metadata. Add a Gemini API key in Settings to auto-summarize & generate YouTube timestamps.
            </div>
          </div>
        )}

        {stats.queued > 0 && (
          <div className="banner banner-queue">
            <div className="banner-left">
              <Clock size={18} />
              <div className="banner-text">
                <strong>
                  {stats.queued} {stats.queued === 1 ? 'card' : 'cards'} waiting for AI summary
                </strong>
                <span>Click Sync Queue to process with Gemini.</span>
              </div>
            </div>
            <button
              className="amber-btn"
              onClick={handleSyncQueue}
              disabled={isSyncingQueue}
            >
              <RefreshCw size={14} className={isSyncingQueue ? 'spin' : ''} />
              <span>{isSyncingQueue ? 'Syncing...' : 'Sync Queue'}</span>
            </button>
          </div>
        )}

        {filteredPosts.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">
              <Bookmark size={38} />
            </div>
            <h2>{posts.length === 0 ? 'No Snapbook cards yet' : 'No matching cards found'}</h2>
            <p>
              {posts.length === 0
                ? 'Save any webpage using the Snapbook browser extension, click "New Snap" above, or drag & drop a JSON backup exported from the mobile app.'
                : 'Try clearing your search query or switching platform filters.'}
            </p>
            <div className="empty-actions">
              <button className="primary-btn" onClick={() => setShowAddModal(true)}>
                <Plus size={16} />
                <span>Add First Card</span>
              </button>
              <button
                className="secondary-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={16} />
                <span>Import JSON Backup</span>
              </button>
            </div>
          </div>
        ) : (
          <section className="cards-grid">
            {filteredPosts.map((post) => {
              const platform = post.platform || 'web';
              const meta = PLATFORM_META[platform] || PLATFORM_META.web;
              return (
                <article
                  key={post.id}
                  className="snap-card"
                  style={{ '--platform-color': meta.color }}
                  onClick={() => {
                    setSelectedPost(post);
                    setIsEditing(false);
                  }}
                >
                  <div className="card-accent-bar" />

                  <div className="card-header">
                    <div className="card-platform" style={{ color: meta.color }}>
                      <PlatformIcon platform={platform} size={14} />
                      <span>{platform.toUpperCase()}</span>
                    </div>

                    <div className="card-badges">
                      <button
                        className={`star-btn ${post.isStarred ? 'starred' : ''}`}
                        onClick={(e) => handleToggleStar(post, e)}
                        title={post.isStarred ? 'Unstar card' : 'Star card'}
                      >
                        <Star size={15} fill={post.isStarred ? '#B45309' : 'none'} />
                      </button>

                      {post.isQueued && (
                        <span className="queued-badge">
                          <Clock size={10} /> Queued
                        </span>
                      )}

                      <span className="emotion-badge">{post.emotion || 'Saved 🔖'}</span>
                    </div>
                  </div>

                  <h3 className="card-title">{post.name}</h3>
                  <p className="card-summary">{post.summary}</p>

                  {post.userNote && (
                    <div className="card-note">
                      <MessageSquare size={12} />
                      <span>"{post.userNote}"</span>
                    </div>
                  )}

                  <div className="card-footer">
                    <div className="card-tags">
                      {(Array.isArray(post.keywords) ? post.keywords.slice(0, 3) : []).map((kw, i) => (
                        <button
                          key={i}
                          className="tag-pill"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSearchQuery(kw);
                          }}
                        >
                          #{String(kw).toLowerCase()}
                        </button>
                      ))}
                      {Array.isArray(post.keywords) && post.keywords.length > 3 && (
                        <span className="tag-more">+{post.keywords.length - 3}</span>
                      )}
                    </div>

                    <a
                      href={post.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="card-link-btn"
                      onClick={(e) => e.stopPropagation()}
                      title="Open original page"
                    >
                      <ExternalLink size={14} />
                    </a>
                  </div>
                </article>
              );
            })}
          </section>
        )}

        <DownloadsSection compact />
      </main>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          handleFileImport(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {showAddModal && (
        <div className="modal-backdrop" onClick={() => setShowAddModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Snap New Content</h2>
              <button className="close-btn" onClick={() => setShowAddModal(false)}>
                <X size={20} />
              </button>
            </div>

            <form className="modal-body" onSubmit={handleAddSnap}>
              <label>
                Page URL *
                <input
                  type="url"
                  required
                  placeholder="https://..."
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                />
              </label>

              <label>
                Custom Title (Optional)
                <input
                  type="text"
                  placeholder="Leave blank to auto-detect or let Gemini name it"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                />
              </label>

              <label>
                Personal Notes / Context
                <textarea
                  rows={3}
                  placeholder="Why are you saving this link?"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                />
              </label>

              <label>
                Keywords / Tags (comma separated)
                <input
                  type="text"
                  placeholder="react, productivity, video"
                  value={newTags}
                  onChange={(e) => setNewTags(e.target.value)}
                />
              </label>

              <button type="submit" className="submit-btn" disabled={isAnalyzing || !newUrl.trim()}>
                {isAnalyzing ? (
                  <>
                    <RefreshCw size={16} className="spin" />
                    <span>{apiKey ? 'Summarizing with Gemini...' : 'Saving card...'}</span>
                  </>
                ) : (
                  <>
                    <Sparkles size={16} />
                    <span>{apiKey ? 'Add Snap & Summarize' : 'Save Card'}</span>
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {showSettingsModal && (
        <div className="modal-backdrop" onClick={() => setShowSettingsModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Settings & Sync</h2>
              <button className="close-btn" onClick={() => setShowSettingsModal(false)}>
                <X size={20} />
              </button>
            </div>

            <div className="modal-body">
              <form onSubmit={handleSaveSettings}>
                <label>
                  Gemini API Key
                  <input
                    type="password"
                    placeholder="AIza..."
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                  />
                </label>

                <label>
                  Gemini Model
                  <div className="pill-options">
                    {['gemini-2.0-flash', 'gemini-1.5-flash', 'gemini-1.5-pro'].map((m) => (
                      <button
                        type="button"
                        key={m}
                        className={`mini-pill ${geminiModelInput === m ? 'active' : ''}`}
                        onClick={() => setGeminiModelInput(m)}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={geminiModelInput}
                    onChange={(e) => setGeminiModelInput(e.target.value)}
                  />
                </label>

                <label>
                  Auto-Delete Cards Older Than
                  <div className="segment-group">
                    {[
                      { label: 'Never', value: 'never' },
                      { label: '1 Wk', value: '1_week' },
                      { label: '1 Mo', value: '1_month' },
                      { label: '3 Mo', value: '3_months' },
                      { label: '6 Mo', value: '6_months' }
                    ].map((opt) => (
                      <button
                        type="button"
                        key={opt.value}
                        className={`segment-btn ${autoDeletePeriod === opt.value ? 'active' : ''}`}
                        onClick={() => setAutoDeletePeriod(opt.value)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </label>

                <button type="submit" className="submit-btn">
                  <Check size={16} />
                  <span>Save Settings</span>
                </button>
              </form>

              <hr className="divider" />

              <section className="backup-section">
                <h3>Backup & Cross-Device Sync</h3>
                <p className="muted-desc">
                  Uses the exact same JSON format as the Snapbook Expo mobile app and browser extension.
                </p>

                <div className="backup-btn-row">
                  <button type="button" className="secondary-btn" onClick={handleCopyBackupJson}>
                    <Copy size={15} />
                    <span>Copy JSON</span>
                  </button>
                  <button type="button" className="secondary-btn" onClick={handleDownloadBackupJson}>
                    <Download size={15} />
                    <span>Download .json</span>
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload size={15} />
                    <span>Upload .json</span>
                  </button>
                </div>

                <textarea
                  rows={3}
                  placeholder="Or paste backup JSON array from the mobile app / extension..."
                  value={importJsonText}
                  onChange={(e) => setImportJsonText(e.target.value)}
                />
                <button
                  type="button"
                  className="green-btn"
                  disabled={!importJsonText.trim()}
                  onClick={() => importJsonArray(importJsonText)}
                >
                  <Upload size={15} />
                  <span>Merge / Restore JSON</span>
                </button>
              </section>
            </div>
          </div>
        </div>
      )}

      {selectedPost && (
        <div
          className="modal-backdrop"
          onClick={() => {
            setSelectedPost(null);
            setIsEditing(false);
          }}
        >
          <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div
                className="card-platform"
                style={{ color: PLATFORM_META[selectedPost.platform || 'web']?.color || '#94a3b8' }}
              >
                <PlatformIcon platform={selectedPost.platform || 'web'} size={16} />
                <span>{(selectedPost.platform || 'web').toUpperCase()}</span>
              </div>

              <div className="detail-actions">
                <button
                  className={`icon-action ${selectedPost.isStarred ? 'starred' : ''}`}
                  onClick={() => handleToggleStar(selectedPost)}
                  title="Toggle Star"
                >
                  <Star size={17} fill={selectedPost.isStarred ? '#B45309' : 'none'} />
                </button>
                {!isEditing && (
                  <button className="icon-action" onClick={startEditing} title="Edit Card">
                    <Edit3 size={17} />
                  </button>
                )}
                <button
                  className="icon-action"
                  onClick={() => handleCopySummary(selectedPost)}
                  title="Copy Formatted Summary"
                >
                  <Share2 size={17} />
                </button>
                <button
                  className="close-btn"
                  onClick={() => {
                    setSelectedPost(null);
                    setIsEditing(false);
                  }}
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            <div className="modal-body">
              {isEditing ? (
                <form onSubmit={saveEdits}>
                  <label>
                    Title
                    <input
                      type="text"
                      required
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                    />
                  </label>
                  <label>
                    Summary
                    <textarea
                      rows={4}
                      value={editSummary}
                      onChange={(e) => setEditSummary(e.target.value)}
                    />
                  </label>
                  <label>
                    Personal Thoughts
                    <textarea
                      rows={3}
                      value={editNote}
                      onChange={(e) => setEditNote(e.target.value)}
                    />
                  </label>
                  <label>
                    Keywords (comma separated)
                    <input
                      type="text"
                      value={editKeywords}
                      onChange={(e) => setEditKeywords(e.target.value)}
                    />
                  </label>
                  <div className="edit-btn-row">
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => setIsEditing(false)}
                    >
                      Cancel
                    </button>
                    <button type="submit" className="submit-btn">
                      Save Edits
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <h2 className="detail-title">{selectedPost.name}</h2>

                  <a
                    className="detail-url"
                    href={selectedPost.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink size={14} />
                    <span>{selectedPost.url}</span>
                  </a>

                  <div className="detail-meta">
                    <span className="emotion-badge large">
                      Tone: {selectedPost.emotion || 'Saved 🔖'}
                    </span>
                    <span className="detail-date">
                      Saved{' '}
                      {selectedPost.createdAt
                        ? new Date(selectedPost.createdAt).toLocaleString()
                        : 'recently'}
                    </span>
                  </div>

                  <div className="detail-section">
                    <h4>AI Summary / Description</h4>
                    <div className="summary-box">{selectedPost.summary || 'No summary yet.'}</div>
                  </div>

                  {selectedPost.userNote && (
                    <div className="detail-section">
                      <h4>My Personal Thoughts</h4>
                      <div className="note-box">"{selectedPost.userNote}"</div>
                    </div>
                  )}

                  {selectedPost.platform === 'youtube' &&
                    Array.isArray(selectedPost.timestamps) &&
                    selectedPost.timestamps.length > 0 && (
                      <div className="detail-section">
                        <h4>Video Timeline Highlights</h4>
                        <div className="timestamps-list">
                          {selectedPost.timestamps.map((t, idx) => (
                            <button
                              key={idx}
                              className="timestamp-item"
                              onClick={() => handleOpenTimestamp(selectedPost.url, t.seconds || 0)}
                            >
                              <span className="timestamp-badge">
                                <Play size={10} /> {t.time}
                              </span>
                              <span className="timestamp-label">{t.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                  {Array.isArray(selectedPost.keywords) && selectedPost.keywords.length > 0 && (
                    <div className="detail-section">
                      <h4>Keywords</h4>
                      <div className="card-tags">
                        {selectedPost.keywords.map((kw, i) => (
                          <button
                            key={i}
                            className="tag-pill large"
                            onClick={() => {
                              setSearchQuery(kw);
                              setSelectedPost(null);
                            }}
                          >
                            #{String(kw).toLowerCase()}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <button
                    className="danger-btn"
                    onClick={() => handleDeletePost(selectedPost.id)}
                  >
                    <Trash2 size={16} />
                    <span>Delete Card</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {showAuthModal && (
        <div className="modal-backdrop" onClick={() => setShowAuthModal(false)}>
          <div className="modal-card modal-compact" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>{authMode === 'register' ? 'Create Account' : 'Sign In to Snapbook'}</h2>
              <button className="close-btn" onClick={() => setShowAuthModal(false)}>
                <X size={20} />
              </button>
            </div>

            <div className="modal-body">
              <div className="segment-group">
                <button
                  type="button"
                  className={`segment-btn ${authMode === 'login' ? 'active' : ''}`}
                  onClick={() => {
                    setAuthMode('login');
                    setAuthError('');
                  }}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  className={`segment-btn ${authMode === 'register' ? 'active' : ''}`}
                  onClick={() => {
                    setAuthMode('register');
                    setAuthError('');
                  }}
                >
                  Sign Up
                </button>
              </div>

              <form onSubmit={handleAuthSubmit}>
                {authMode === 'register' && (
                  <label>
                    Name (Optional)
                    <input
                      type="text"
                      placeholder="Your name"
                      value={authName}
                      onChange={(e) => setAuthName(e.target.value)}
                    />
                  </label>
                )}

                <label>
                  Email
                  <input
                    type="email"
                    required
                    placeholder="you@example.com"
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                  />
                </label>

                <label>
                  Password
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Minimum 6 characters"
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                  />
                </label>

                {authError && <div className="auth-error">{authError}</div>}

                <button type="submit" className="submit-btn" disabled={authLoading}>
                  {authLoading
                    ? 'Please wait...'
                    : authMode === 'register'
                    ? 'Create Account & Sync'
                    : 'Sign In & Sync'}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className={`toast toast-${toast.type}`}>
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
