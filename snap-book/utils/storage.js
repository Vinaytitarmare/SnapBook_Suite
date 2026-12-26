import AsyncStorage from '@react-native-async-storage/async-storage';

const POSTS_KEY = '@snapbook_posts';
const API_KEY_KEY = '@snapbook_api_key';
const GEMINI_MODEL_KEY = '@snapbook_gemini_model';
const QUEUE_KEY = '@snapbook_offline_queue';

export const DEFAULT_GEMINI_MODEL = 'gemini-2.0-flash';

export const storage = {
  async getPosts() {
    try {
      const jsonValue = await AsyncStorage.getItem(POSTS_KEY);
      return jsonValue != null ? JSON.parse(jsonValue) : [];
    } catch (e) {
      console.error('Error reading posts from storage:', e);
      return [];
    }
  },

  async savePost(newPost) {
    try {
      const posts = await this.getPosts();
      const updatedPosts = [
        newPost,
        ...posts.filter((post) => post.id !== newPost.id)
      ];
      await AsyncStorage.setItem(POSTS_KEY, JSON.stringify(updatedPosts));
      return updatedPosts;
    } catch (e) {
      console.error('Error saving post to storage:', e);
      throw e;
    }
  },

  async updatePost(updatedPost) {
    try {
      const posts = await this.getPosts();
      const updatedPosts = posts.map((post) =>
        post.id === updatedPost.id ? { ...post, ...updatedPost } : post
      );
      await AsyncStorage.setItem(POSTS_KEY, JSON.stringify(updatedPosts));
      return updatedPosts;
    } catch (e) {
      console.error('Error updating post in storage:', e);
      throw e;
    }
  },

  async deletePost(id) {
    try {
      const posts = await this.getPosts();
      const updatedPosts = posts.filter((post) => post.id !== id);
      await AsyncStorage.setItem(POSTS_KEY, JSON.stringify(updatedPosts));
      return updatedPosts;
    } catch (e) {
      console.error('Error deleting post from storage:', e);
      throw e;
    }
  },

  async saveAllPosts(updatedPosts) {
    try {
      await AsyncStorage.setItem(POSTS_KEY, JSON.stringify(updatedPosts));
      return updatedPosts;
    } catch (e) {
      console.error('Error overwriting posts in storage:', e);
      throw e;
    }
  },

  async getApiKey() {
    try {
      return await AsyncStorage.getItem(API_KEY_KEY) || '';
    } catch (e) {
      console.error('Error reading API key:', e);
      return '';
    }
  },

  async saveApiKey(key) {
    try {
      await AsyncStorage.setItem(API_KEY_KEY, key);
      return true;
    } catch (e) {
      console.error('Error saving API key:', e);
      return false;
    }
  },

  async getGeminiModel() {
    try {
      const model = await AsyncStorage.getItem(GEMINI_MODEL_KEY);
      return (model && model.trim()) ? model.trim() : DEFAULT_GEMINI_MODEL;
    } catch (e) {
      console.error('Error reading Gemini model:', e);
      return DEFAULT_GEMINI_MODEL;
    }
  },

  async saveGeminiModel(modelName) {
    try {
      const clean = (modelName && modelName.trim()) ? modelName.trim() : DEFAULT_GEMINI_MODEL;
      await AsyncStorage.setItem(GEMINI_MODEL_KEY, clean);
      return true;
    } catch (e) {
      console.error('Error saving Gemini model:', e);
      return false;
    }
  },

  async getAutoDeletePeriod() {
    try {
      return await AsyncStorage.getItem('@snapbook_auto_delete') || '1_month';
    } catch (e) {
      console.error('Error reading auto-delete period:', e);
      return '1_month';
    }
  },

  async saveAutoDeletePeriod(period) {
    try {
      await AsyncStorage.setItem('@snapbook_auto_delete', period);
      return true;
    } catch (e) {
      console.error('Error saving auto-delete period:', e);
      return false;
    }
  },

  async getQueue() {
    try {
      const jsonValue = await AsyncStorage.getItem(QUEUE_KEY);
      return jsonValue != null ? JSON.parse(jsonValue) : [];
    } catch (e) {
      console.error('Error reading offline queue:', e);
      return [];
    }
  },

  async addToQueue(item) {
    try {
      const queue = await this.getQueue();
      const updatedQueue = [...queue.filter((q) => q.id !== item.id), item];
      await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(updatedQueue));
      return updatedQueue;
    } catch (e) {
      console.error('Error adding to offline queue:', e);
      return [];
    }
  },

  async removeFromQueue(id) {
    try {
      const queue = await this.getQueue();
      const updatedQueue = queue.filter((q) => q.id !== id);
      await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(updatedQueue));
      return updatedQueue;
    } catch (e) {
      console.error('Error removing from offline queue:', e);
      return [];
    }
  },

  async clearQueue() {
    try {
      await AsyncStorage.removeItem(QUEUE_KEY);
      return [];
    } catch (e) {
      console.error('Error clearing offline queue:', e);
      return [];
    }
  }
};
