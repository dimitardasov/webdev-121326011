const { ModelUnavailableError } = require('./gemini');

function createGitHubModelsClient({
  token = process.env.GITHUB_MODELS_TOKEN,
  modelName = process.env.MODEL_NAME || 'openai/gpt-4o-mini',
  fetchImpl = fetch,
} = {}) {
  return {
    async suggestEvent(text, today) {
      if (!token) throw new ModelUnavailableError('GITHUB_MODELS_TOKEN is not set');

      const date = today instanceof Date ? today.toISOString().slice(0, 10) : String(today);
      const prompt = [
        'Extract event details from the announcement below.',
        `Today's date is ${date}.`,
        'Return only a JSON object with string fields title, startsAt, description, and integer field capacity.',
        'Use an ISO 8601 date-time for startsAt. Use an empty string for unknown strings and null for unknown capacity.',
        '',
        'Announcement:',
        String(text ?? ''),
      ].join('\n');

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        let response;
        try {
          response = await fetchImpl(
            'https://models.github.ai/inference/chat/completions',
            {
              method: 'POST',
              headers: {
                authorization: `Bearer ${token}`,
                'content-type': 'application/json',
              },
              body: JSON.stringify({
                model: modelName,
                messages: [{ role: 'user', content: prompt }],
                response_format: { type: 'json_object' },
              }),
              signal: controller.signal,
            },
          );
        } catch (error) {
          const reason = controller.signal.aborted
            || error?.name === 'TimeoutError'
            || error?.name === 'AbortError'
            ? 'timeout'
            : 'network error';
          throw new ModelUnavailableError(reason, { cause: error });
        }

        if (!response.ok) {
          throw new ModelUnavailableError(`status ${response.status}`);
        }

        let envelope;
        try {
          envelope = await response.json();
        } catch (error) {
          throw new ModelUnavailableError('provider returned invalid JSON', { cause: error });
        }

        const generatedText = envelope?.choices?.[0]?.message?.content;
        if (typeof generatedText !== 'string' || !generatedText) {
          throw new ModelUnavailableError('provider returned no suggestion');
        }

        let jsonText = generatedText.trim();
        const fencedJson = jsonText.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
        if (fencedJson) jsonText = fencedJson[1].trim();

        const firstBrace = jsonText.indexOf('{');
        const lastBrace = jsonText.lastIndexOf('}');
        if (firstBrace !== -1 && lastBrace > firstBrace) {
          jsonText = jsonText.slice(firstBrace, lastBrace + 1);
        }

        try {
          return JSON.parse(jsonText);
        } catch (error) {
          throw new ModelUnavailableError('provider returned invalid JSON', { cause: error });
        }
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}

module.exports = { createGitHubModelsClient, ModelUnavailableError };
