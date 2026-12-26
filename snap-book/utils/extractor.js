const getDomainName = (url) => {
  try {
    const matches = url.match(/^https?:\/\/([^/?#]+)(?:[/?#]|$)/i);
    return matches && matches[1] ? matches[1].replace('www.', '') : 'Webpage';
  } catch (e) {
    return 'Webpage';
  }
};

const getYoutubeVideoId = (url) => {
  const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/;
  const match = url.match(regExp);
  return (match && match[2].length === 11) ? match[2] : null;
};

export const detectPlatformAndDomain = (url) => {
  const cleanUrl = (url || '').trim();
  const domain = getDomainName(cleanUrl);
  const ytId = getYoutubeVideoId(cleanUrl);

  let platform = 'web';
  if (domain.includes('linkedin.com')) platform = 'linkedin';
  else if (domain.includes('instagram.com')) platform = 'instagram';
  else if (domain.includes('medium.com')) platform = 'medium';
  else if (domain.includes('twitter.com') || domain.includes('x.com')) platform = 'twitter';
  else if (ytId) platform = 'youtube';

  return { domain, platform, ytId, cleanUrl };
};

export const extractMetadata = async (url) => {
  const { domain, platform, ytId, cleanUrl } = detectPlatformAndDomain(url);

  if (ytId) {
    try {
      const oembedUrl = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${ytId}&format=json`;
      const response = await fetch(oembedUrl);
      if (response.ok) {
        const data = await response.json();
        return {
          title: data.title || `YouTube Video (${ytId})`,
          description: `YouTube video from channel: ${data.author_name || 'Unknown'}`,
          platform: 'youtube',
          url: cleanUrl
        };
      }
    } catch (e) {
      console.warn('YouTube oEmbed fetch failed, falling back to direct parse:', e);
    }
  }

  try {
    const response = await fetch(cleanUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/84.0.4147.105 Mobile Safari/537.36'
      }
    });

    if (!response.ok) {
      throw new Error(`HTTP Error ${response.status}`);
    }

    const html = await response.text();

    const titleMatch = html.match(/<meta\s+property=["']og:title["']\s+content=["'](.*?)["']/i) ||
                       html.match(/<meta\s+name=["']title["']\s+content=["'](.*?)["']/i) ||
                       html.match(/<title>(.*?)<\/title>/i);

    const descMatch = html.match(/<meta\s+property=["']og:description["']\s+content=["'](.*?)["']/i) ||
                      html.match(/<meta\s+name=["']description["']\s+content=["'](.*?)["']/i);

    return {
      title: titleMatch ? titleMatch[1].replace(/&#(\d+);/g, (match, dec) => String.fromCharCode(dec)) : `${platform.toUpperCase()} Post`,
      description: descMatch ? descMatch[1].replace(/&#(\d+);/g, (match, dec) => String.fromCharCode(dec)) : `Shared content from ${domain}`,
      platform,
      url: cleanUrl
    };

  } catch (err) {
    console.warn('HTML extraction failed, using fallback details:', err.message);
    return {
      title: `${platform.charAt(0).toUpperCase() + platform.slice(1)} Link`,
      description: `A shared link from ${domain}.`,
      platform,
      url: cleanUrl
    };
  }
};
