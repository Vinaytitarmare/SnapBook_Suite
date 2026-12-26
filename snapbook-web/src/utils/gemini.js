export const getDomainName = (url) => {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./i, '');
  } catch {
    return 'webpage';
  }
};

export const getYoutubeVideoId = (url) => {
  const regExp = /^.*(youtu\.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=|shorts\/)([^#&?]*).*/;
  const match = (url || '').match(regExp);
  return match && match[2] && match[2].length === 11 ? match[2] : null;
};

export const detectPlatformAndDomain = (url) => {
  const cleanUrl = (url || '').trim();
  const domain = getDomainName(cleanUrl);
  const ytId = getYoutubeVideoId(cleanUrl);

  let platform = 'web';
  if (ytId || domain.includes('youtube.com') || domain.includes('youtu.be')) platform = 'youtube';
  else if (domain.includes('linkedin.com')) platform = 'linkedin';
  else if (domain.includes('instagram.com')) platform = 'instagram';
  else if (domain.includes('medium.com')) platform = 'medium';
  else if (domain.includes('twitter.com') || domain.includes('x.com')) platform = 'twitter';

  return { domain, platform, ytId, cleanUrl };
};

export const extractMetadataWeb = async (url) => {
  const { domain, platform, ytId, cleanUrl } = detectPlatformAndDomain(url);

  if (ytId) {
    try {
      const oembedUrl = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${ytId}&format=json`;
      const res = await fetch(oembedUrl);
      if (res.ok) {
        const data = await res.json();
        return {
          title: data.title || `YouTube Video (${ytId})`,
          description: `YouTube video from channel: ${data.author_name || 'Unknown'}`,
          platform: 'youtube',
          url: cleanUrl,
          domain
        };
      }
    } catch {
    }
  }

  return {
    title: `${platform.charAt(0).toUpperCase() + platform.slice(1)} Link — ${domain}`,
    description: `Saved webpage from ${domain}.`,
    platform,
    url: cleanUrl,
    domain
  };
};

export const summarizeContent = async (metadata, userNote, apiKey, modelName = 'gemini-2.0-flash') => {
  if (!apiKey) {
    throw new Error('Missing Gemini API Key.');
  }

  const cleanModel = modelName && modelName.trim() ? modelName.trim() : 'gemini-2.0-flash';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${cleanModel}:generateContent?key=${apiKey}`;

  const prompt = `
You are a smart content organizer. Analyze the following content item and return a structured JSON response.

URL: ${metadata.url}
Platform: ${metadata.platform}
Title: ${metadata.title}
Raw Description/Context: ${metadata.description}
User's Personal Note: ${userNote || 'None'}

Return ONLY a JSON object matching this schema:
{
  "name": "Title of the content (clean, concise, formatted)",
  "platform": "youtube" | "linkedin" | "instagram" | "medium" | "twitter" | "web",
  "summary": "A high-quality 2-to-3 sentence summary of the post/content.",
  "emotion": "A single word representing the mood/tone (e.g., Inspiring, Educational, Curious, Humorous, Warning, Nostalgic) paired with a single relevant emoji.",
  "keywords": ["tag1", "tag2", "tag3"],
  "timestamps": [
    {
      "time": "MM:SS",
      "seconds": 125,
      "label": "Brief description of the section topic"
    }
  ]
}

Note: If the platform is NOT youtube, return an empty array for "timestamps".
For YouTube, generate 3 to 6 key timestamps indicating important sections based on the context.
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
    const errText = await response.text();
    throw new Error(`Gemini API Error (${response.status}): ${errText || response.statusText}`);
  }

  const json = await response.json();
  const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('Invalid response returned by Gemini.');
  }
  return JSON.parse(text.trim());
};

export const PLATFORM_META = {
  youtube: { label: 'YouTube', color: '#B42318' },
  linkedin: { label: 'LinkedIn', color: '#1D4E89' },
  instagram: { label: 'Instagram', color: '#9D174D' },
  medium: { label: 'Medium', color: '#2F5D50' },
  twitter: { label: 'Twitter / X', color: '#334155' },
  web: { label: 'Web', color: '#5C5850' }
};
