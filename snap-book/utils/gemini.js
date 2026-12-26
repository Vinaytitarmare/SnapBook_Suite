export const summarizeContent = async (metadata, userNote, apiKey, modelName = 'gemini-2.0-flash') => {
  if (!apiKey) {
    throw new Error('Missing Gemini API Key. Please save it in settings first.');
  }

  const cleanModel = (modelName && modelName.trim()) ? modelName.trim() : 'gemini-2.0-flash';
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
For YouTube, generate 3 to 6 key timestamps indicating important sections of the video based on the title/description context.
`;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        contents: [{
          parts: [{
            text: prompt
          }]
        }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.2
        }
      })
    });

    if (!response.ok) {
      const errBody = await response.text();
      throw new Error(`Gemini API Error (${response.status}): ${errBody || response.statusText}`);
    }

    const resJson = await response.json();
    const textResponse = resJson?.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!textResponse) {
      throw new Error('Invalid response format returned by Gemini.');
    }

    return JSON.parse(textResponse.trim());

  } catch (err) {
    console.error('Gemini Summarization failed:', err);
    throw err;
  }
};
