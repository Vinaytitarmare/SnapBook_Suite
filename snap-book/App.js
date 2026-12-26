import React, { useState, useEffect, useRef, Component } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  ScrollView,
  TouchableOpacity,
  Modal,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform as RNPlatform,
  Linking,
  Share,
  AppState,
  BackHandler,
  RefreshControl,
  Alert
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useShareIntent } from 'expo-share-intent';

import { storage, DEFAULT_GEMINI_MODEL } from './utils/storage';
import { extractMetadata, detectPlatformAndDomain } from './utils/extractor';
import { summarizeContent } from './utils/gemini';

const showAlert = (title, message) => {
  if (RNPlatform.OS === 'web' && typeof window !== 'undefined' && typeof window.alert === 'function') {
    window.alert(message ? `${title}\n\n${message}` : title);
  } else {
    Alert.alert(title || 'Snapbook', message || '');
  }
};

class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected error occurred.'
    };
  }

  componentDidCatch(error, info) {
    console.error('Snapbook ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <View style={styles.errorBoundaryContainer}>
          <Text style={styles.errorBoundaryTitle}>Something went wrong</Text>
          <Text style={styles.errorBoundaryMessage}>{this.state.errorMessage}</Text>
          <TouchableOpacity
            style={styles.errorBoundaryBtn}
            onPress={() => this.setState({ hasError: false, errorMessage: '' })}
          >
            <Text style={styles.errorBoundaryBtnText}>Try Again</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <SnapbookApp />
    </AppErrorBoundary>
  );
}

