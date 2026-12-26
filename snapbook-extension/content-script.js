(() => {
  window.postMessage({ type: 'SNAPBOOK_EXTENSION_READY' }, '*');

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || typeof event.data !== 'object') return;

    if (event.data.type === 'SNAPBOOK_WEB_REQUEST_SYNC') {
      chrome.runtime.sendMessage({ type: 'SNAPBOOK_GET_POSTS' }, (response) => {
        if (chrome.runtime.lastError || !response) return;
        window.postMessage(
          {
            type: 'SNAPBOOK_EXTENSION_SYNC',
            userId: response.userId || null,
            posts: response.posts || []
          },
          '*'
        );
      });
    }

    if (event.data.type === 'SNAPBOOK_WEB_PUSH_POSTS' && Array.isArray(event.data.posts)) {
      chrome.runtime.sendMessage(
        {
          type: 'SNAPBOOK_PUSH_POSTS',
          userId: event.data.userId || null,
          posts: event.data.posts
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
    }
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === 'SNAPBOOK_EXTENSION_SYNC' && Array.isArray(message.posts)) {
      window.postMessage(
        {
          type: 'SNAPBOOK_EXTENSION_SYNC',
          userId: message.userId || null,
          posts: message.posts
        },
        '*'
      );
    }
  });
})();