function SnapbookApp() {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent({
    debug: false,
    resetOnBackground: true
  });

  const [posts, setPosts] = useState([]);
  const [sharedIntentData, setSharedIntentData] = useState(null);
  const [apiKey, setApiKey] = useState('');
  const [geminiModel, setGeminiModel] = useState(DEFAULT_GEMINI_MODEL);
  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState('');
  const [autoDeletePeriod, setAutoDeletePeriod] = useState('1_month');

  const [queueCount, setQueueCount] = useState(0);
  const [isSyncingQueue, setIsSyncingQueue] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState('all');
  const [selectedPost, setSelectedPost] = useState(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  const [newUrl, setNewUrl] = useState('');
  const [newNote, setNewNote] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [geminiModelInput, setGeminiModelInput] = useState(DEFAULT_GEMINI_MODEL);
  const [importTextInput, setImportTextInput] = useState('');

  const [isEditingPost, setIsEditingPost] = useState(false);
  const [editName, setEditName] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editKeywords, setEditKeywords] = useState('');

  const [clipboardUrl, setClipboardUrl] = useState('');
  const [clipboardNote, setClipboardNote] = useState('');
  const [showClipboardBanner, setShowClipboardBanner] = useState(false);

  const appState = useRef(AppState.currentState);

  useEffect(() => {
    loadInitialData();

    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (
        appState.current.match(/inactive|background/) &&
        nextAppState === 'active'
      ) {
        checkClipboardContent();
        processOfflineQueue();
      }
      appState.current = nextAppState;
    });

    setTimeout(() => {
      checkClipboardContent();
    }, 1000);

    return () => {
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    const sharedText = shareIntent?.text || shareIntent?.webUrl;
    if (hasShareIntent && sharedText) {
      const urlRegex = /(https?:\/\/[^\s]+)/g;
      const match = sharedText.match(urlRegex);

      if (match && match[0]) {
        const url = match[0];
        setSharedIntentData({ url, note: '' });
      } else {
        showAlert('Invalid Link', 'Shared text does not contain a valid web link: ' + sharedText);
      }
      resetShareIntent();
    }
  }, [hasShareIntent, shareIntent]);

  const loadInitialData = async () => {
    try {
      const savedKey = await storage.getApiKey();
      setApiKey(savedKey);
      setApiKeyInput(savedKey);

      const savedModel = await storage.getGeminiModel();
      setGeminiModel(savedModel);
      setGeminiModelInput(savedModel);

      const period = await storage.getAutoDeletePeriod();
      setAutoDeletePeriod(period);

      const savedPosts = await storage.getPosts();
      const cleanedPosts = await runAutoDeleteCleanup(savedPosts, period);
      setPosts(cleanedPosts);

      const currentQueue = await storage.getQueue();
      setQueueCount(currentQueue.length);

      if (currentQueue.length > 0 && savedKey) {
        processOfflineQueue();
      }
    } catch (e) {
      console.error('Failed to load initial storage data:', e);
    }
  };

  const runAutoDeleteCleanup = async (postsList, period) => {
    if (!period || period === 'never' || postsList.length === 0) {
      return postsList;
    }

    let limitMs = 0;
    if (period === '1_week') limitMs = 7 * 24 * 60 * 60 * 1000;
    else if (period === '1_month') limitMs = 30 * 24 * 60 * 60 * 1000;
    else if (period === '3_months') limitMs = 90 * 24 * 60 * 60 * 1000;
    else if (period === '6_months') limitMs = 180 * 24 * 60 * 60 * 1000;

    if (limitMs === 0) return postsList;

    const expirationTime = Date.now() - limitMs;
    const cleaned = postsList.filter((post) => {
      if (!post || !post.createdAt) return true;
      const postTime = new Date(post.createdAt).getTime();
      if (Number.isNaN(postTime)) return true;
      return postTime >= expirationTime;
    });

    if (cleaned.length !== postsList.length) {
      await storage.saveAllPosts(cleaned);
    }
    return cleaned;
  };

  const checkClipboardContent = async () => {
    try {
      const text = await Clipboard.getStringAsync();
      const trimmedText = text ? text.trim() : '';

      if (trimmedText.startsWith('http://') || trimmedText.startsWith('https://')) {
        const currentPosts = await storage.getPosts();
        const exists = currentPosts.some(
          (post) => (post.url || '').toLowerCase() === trimmedText.toLowerCase()
        );

        if (!exists) {
          setClipboardUrl(trimmedText);
          setShowClipboardBanner(true);
        }
      }
    } catch (e) {
      console.warn('Failed to read clipboard:', e);
    }
  };

  const saveToOfflineQueue = async (urlToSave, noteToSave, isClipboard = false, isShareSheet = false) => {
    try {
      const fallbackMeta = detectPlatformAndDomain(urlToSave);
      const queuedId = Math.random().toString(36).substring(2, 11) + Date.now().toString(36);
      const queuedPost = {
        id: queuedId,
        url: urlToSave,
        name: `${fallbackMeta.platform.toUpperCase()} Snap (Offline)`,
        platform: fallbackMeta.platform,
        summary: 'Saved offline. Awaiting internet connection for Gemini AI summarization...',
        emotion: 'Queued ⏳',
        keywords: ['offline-queued'],
        timestamps: [],
        userNote: noteToSave || '',
        isStarred: false,
        isQueued: true,
        createdAt: new Date().toISOString()
      };

      const updatedList = await storage.savePost(queuedPost);
      await storage.addToQueue(queuedPost);
      setPosts(updatedList);
      setQueueCount((prev) => prev + 1);

      if (isClipboard) {
        setShowClipboardBanner(false);
        setClipboardUrl('');
        setClipboardNote('');
      } else if (!isShareSheet) {
        setShowAddModal(false);
        setNewUrl('');
        setNewNote('');
      }

      if (isShareSheet) {
        setSharedIntentData(null);
        showAlert('Offline Mode', 'Snap saved to offline queue! It will be summarized with Gemini once online.');
        if (RNPlatform.OS === 'android') {
          BackHandler.exitApp();
        }
      } else {
        showAlert('Offline Mode', 'Snap saved to queue! Gemini AI will summarize it automatically once online.');
      }
    } catch (e) {
      console.error('Failed to save to offline queue:', e);
      showAlert('Error', 'Failed to save offline snap.');
    }
  };

  const processOfflineQueue = async (isManual = false) => {
    if (isSyncingQueue) return;
    try {
      const currentQueue = await storage.getQueue();
      if (!currentQueue || currentQueue.length === 0) {
        setQueueCount(0);
        if (isManual) showAlert('Queue Empty', 'All snaps are already summarized.');
        return;
      }

      const activeApiKey = await storage.getApiKey();
      if (!activeApiKey) {
        if (isManual) {
          showAlert('API Key Needed', 'Please configure your Gemini API Key in settings to process queued snaps.');
          setShowSettingsModal(true);
        }
        return;
      }

      const activeModel = await storage.getGeminiModel();
      setIsSyncingQueue(true);

      let successCount = 0;
      let currentPosts = await storage.getPosts();

      for (const item of currentQueue) {
        try {
          const metadata = await extractMetadata(item.url);
          const summaryJson = await summarizeContent(metadata, item.userNote, activeApiKey, activeModel);

          const updatedPost = {
            id: item.id,
            url: item.url,
            name: summaryJson.name || metadata.title,
            platform: summaryJson.platform || metadata.platform || item.platform || 'web',
            summary: summaryJson.summary,
            emotion: summaryJson.emotion || 'Curious 🤔',
            keywords: summaryJson.keywords || [],
            timestamps: summaryJson.timestamps || [],
            userNote: item.userNote || '',
            isStarred: !!item.isStarred,
            isQueued: false,
            createdAt: item.createdAt || new Date().toISOString()
          };

          currentPosts = await storage.updatePost(updatedPost);
          await storage.removeFromQueue(item.id);
          successCount++;
        } catch (itemErr) {
          console.warn('Queued item failed (still offline or rate limited):', item.url, itemErr.message);
        }
      }

      setPosts(currentPosts);
      const remainingQueue = await storage.getQueue();
      setQueueCount(remainingQueue.length);

      if (successCount > 0) {
        if (isManual || successCount === currentQueue.length) {
          showAlert('Sync Complete', `Successfully summarized ${successCount} queued snap(s) with Gemini!`);
        }
      } else if (isManual) {
        showAlert('Sync Failed', 'Could not summarize queued snaps. Please check your internet connection and API settings.');
      }
    } catch (err) {
      console.error('Error processing queue:', err);
    } finally {
      setIsSyncingQueue(false);
      setRefreshing(false);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    const savedPosts = await storage.getPosts();
    setPosts(savedPosts);
    await processOfflineQueue(false);
    setRefreshing(false);
  };

  const handleAddPost = async (urlToSave, noteToSave, isClipboard = false) => {
    if (!urlToSave) return;

    if (!apiKey) {
      await saveToOfflineQueue(urlToSave, noteToSave, isClipboard, false);
      setShowSettingsModal(true);
      return;
    }

    setLoading(true);
    setLoadingMessage('Fetching web page metadata...');

    try {
      const metadata = await extractMetadata(urlToSave);

      setLoadingMessage(`Summarizing with ${geminiModel}...`);
      const summaryJson = await summarizeContent(metadata, noteToSave, apiKey, geminiModel);

      const newPost = {
        id: Math.random().toString(36).substring(2, 11) + Date.now().toString(36),
        url: urlToSave,
        name: summaryJson.name || metadata.title,
        platform: summaryJson.platform || metadata.platform || 'web',
        summary: summaryJson.summary,
        emotion: summaryJson.emotion || 'Curious 🤔',
        keywords: summaryJson.keywords || [],
        timestamps: summaryJson.timestamps || [],
        userNote: noteToSave || '',
        isStarred: false,
        isQueued: false,
        createdAt: new Date().toISOString()
      };

      const updatedList = await storage.savePost(newPost);
      setPosts(updatedList);

      if (isClipboard) {
        setShowClipboardBanner(false);
        setClipboardUrl('');
        setClipboardNote('');
      } else {
        setShowAddModal(false);
        setNewUrl('');
        setNewNote('');
      }
    } catch (err) {
      console.warn('Live summarization failed, saving to offline queue:', err.message);
      await saveToOfflineQueue(urlToSave, noteToSave, isClipboard, false);
    } finally {
      setLoading(false);
      setLoadingMessage('');
    }
  };

  const handleSaveSharedIntent = async (urlToSave, noteToSave) => {
    if (!urlToSave) return;

    if (!apiKey) {
      await saveToOfflineQueue(urlToSave, noteToSave, false, true);
      return;
    }

    setLoading(true);
    setLoadingMessage('Saving and summarizing in background...');

    try {
      const metadata = await extractMetadata(urlToSave);

      const summaryJson = await summarizeContent(metadata, noteToSave, apiKey, geminiModel);

      const newPost = {
        id: Math.random().toString(36).substring(2, 11) + Date.now().toString(36),
        url: urlToSave,
        name: summaryJson.name || metadata.title,
        platform: summaryJson.platform || metadata.platform || 'web',
        summary: summaryJson.summary,
        emotion: summaryJson.emotion || 'Curious 🤔',
        keywords: summaryJson.keywords || [],
        timestamps: summaryJson.timestamps || [],
        userNote: noteToSave || '',
        isStarred: false,
        isQueued: false,
        createdAt: new Date().toISOString()
      };

      const updated = await storage.savePost(newPost);
      setPosts(updated);

      setSharedIntentData(null);

      if (RNPlatform.OS === 'android') {
        BackHandler.exitApp();
      }
    } catch (err) {
      console.warn('Share intent online processing failed, falling back to offline queue:', err.message);
      await saveToOfflineQueue(urlToSave, noteToSave, false, true);
    } finally {
      setLoading(false);
      setLoadingMessage('');
    }
  };

  const handleDeletePost = async (id) => {
    try {
      const updatedList = await storage.deletePost(id);
      await storage.removeFromQueue(id);
      setPosts(updatedList);
      setSelectedPost(null);
      const remainingQueue = await storage.getQueue();
      setQueueCount(remainingQueue.length);
    } catch (e) {
      showAlert('Error', 'Failed to delete snap.');
    }
  };

  const handleToggleStar = async (post) => {
    try {
      const updated = posts.map((p) => {
        if (p.id === post.id) {
          return { ...p, isStarred: !p.isStarred };
        }
        return p;
      });
      await storage.saveAllPosts(updated);
      setPosts(updated);
      if (selectedPost && selectedPost.id === post.id) {
        setSelectedPost({ ...selectedPost, isStarred: !selectedPost.isStarred });
      }
    } catch (e) {
      showAlert('Error', 'Failed to update star state.');
    }
  };

  const handleSaveSettings = async () => {
    try {
      const trimmedKey = apiKeyInput.trim();
      const trimmedModel = (geminiModelInput && geminiModelInput.trim()) ? geminiModelInput.trim() : DEFAULT_GEMINI_MODEL;
      const keySuccess = await storage.saveApiKey(trimmedKey);
      const modelSuccess = await storage.saveGeminiModel(trimmedModel);
      const deleteSuccess = await storage.saveAutoDeletePeriod(autoDeletePeriod);

      if (keySuccess && modelSuccess && deleteSuccess) {
        setApiKey(trimmedKey);
        setGeminiModel(trimmedModel);

        const currentPosts = await storage.getPosts();
        const cleaned = await runAutoDeleteCleanup(currentPosts, autoDeletePeriod);
        setPosts(cleaned);

        setShowSettingsModal(false);
        showAlert('Settings Saved', `Model set to: ${trimmedModel}`);

        const queue = await storage.getQueue();
        if (queue.length > 0 && trimmedKey) {
          processOfflineQueue();
        }
      } else {
        showAlert('Error', 'Failed to save settings.');
      }
    } catch (e) {
      showAlert('Error', 'Failed to save settings.');
    }
  };

  const handleExportData = async () => {
    try {
      const dataStr = JSON.stringify(posts);
      await Clipboard.setStringAsync(dataStr);
      showAlert('Backup Copied', 'All snaps copied to clipboard as backup JSON text.');
    } catch (e) {
      showAlert('Error', 'Failed to copy backup text.');
    }
  };

  const handleImportData = async () => {
    if (!importTextInput.trim()) {
      showAlert('Missing Backup', 'Please paste the backup JSON text first.');
      return;
    }
    try {
      const parsed = JSON.parse(importTextInput.trim());
      if (Array.isArray(parsed)) {
        const isValid = parsed.every(item => item && item.id && item.url && item.name);
        if (isValid) {
          const merged = await storage.saveAllPosts(parsed);
          setPosts(merged);
          setImportTextInput('');
          showAlert('Restore Complete', `Successfully imported ${parsed.length} snaps!`);
        } else {
          showAlert('Invalid Format', 'Failed to restore. The backup text has an incorrect format.');
        }
      } else {
        showAlert('Invalid Backup', 'Backup must be a JSON array of posts.');
      }
    } catch (e) {
      showAlert('Parse Error', 'Failed to parse backup text. Make sure you copied the exact JSON string.');
    }
  };

  const handleStartEditing = () => {
    if (!selectedPost) return;
    setEditName(selectedPost.name);
    setEditNote(selectedPost.userNote || '');
    setEditKeywords(selectedPost.keywords ? selectedPost.keywords.join(', ') : '');
    setIsEditingPost(true);
  };

  const handleSavePostEdits = async () => {
    if (!editName.trim()) {
      showAlert('Validation Error', 'Post title cannot be empty.');
      return;
    }
    try {
      const keywordArray = editKeywords
        .split(',')
        .map(kw => kw.trim())
        .filter(Boolean);

      const updated = posts.map(p => {
        if (p.id === selectedPost.id) {
          return {
            ...p,
            name: editName.trim(),
            userNote: editNote.trim(),
            keywords: keywordArray
          };
        }
        return p;
      });

      await storage.saveAllPosts(updated);
      setPosts(updated);

      const newSelected = updated.find(p => p.id === selectedPost.id);
      setSelectedPost(newSelected);
      setIsEditingPost(false);
    } catch (e) {
      showAlert('Error', 'Failed to save edits.');
    }
  };

  const handleShareSummary = async (post) => {
    try {
      const message = `📌 *${post.name}* (${(post.platform || 'web').toUpperCase()})\n\n💡 *Summary:* ${post.summary}\n\n🧠 *Tone:* ${post.emotion}\n\n📝 *My Note:* ${post.userNote || 'None'}\n\n🔗 Link: ${post.url}`;
      await Share.share({ message });
    } catch (e) {
      console.warn('Share sheet failed:', e);
    }
  };

  const handleOpenTimestamp = (url, seconds) => {
    let cleanUrl = url;
    cleanUrl = cleanUrl.replace(/[?&]t=\d+s?/, '');
    const connector = cleanUrl.includes('?') ? '&' : '?';
    const finalUrl = `${cleanUrl}${connector}t=${seconds}s`;

    Linking.openURL(finalUrl).catch((err) => {
      console.error('Failed to open YouTube timestamp link:', err);
    });
  };

  const filteredPosts = posts.filter((post) => {
    if (!post) return false;
    const query = searchQuery.toLowerCase();
    const matchesSearch =
      (post.name || '').toLowerCase().includes(query) ||
      (post.summary || '').toLowerCase().includes(query) ||
      (Array.isArray(post.keywords) && post.keywords.some((kw) => String(kw).toLowerCase().includes(query))) ||
      (post.userNote || '').toLowerCase().includes(query);

    const matchesFilter =
      selectedFilter === 'all' ? true :
      selectedFilter === 'starred' ? post.isStarred === true :
      (post.platform || 'web') === selectedFilter;

    return matchesSearch && matchesFilter;
  });

  const getPlatformIcon = (platform) => {
    switch (platform) {
      case 'youtube':
        return <Feather name="video" size={16} color="#ef4444" />;
      case 'linkedin':
        return <Feather name="linkedin" size={16} color="#0077b5" />;
      case 'instagram':
        return <Feather name="instagram" size={16} color="#ec4899" />;
      case 'medium':
        return <Feather name="edit-3" size={16} color="#10b981" />;
      case 'twitter':
        return <Feather name="twitter" size={16} color="#1da1f2" />;
      default:
        return <Feather name="globe" size={16} color="#9ca3af" />;
    }
  };

  const getPlatformColor = (platform) => {
    switch (platform) {
      case 'youtube': return '#ef4444';
      case 'linkedin': return '#0077b5';
      case 'instagram': return '#ec4899';
      case 'medium': return '#10b981';
      case 'twitter': return '#1da1f2';
      default: return '#9ca3af';
    }
  };

  if (sharedIntentData) {
    return (
      <View style={styles.shareOverlayContainer}>
        <StatusBar style="light" />
        {loading ? (
          <View style={styles.shareOverlayCard}>
            <View style={styles.shareOverlayLoading}>
              <ActivityIndicator size="large" color="#3b82f6" />
              <Text style={styles.shareOverlayLoadingText}>{loadingMessage}</Text>
            </View>
          </View>
        ) : (
          <View style={styles.shareOverlayCard}>
            <View style={styles.shareOverlayHeader}>
              <Text style={styles.shareOverlayTitle}>Snap to Memory</Text>
              <TouchableOpacity
                onPress={() => {
                  setSharedIntentData(null);
                  if (RNPlatform.OS === 'android') {
                    BackHandler.exitApp();
                  }
                }}
              >
                <Feather name="x" size={20} color="#e5e7eb" />
              </TouchableOpacity>
            </View>

            <Text style={styles.shareOverlayUrl} numberOfLines={1}>
              {sharedIntentData.url}
            </Text>

            <Text style={styles.shareOverlayLabel}>Add Personal thoughts / context</Text>
            <TextInput
              placeholder="Why are you saving this link? (Optional)..."
              placeholderTextColor="#4b5563"
              value={sharedIntentData.note}
              onChangeText={(text) => setSharedIntentData({ ...sharedIntentData, note: text })}
              style={styles.shareOverlayInput}
              multiline
              numberOfLines={3}
            />

            <View style={styles.shareOverlayActions}>
              <TouchableOpacity
                style={styles.shareOverlayCancel}
                onPress={() => {
                  setSharedIntentData(null);
                  if (RNPlatform.OS === 'android') {
                    BackHandler.exitApp();
                  }
                }}
              >
                <Text style={styles.shareOverlayCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.shareOverlaySubmit}
                onPress={() => handleSaveSharedIntent(sharedIntentData.url, sharedIntentData.note)}
              >
                <Text style={styles.shareOverlaySubmitText}>Snap & Exit</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar style="light" />

      <View style={styles.header}>
        <Text style={styles.headerTitle}>Snapbook</Text>
        <View style={styles.headerActions}>
          <TouchableOpacity
            style={styles.headerBtn}
            onPress={() => setShowSettingsModal(true)}
            activeOpacity={0.7}
          >
            <Feather name="settings" size={20} color="#e5e7eb" />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.headerBtn, styles.addBtnBg]}
            onPress={() => setShowAddModal(true)}
            activeOpacity={0.7}
          >
            <Feather name="plus" size={20} color="#000" />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#3b82f6"
            colors={['#3b82f6']}
          />
        }
      >
        <View style={styles.searchContainer}>
          <Feather name="search" size={18} color="#9ca3af" style={styles.searchIcon} />
          <TextInput
            placeholder="Search summaries, notes, keywords..."
            placeholderTextColor="#6b7280"
            value={searchQuery}
            onChangeText={setSearchQuery}
            style={styles.searchInput}
          />
          {searchQuery !== '' && (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <Feather name="x" size={18} color="#9ca3af" />
            </TouchableOpacity>
          )}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.filtersScroll}
          contentContainerStyle={styles.filtersContainer}
        >
          {['all', 'starred', 'youtube', 'linkedin', 'instagram', 'medium', 'web'].map((filter) => (
            <TouchableOpacity
              key={filter}
              style={[
                styles.filterPill,
                selectedFilter === filter && styles.filterPillActive
              ]}
              onPress={() => setSelectedFilter(filter)}
            >
              <Text
                style={[
                  styles.filterPillText,
                  selectedFilter === filter && styles.filterPillTextActive
                ]}
              >
                {filter === 'all' ? 'All Snaps' :
                 filter === 'starred' ? '⭐ Starred' :
                 filter.charAt(0).toUpperCase() + filter.slice(1)}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {showClipboardBanner && (
          <View style={styles.clipboardBanner}>
            <View style={styles.clipboardHeader}>
              <View style={styles.clipboardTitleRow}>
                <Ionicons name="clipboard-outline" size={18} color="#3b82f6" />
                <Text style={styles.clipboardTitle}>Link found in clipboard</Text>
              </View>
              <TouchableOpacity onPress={() => setShowClipboardBanner(false)}>
                <Feather name="x" size={18} color="#9ca3af" />
              </TouchableOpacity>
            </View>
            <Text style={styles.clipboardUrlText} numberOfLines={1}>
              {clipboardUrl}
            </Text>

            <TextInput
              placeholder="Add personal note (e.g. why you saved this)..."
              placeholderTextColor="#4b5563"
              value={clipboardNote}
              onChangeText={setClipboardNote}
              style={styles.clipboardInput}
              multiline
              numberOfLines={2}
            />

            <View style={styles.clipboardActionRow}>
              <TouchableOpacity
                style={styles.clipboardCancelBtn}
                onPress={() => setShowClipboardBanner(false)}
              >
                <Text style={styles.clipboardCancelBtnText}>Dismiss</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.clipboardSaveBtn}
                onPress={() => handleAddPost(clipboardUrl, clipboardNote, true)}
              >
                <Text style={styles.clipboardSaveBtnText}>Snap & Analyze</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {!apiKey && (
          <TouchableOpacity
            style={styles.warningBanner}
            onPress={() => setShowSettingsModal(true)}
            activeOpacity={0.9}
          >
            <Feather name="alert-triangle" size={18} color="#f59e0b" style={styles.warningIcon} />
            <View style={{ flex: 1 }}>
              <Text style={styles.warningTitle}>API Key Required</Text>
              <Text style={styles.warningDesc}>Tap here to enter your Gemini API Key to summarize bookmarks.</Text>
            </View>
          </TouchableOpacity>
        )}

        {queueCount > 0 && (
          <View style={styles.queueBanner}>
            <View style={styles.queueBannerLeft}>
              <Feather name="clock" size={18} color="#f59e0b" style={styles.warningIcon} />
              <View style={{ flex: 1 }}>
                <Text style={styles.queueBannerTitle}>
                  {queueCount} {queueCount === 1 ? 'Snap' : 'Snaps'} in Offline Queue
                </Text>
                <Text style={styles.queueBannerDesc}>
                  Saved offline. Tap sync when online to generate AI summaries.
                </Text>
              </View>
            </View>
            <TouchableOpacity
              style={styles.queueSyncBtn}
              onPress={() => processOfflineQueue(true)}
              disabled={isSyncingQueue}
              activeOpacity={0.8}
            >
              {isSyncingQueue ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Feather name="refresh-cw" size={13} color="#fff" style={{ marginRight: 5 }} />
                  <Text style={styles.queueSyncBtnText}>Sync</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        )}

        {filteredPosts.length === 0 ? (
          <View style={styles.emptyContainer}>
            <MaterialCommunityIcons name="bookmark-minus-outline" size={64} color="#374151" />
            <Text style={styles.emptyTitle}>No snaps found</Text>
            <Text style={styles.emptySubtitle}>
              {searchQuery ? 'Try clearing your search query' : 'Copy a URL and open this app, or tap + to manually save one.'}
            </Text>
          </View>
        ) : (
          filteredPosts.map((post) => (
            <TouchableOpacity
              key={post.id}
              style={styles.card}
              onPress={() => setSelectedPost(post)}
              activeOpacity={0.8}
            >
              <View style={styles.cardHeader}>
                <View style={styles.cardPlatformRow}>
                  {getPlatformIcon(post.platform)}
                  <Text style={[styles.cardPlatformText, { color: getPlatformColor(post.platform) }]}>
                    {(post.platform || 'web').toUpperCase()}
                  </Text>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <TouchableOpacity
                    style={{ padding: 4, marginRight: 8 }}
                    onPress={() => handleToggleStar(post)}
                  >
                    <Ionicons
                      name={post.isStarred ? "star" : "star-outline"}
                      size={18}
                      color={post.isStarred ? "#f59e0b" : "#9ca3af"}
                    />
                  </TouchableOpacity>

                  {post.isQueued && (
                    <View style={styles.queuedBadge}>
                      <Feather name="clock" size={10} color="#f59e0b" style={{ marginRight: 3 }} />
                      <Text style={styles.queuedBadgeText}>Queued</Text>
                    </View>
                  )}

                  <View style={styles.emotionBadge}>
                    <Text style={styles.emotionBadgeText}>{post.emotion}</Text>
                  </View>
                </View>
              </View>

              <Text style={styles.cardTitle} numberOfLines={2}>
                {post.name}
              </Text>

              <Text style={styles.cardSnippet} numberOfLines={3}>
                {post.summary}
              </Text>

              {post.userNote ? (
                <View style={styles.cardNoteSnippetContainer}>
                  <Feather name="message-square" size={12} color="#9ca3af" style={styles.cardNoteIcon} />
                  <Text style={styles.cardNoteSnippet} numberOfLines={1}>
                    "{post.userNote}"
                  </Text>
                </View>
              ) : null}

              {post.keywords && post.keywords.length > 0 && (
                <View style={styles.cardTagsRow}>
                  {post.keywords.slice(0, 3).map((kw, i) => (
                    <TouchableOpacity
                      key={i}
                      style={styles.cardTag}
                      onPress={() => setSearchQuery(kw)}
                    >
                      <Text style={styles.cardTagText}>#{kw.toLowerCase()}</Text>
                    </TouchableOpacity>
                  ))}
                  {post.keywords.length > 3 && (
                    <Text style={styles.tagCountText}>+{post.keywords.length - 3} more</Text>
                  )}
                </View>
              )}
            </TouchableOpacity>
          ))
        )}
      </ScrollView>

      {loading && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="large" color="#3b82f6" />
          <Text style={styles.loadingText}>{loadingMessage}</Text>
        </View>
      )}

      <Modal
        visible={showAddModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowAddModal(false)}
      >
        <KeyboardAvoidingView
          behavior={RNPlatform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalBackdrop}
        >
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Snap New Content</Text>
              <TouchableOpacity onPress={() => setShowAddModal(false)}>
                <Feather name="x" size={22} color="#e5e7eb" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalForm} keyboardShouldPersistTaps="handled">
              <Text style={styles.inputLabel}>Content URL</Text>
              <TextInput
                placeholder="https://..."
                placeholderTextColor="#4b5563"
                value={newUrl}
                onChangeText={setNewUrl}
                style={styles.textInput}
                keyboardType="url"
                autoCapitalize="none"
              />

              <Text style={styles.inputLabel}>Personal Notes / Context</Text>
              <TextInput
                placeholder="Why are you saving this? What are your thoughts?"
                placeholderTextColor="#4b5563"
                value={newNote}
                onChangeText={setNewNote}
                style={[styles.textInput, styles.textAreaInput]}
                multiline
                numberOfLines={4}
              />

              <TouchableOpacity
                style={[styles.submitBtn, !newUrl.trim() && styles.submitBtnDisabled]}
                disabled={!newUrl.trim()}
                onPress={() => handleAddPost(newUrl, newNote, false)}
                activeOpacity={0.8}
              >
                <Text style={styles.submitBtnText}>Add Snap & Summarize</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={showSettingsModal}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setShowSettingsModal(false)}
      >
        <View style={styles.modalBackdropCenter}>
          <View style={styles.smallModalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Developer Settings</Text>
              <TouchableOpacity onPress={() => setShowSettingsModal(false)}>
                <Feather name="x" size={20} color="#e5e7eb" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalForm} showsVerticalScrollIndicator={false}>
              <Text style={styles.inputLabel}>Gemini API Key</Text>
              <TextInput
                placeholder="Enter Gemini API Key..."
                placeholderTextColor="#4b5563"
                value={apiKeyInput}
                onChangeText={setApiKeyInput}
                style={styles.textInput}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
              />

              <Text style={styles.inputLabel}>Gemini Model Name</Text>
              <Text style={styles.inputSubLabel}>Tap a preset or type any model identifier:</Text>
              <View style={styles.modelPillsRow}>
                {[
                  'gemini-2.0-flash',
                  'gemini-1.5-flash',
                  'gemini-1.5-pro'
                ].map((m) => (
                  <TouchableOpacity
                    key={m}
                    style={[
                      styles.modelPill,
                      geminiModelInput === m && styles.modelPillActive
                    ]}
                    onPress={() => setGeminiModelInput(m)}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.modelPillText,
                        geminiModelInput === m && styles.modelPillTextActive
                      ]}
                    >
                      {m}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TextInput
                placeholder="e.g. gemini-2.0-flash, gemini-1.5-flash..."
                placeholderTextColor="#4b5563"
                value={geminiModelInput}
                onChangeText={setGeminiModelInput}
                style={styles.textInput}
                autoCapitalize="none"
                autoCorrect={false}
              />

              <Text style={styles.inputLabel}>Auto-Delete Snaps Older Than</Text>
              <View style={styles.autoDeleteContainer}>
                {[
                  { label: 'Never', value: 'never' },
                  { label: '1 Wk', value: '1_week' },
                  { label: '1 Mo', value: '1_month' },
                  { label: '3 Mo', value: '3_months' },
                  { label: '6 Mo', value: '6_months' }
                ].map((item) => (
                  <TouchableOpacity
                    key={item.value}
                    style={[
                      styles.autoDeleteOption,
                      autoDeletePeriod === item.value && styles.autoDeleteOptionActive
                    ]}
                    onPress={() => setAutoDeletePeriod(item.value)}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.autoDeleteOptionText,
                        autoDeletePeriod === item.value && styles.autoDeleteOptionTextActive
                      ]}
                    >
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.settingsSection}>
                <Text style={styles.settingsSectionHeader}>Backup & Restore</Text>
                <Text style={styles.laymanExplanation}>
                  Since all your snaps are saved offline only on this phone, use these buttons to back up or restore your data.
                </Text>

                <TouchableOpacity
                  style={styles.exportBtn}
                  onPress={handleExportData}
                  activeOpacity={0.8}
                >
                  <Feather name="copy" size={14} color="#e5e7eb" style={{ marginRight: 6 }} />
                  <Text style={styles.exportBtnText}>Copy Backup Text</Text>
                </TouchableOpacity>

                <Text style={styles.importLabel}>Paste Backup Text to Restore:</Text>
                <TextInput
                  placeholder='Paste JSON array string here...'
                  placeholderTextColor="#4b5563"
                  value={importTextInput}
                  onChangeText={setImportTextInput}
                  style={[styles.textInput, styles.importTextInput]}
                  multiline
                />

                <TouchableOpacity
                  style={styles.importBtn}
                  onPress={handleImportData}
                  activeOpacity={0.8}
                >
                  <Feather name="download" size={14} color="#000" style={{ marginRight: 6 }} />
                  <Text style={styles.importBtnText}>Restore Backup</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.settingsTip}>
                Your API key and preferences are stored offline in the application's local sandbox storage.
              </Text>

              <TouchableOpacity
                style={styles.submitBtn}
                onPress={handleSaveSettings}
                activeOpacity={0.8}
              >
                <Text style={styles.submitBtnText}>Save Settings</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {selectedPost && (
        <Modal
          visible={!!selectedPost}
          animationType="slide"
          transparent={true}
          onRequestClose={() => {
            setSelectedPost(null);
            setIsEditingPost(false);
          }}
        >
          <View style={styles.modalBackdrop}>
            <View style={[styles.modalContent, styles.fullModalContent]}>
              <View style={styles.modalHeader}>
                <View style={styles.cardPlatformRow}>
                  {getPlatformIcon(selectedPost.platform)}
                  <Text style={[styles.cardPlatformText, { color: getPlatformColor(selectedPost.platform) }]}>
                    {(selectedPost.platform || 'web').toUpperCase()}
                  </Text>
                </View>
                <View style={styles.detailHeaderActions}>
                  <TouchableOpacity
                    style={styles.detailActionBtn}
                    onPress={() => handleToggleStar(selectedPost)}
                  >
                    <Ionicons
                      name={selectedPost.isStarred ? "star" : "star-outline"}
                      size={20}
                      color={selectedPost.isStarred ? "#f59e0b" : "#e5e7eb"}
                    />
                  </TouchableOpacity>

                  {!isEditingPost && (
                    <TouchableOpacity
                      style={styles.detailActionBtn}
                      onPress={handleStartEditing}
                    >
                      <Feather name="edit-2" size={18} color="#e5e7eb" />
                    </TouchableOpacity>
                  )}

                  <TouchableOpacity
                    style={styles.detailActionBtn}
                    onPress={() => handleShareSummary(selectedPost)}
                  >
                    <Feather name="share-2" size={20} color="#e5e7eb" />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.detailActionBtn}
                    onPress={() => {
                      setSelectedPost(null);
                      setIsEditingPost(false);
                    }}
                  >
                    <Feather name="x" size={22} color="#e5e7eb" />
                  </TouchableOpacity>
                </View>
              </View>

              <ScrollView style={styles.detailScroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                {isEditingPost ? (
                  <View style={styles.editorContainer}>
                    <Text style={styles.editorLabel}>Title</Text>
                    <TextInput
                      value={editName}
                      onChangeText={setEditName}
                      style={styles.editorInput}
                      multiline
                    />

                    <Text style={styles.editorLabel}>My Personal Notes</Text>
                    <TextInput
                      value={editNote}
                      onChangeText={setEditNote}
                      placeholder="Add personal thoughts..."
                      placeholderTextColor="#4b5563"
                      style={[styles.editorInput, { height: 80, textAlignVertical: 'top' }]}
                      multiline
                    />

                    <Text style={styles.editorLabel}>Keywords (comma separated)</Text>
                    <TextInput
                      value={editKeywords}
                      onChangeText={setEditKeywords}
                      placeholder="tech, tutorial, learning..."
                      placeholderTextColor="#4b5563"
                      style={styles.editorInput}
                    />

                    <View style={styles.editorActionRow}>
                      <TouchableOpacity
                        style={styles.editorCancelBtn}
                        onPress={() => setIsEditingPost(false)}
                      >
                        <Text style={styles.editorCancelBtnText}>Cancel</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.editorSaveBtn}
                        onPress={handleSavePostEdits}
                      >
                        <Text style={styles.editorSaveBtnText}>Save Edits</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <>
                    <Text style={styles.detailTitle}>{selectedPost.name}</Text>

                    <TouchableOpacity
                      style={styles.linkButton}
                      onPress={() => Linking.openURL(selectedPost.url)}
                      activeOpacity={0.8}
                    >
                      <Feather name="external-link" size={14} color="#3b82f6" />
                      <Text style={styles.linkButtonText} numberOfLines={1}>
                        {selectedPost.url}
                      </Text>
                    </TouchableOpacity>

                    <View style={styles.detailMetaRow}>
                      <View style={styles.detailEmotionBadge}>
                        <Text style={styles.detailEmotionText}>Tone: {selectedPost.emotion}</Text>
                      </View>
                      <Text style={styles.detailDateText}>
                        Saved {new Date(selectedPost.createdAt).toLocaleDateString()}
                      </Text>
                    </View>

                    {selectedPost.isQueued && (
                      <View style={styles.detailQueuedNotice}>
                        <Feather name="clock" size={16} color="#f59e0b" style={{ marginRight: 8, marginTop: 2 }} />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.detailQueuedTitle}>Queued for Summarization</Text>
                          <Text style={styles.detailQueuedDesc}>
                            This snap was captured offline. Tap sync when online to analyze it with Gemini.
                          </Text>
                        </View>
                        <TouchableOpacity
                          style={styles.detailSyncBtn}
                          onPress={async () => {
                            await processOfflineQueue(true);
                            const refreshedPosts = await storage.getPosts();
                            const found = refreshedPosts.find((p) => p.id === selectedPost.id);
                            if (found) setSelectedPost(found);
                          }}
                          disabled={isSyncingQueue}
                          activeOpacity={0.8}
                        >
                          {isSyncingQueue ? (
                            <ActivityIndicator size="small" color="#fff" />
                          ) : (
                            <Text style={styles.detailSyncBtnText}>Sync Now</Text>
                          )}
                        </TouchableOpacity>
                      </View>
                    )}

                    <View style={styles.sectionContainer}>
                      <Text style={styles.sectionHeader}>AI Summary</Text>
                      <View style={styles.summaryBox}>
                        <Text style={styles.summaryText}>{selectedPost.summary}</Text>
                      </View>
                    </View>

                    {selectedPost.userNote ? (
                      <View style={styles.sectionContainer}>
                        <Text style={styles.sectionHeader}>My Personal Thoughts</Text>
                        <View style={styles.notesBox}>
                          <Text style={styles.notesText}>{selectedPost.userNote}</Text>
                        </View>
                      </View>
                    ) : null}

                    {selectedPost.platform === 'youtube' && selectedPost.timestamps && selectedPost.timestamps.length > 0 && (
                      <View style={styles.sectionContainer}>
                        <Text style={styles.sectionHeader}>Video Timeline Highlights</Text>
                        <View style={styles.timestampsList}>
                          {selectedPost.timestamps.map((t, idx) => (
                            <TouchableOpacity
                              key={idx}
                              style={styles.timestampItem}
                              onPress={() => handleOpenTimestamp(selectedPost.url, t.seconds)}
                              activeOpacity={0.7}
                            >
                              <View style={styles.timestampBadge}>
                                <Feather name="play" size={10} color="#ef4444" style={{ marginRight: 2 }} />
                                <Text style={styles.timestampBadgeText}>{t.time}</Text>
                              </View>
                              <Text style={styles.timestampLabel}>{t.label}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                    )}

                    {selectedPost.keywords && selectedPost.keywords.length > 0 && (
                      <View style={styles.sectionContainer}>
                        <Text style={styles.sectionHeader}>Keywords</Text>
                        <View style={styles.keywordsGrid}>
                          {selectedPost.keywords.map((kw, i) => (
                            <TouchableOpacity
                              key={i}
                              style={styles.keywordPill}
                              onPress={() => {
                                setSearchQuery(kw);
                                setSelectedPost(null);
                              }}
                            >
                              <Text style={styles.keywordPillText}>#{kw.toLowerCase()}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                    )}

                    <TouchableOpacity
                      style={styles.deleteButton}
                      onPress={() => handleDeletePost(selectedPost.id)}
                      activeOpacity={0.8}
                    >
                      <Feather name="trash-2" size={16} color="#ef4444" />
                      <Text style={styles.deleteButtonText}>Delete Snap</Text>
                    </TouchableOpacity>
                  </>
                )}
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0c0d12',
  },
  header: {
    paddingTop: RNPlatform.OS === 'ios' ? 54 : 44,
    paddingBottom: 12,
    paddingHorizontal: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#0c0d12',
    borderBottomWidth: 1,
    borderBottomColor: '#1d2030',
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#ffffff',
    letterSpacing: 0.5,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#161925',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 10,
  },
  addBtnBg: {
    backgroundColor: '#3b82f6',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#161925',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 46,
    marginTop: 16,
    borderWidth: 1,
    borderColor: '#1d2030',
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    color: '#e5e7eb',
    fontSize: 14,
  },
  filtersScroll: {
    marginTop: 14,
    marginBottom: 10,
  },
  filtersContainer: {
    paddingRight: 20,
  },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#161925',
    marginRight: 8,
    borderWidth: 1,
    borderColor: '#1d2030',
  },
  filterPillActive: {
    backgroundColor: '#3b82f6',
    borderColor: '#3b82f6',
  },
  filterPillText: {
    color: '#9ca3af',
    fontSize: 13,
    fontWeight: '500',
  },
  filterPillTextActive: {
    color: '#000000',
    fontWeight: '600',
  },
  clipboardBanner: {
    backgroundColor: '#111827',
    borderRadius: 14,
    padding: 16,
    marginTop: 10,
    marginBottom: 12,
    borderWidth: 1.5,
    borderColor: '#3b82f6',
  },
  clipboardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  clipboardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  clipboardTitle: {
    color: '#3b82f6',
    fontWeight: '600',
    fontSize: 14,
    marginLeft: 6,
  },
  clipboardUrlText: {
    color: '#9ca3af',
    fontSize: 12,
    marginTop: 6,
    marginBottom: 10,
  },
  clipboardInput: {
    backgroundColor: '#1f2937',
    color: '#e5e7eb',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    height: 48,
    textAlignVertical: 'top',
  },
  clipboardActionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 10,
  },
  clipboardCancelBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginRight: 10,
  },
  clipboardCancelBtnText: {
    color: '#9ca3af',
    fontSize: 13,
  },
  clipboardSaveBtn: {
    backgroundColor: '#3b82f6',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  clipboardSaveBtnText: {
    color: '#000000',
    fontWeight: '600',
    fontSize: 13,
  },
  warningBanner: {
    flexDirection: 'row',
    backgroundColor: 'rgba(245, 158, 11, 0.1)',
    borderRadius: 12,
    padding: 14,
    marginTop: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.25)',
  },
  warningIcon: {
    marginRight: 10,
    marginTop: 2,
  },
  warningTitle: {
    color: '#f59e0b',
    fontWeight: '600',
    fontSize: 14,
  },
  warningDesc: {
    color: '#d1d5db',
    fontSize: 12,
    marginTop: 2,
  },
  card: {
    backgroundColor: '#161925',
    borderRadius: 16,
    padding: 18,
    marginTop: 12,
    borderWidth: 1,
    borderColor: '#1d2030',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  cardPlatformRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cardPlatformText: {
    fontSize: 11,
    fontWeight: 'bold',
    marginLeft: 6,
    letterSpacing: 0.5,
  },
  emotionBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  emotionBadgeText: {
    color: '#e5e7eb',
    fontSize: 11,
    fontWeight: '500',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#ffffff',
    lineHeight: 22,
    marginBottom: 6,
  },
  cardSnippet: {
    fontSize: 13,
    color: '#9ca3af',
    lineHeight: 18,
    marginBottom: 12,
  },
  cardNoteSnippetContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1f2937',
    padding: 8,
    borderRadius: 8,
    marginBottom: 12,
  },
  cardNoteIcon: {
    marginRight: 6,
  },
  cardNoteSnippet: {
    flex: 1,
    fontSize: 12,
    fontStyle: 'italic',
    color: '#d1d5db',
  },
  cardTagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  cardTag: {
    backgroundColor: 'rgba(59, 130, 246, 0.1)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginRight: 6,
  },
  cardTagText: {
    color: '#60a5fa',
    fontSize: 11,
    fontWeight: '500',
  },
  tagCountText: {
    color: '#6b7280',
    fontSize: 11,
    marginLeft: 2,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 80,
  },
  emptyTitle: {
    color: '#e5e7eb',
    fontSize: 16,
    fontWeight: '600',
    marginTop: 16,
  },
  emptySubtitle: {
    color: '#6b7280',
    fontSize: 13,
    textAlign: 'center',
    paddingHorizontal: 40,
    marginTop: 6,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(12, 13, 18, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 999,
  },
  loadingText: {
    color: '#e5e7eb',
    fontSize: 14,
    marginTop: 14,
    fontWeight: '500',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'flex-end',
  },
  modalBackdropCenter: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: '#161925',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 16,
    paddingHorizontal: 20,
    paddingBottom: 40,
    maxHeight: '85%',
  },
  fullModalContent: {
    height: '90%',
    maxHeight: '90%',
  },
  smallModalContent: {
    backgroundColor: '#161925',
    borderRadius: 20,
    paddingHorizontal: 20,
    paddingVertical: 20,
    width: '90%',
    maxWidth: 400,
    maxHeight: '85%',
    borderWidth: 1,
    borderColor: '#1d2030',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#1d2030',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#ffffff',
  },
  modalForm: {
    marginTop: 18,
  },
  inputLabel: {
    color: '#e5e7eb',
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
  },
  textInput: {
    backgroundColor: '#0c0d12',
    color: '#ffffff',
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 48,
    fontSize: 14,
    borderWidth: 1,
    borderColor: '#1d2030',
    marginBottom: 20,
  },
  textAreaInput: {
    height: 100,
    textAlignVertical: 'top',
    paddingTop: 12,
  },
  submitBtn: {
    backgroundColor: '#3b82f6',
    borderRadius: 12,
    height: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  submitBtnDisabled: {
    backgroundColor: '#1d2030',
  },
  submitBtnText: {
    color: '#000000',
    fontWeight: 'bold',
    fontSize: 15,
  },
  settingsTip: {
    color: '#6b7280',
    fontSize: 11,
    lineHeight: 16,
    marginTop: 12,
    marginBottom: 20,
  },
  settingsSection: {
    borderTopWidth: 1,
    borderTopColor: '#1d2030',
    paddingTop: 16,
    marginTop: 10,
    marginBottom: 10,
  },
  settingsSectionHeader: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 8,
  },
  laymanExplanation: {
    color: '#9ca3af',
    fontSize: 12,
    lineHeight: 18,
    marginBottom: 14,
  },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1f2937',
    borderWidth: 1,
    borderColor: '#374151',
    borderRadius: 10,
    height: 40,
    marginBottom: 16,
  },
  exportBtnText: {
    color: '#e5e7eb',
    fontSize: 13,
    fontWeight: '600',
  },
  importLabel: {
    color: '#e5e7eb',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  importTextInput: {
    height: 60,
    textAlignVertical: 'top',
    paddingTop: 8,
    fontSize: 12,
  },
  importBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#10b981',
    borderRadius: 10,
    height: 40,
    marginBottom: 20,
  },
  importBtnText: {
    color: '#000000',
    fontSize: 13,
    fontWeight: '700',
  },
  detailScroll: {
    marginTop: 16,
  },
  detailTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#ffffff',
    lineHeight: 28,
  },
  linkButton: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    backgroundColor: 'rgba(59, 130, 246, 0.1)',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    alignSelf: 'flex-start',
  },
  linkButtonText: {
    color: '#3b82f6',
    fontSize: 12,
    marginLeft: 6,
    maxWidth: 250,
  },
  detailMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#1d2030',
  },
  detailEmotionBadge: {
    backgroundColor: '#1f2937',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  detailEmotionText: {
    color: '#e5e7eb',
    fontSize: 12,
    fontWeight: '600',
  },
  detailDateText: {
    color: '#6b7280',
    fontSize: 11,
  },
  detailHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  detailActionBtn: {
    padding: 8,
    marginLeft: 8,
  },
  sectionContainer: {
    marginTop: 20,
  },
  sectionHeader: {
    color: '#e5e7eb',
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  summaryBox: {
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#1d2030',
  },
  summaryText: {
    color: '#d1d5db',
    fontSize: 14,
    lineHeight: 22,
  },
  notesBox: {
    backgroundColor: 'rgba(16, 185, 129, 0.05)',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.15)',
  },
  notesText: {
    color: '#10b981',
    fontSize: 13,
    fontStyle: 'italic',
    lineHeight: 20,
  },
  keywordsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  keywordPill: {
    backgroundColor: 'rgba(59, 130, 246, 0.1)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    marginRight: 6,
    marginBottom: 6,
  },
  keywordPillText: {
    color: '#60a5fa',
    fontSize: 12,
  },
  timestampsList: {
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: '#1d2030',
  },
  timestampItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.03)',
  },
  timestampBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
    marginRight: 12,
  },
  timestampBadgeText: {
    color: '#ef4444',
    fontSize: 11,
    fontWeight: 'bold',
  },
  timestampLabel: {
    flex: 1,
    color: '#d1d5db',
    fontSize: 13,
  },
  deleteButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.2)',
    borderRadius: 12,
    height: 48,
    marginTop: 30,
    marginBottom: 20,
  },
  deleteButtonText: {
    color: '#ef4444',
    fontWeight: 'bold',
    fontSize: 14,
    marginLeft: 8,
  },
  autoDeleteContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#0c0d12',
    borderRadius: 12,
    padding: 4,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#1d2030',
  },
  autoDeleteOption: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  autoDeleteOptionActive: {
    backgroundColor: '#3b82f6',
  },
  autoDeleteOptionText: {
    color: '#9ca3af',
    fontSize: 11,
    fontWeight: '500',
  },
  autoDeleteOptionTextActive: {
    color: '#000000',
    fontWeight: '700',
  },
  editorContainer: {
    paddingVertical: 10,
  },
  editorLabel: {
    color: '#e5e7eb',
    fontSize: 13,
    fontWeight: '600',
    marginTop: 14,
    marginBottom: 6,
  },
  editorInput: {
    backgroundColor: '#0c0d12',
    color: '#ffffff',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    borderWidth: 1,
    borderColor: '#1d2030',
  },
  editorActionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 24,
    marginBottom: 20,
  },
  editorCancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginRight: 10,
  },
  editorCancelBtnText: {
    color: '#9ca3af',
    fontSize: 14,
    fontWeight: '600',
  },
  editorSaveBtn: {
    backgroundColor: '#3b82f6',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  editorSaveBtnText: {
    color: '#000000',
    fontSize: 14,
    fontWeight: '700',
  },
  shareOverlayContainer: {
    flex: 1,
    backgroundColor: '#0c0d12',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  shareOverlayCard: {
    backgroundColor: '#161925',
    borderRadius: 20,
    padding: 20,
    width: '100%',
    maxWidth: 400,
    borderWidth: 1,
    borderColor: '#1d2030',
  },
  shareOverlayHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#1d2030',
    paddingBottom: 12,
    marginBottom: 14,
  },
  shareOverlayTitle: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: 'bold',
  },
  shareOverlayUrl: {
    color: '#3b82f6',
    fontSize: 12,
    backgroundColor: 'rgba(59, 130, 246, 0.08)',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    marginBottom: 16,
  },
  shareOverlayLabel: {
    color: '#9ca3af',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 8,
  },
  shareOverlayInput: {
    backgroundColor: '#0c0d12',
    color: '#ffffff',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 14,
    borderWidth: 1,
    borderColor: '#1d2030',
    height: 80,
    textAlignVertical: 'top',
    marginBottom: 20,
  },
  shareOverlayActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  shareOverlayCancel: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginRight: 10,
  },
  shareOverlayCancelText: {
    color: '#9ca3af',
    fontSize: 14,
    fontWeight: '600',
  },
  shareOverlaySubmit: {
    backgroundColor: '#3b82f6',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  shareOverlaySubmitText: {
    color: '#000000',
    fontSize: 14,
    fontWeight: '700',
  },
  shareOverlayLoading: {
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 40,
  },
  shareOverlayLoadingText: {
    color: '#e5e7eb',
    fontSize: 14,
    marginTop: 14,
    fontWeight: '500',
  },
  queueBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderRadius: 14,
    padding: 14,
    marginTop: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.35)',
  },
  queueBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  queueBannerTitle: {
    color: '#f59e0b',
    fontWeight: '700',
    fontSize: 14,
  },
  queueBannerDesc: {
    color: '#d1d5db',
    fontSize: 12,
    marginTop: 2,
  },
  queueSyncBtn: {
    backgroundColor: '#f59e0b',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  queueSyncBtnText: {
    color: '#000000',
    fontSize: 12,
    fontWeight: '700',
  },
  queuedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginRight: 8,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.3)',
  },
  queuedBadgeText: {
    color: '#f59e0b',
    fontSize: 10,
    fontWeight: '600',
  },
  inputSubLabel: {
    color: '#9ca3af',
    fontSize: 12,
    marginBottom: 8,
    marginTop: -4,
  },
  modelPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  modelPill: {
    backgroundColor: '#1f2937',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#374151',
  },
  modelPillActive: {
    backgroundColor: 'rgba(59, 130, 246, 0.2)',
    borderColor: '#3b82f6',
  },
  modelPillText: {
    color: '#9ca3af',
    fontSize: 12,
    fontWeight: '500',
  },
  modelPillTextActive: {
    color: '#60a5fa',
    fontWeight: '700',
  },
  detailQueuedNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.3)',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
  },
  detailQueuedTitle: {
    color: '#f59e0b',
    fontSize: 13,
    fontWeight: '700',
  },
  detailQueuedDesc: {
    color: '#d1d5db',
    fontSize: 11,
    marginTop: 2,
  },
  detailSyncBtn: {
    backgroundColor: '#f59e0b',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    marginLeft: 10,
  },
  detailSyncBtnText: {
    color: '#000000',
    fontSize: 12,
    fontWeight: '700',
  },
  errorBoundaryContainer: {
    flex: 1,
    backgroundColor: '#0c0d12',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  errorBoundaryTitle: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 10,
  },
  errorBoundaryMessage: {
    color: '#9ca3af',
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 20,
  },
  errorBoundaryBtn: {
    backgroundColor: '#3b82f6',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
  },
  errorBoundaryBtnText: {
    color: '#000000',
    fontWeight: '700',
    fontSize: 14,
  },
});
