const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createGitHubModelsClient,
  ModelUnavailableError,
} = require('../src/model/github-models');

function response(payload, { ok = true, status = 200 } = {}) {
  return {
    ok,
    status,
    async json() {
      return payload;
    },
  };
}

test('GitHub Models client sends the configured token, model and Gemini prompt as chat messages', async () => {
  let request;
  const client = createGitHubModelsClient({
    token: 'test-token',
    modelName: 'test-model',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return response({
        choices: [{ message: { content: '{"title":"Workshop"}' } }],
      });
    },
  });

  const result = await client.suggestEvent('A workshop next week', new Date('2026-11-05T10:00:00Z'));
  const body = JSON.parse(request.options.body);

  assert.equal(result.title, 'Workshop');
  assert.equal(request.url, 'https://models.github.ai/inference/chat/completions');
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.headers.authorization, 'Bearer test-token');
  assert.equal(body.model, 'test-model');
  assert.deepEqual(body.response_format, { type: 'json_object' });
  assert.deepEqual(body.messages.map(({ role }) => role), ['user']);
  assert.match(body.messages[0].content, /A workshop next week/);
  assert.match(body.messages[0].content, /2026-11-05/);
  assert.match(body.messages[0].content, /Return only a JSON object/);
  assert.ok(request.options.signal instanceof AbortSignal);
});

test('GitHub Models client uses its default model when MODEL_NAME is unset', async () => {
  let model;
  const originalModel = process.env.MODEL_NAME;
  delete process.env.MODEL_NAME;
  try {
    const client = createGitHubModelsClient({
      token: 'test-token',
      fetchImpl: async (_url, options) => {
        model = JSON.parse(options.body).model;
        return response({ choices: [{ message: { content: '{}' } }] });
      },
    });

    await client.suggestEvent('', new Date('2026-11-05T10:00:00Z'));
  } finally {
    if (originalModel === undefined) delete process.env.MODEL_NAME;
    else process.env.MODEL_NAME = originalModel;
  }

  assert.equal(model, 'openai/gpt-4o-mini');
});

test('GitHub Models client does not call fetch when the token is missing', async () => {
  let called = false;
  const client = createGitHubModelsClient({
    token: '',
    fetchImpl: async () => { called = true; },
  });

  await assert.rejects(
    client.suggestEvent('announcement', new Date()),
    (error) => error instanceof ModelUnavailableError
      && error.reason === 'GITHUB_MODELS_TOKEN is not set',
  );
  assert.equal(called, false);
});

test('GitHub Models client converts timeout and network errors into ModelUnavailableError', async (t) => {
  await t.test('timeout', async () => {
    const client = createGitHubModelsClient({
      token: 'test-token',
      fetchImpl: async (_url, { signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        });
      }),
    });

    await assert.rejects(
      client.suggestEvent('announcement', new Date()),
      (error) => error instanceof ModelUnavailableError && error.reason === 'timeout',
    );
  });

  await t.test('network error', async () => {
    const client = createGitHubModelsClient({
      token: 'test-token',
      fetchImpl: async () => { throw new Error('offline'); },
    });

    await assert.rejects(
      client.suggestEvent('announcement', new Date()),
      (error) => error instanceof ModelUnavailableError && error.reason === 'network error',
    );
  });
});

test('GitHub Models client rejects non-2xx statuses and invalid JSON', async (t) => {
  await t.test('non-2xx status', async () => {
    const client = createGitHubModelsClient({
      token: 'test-token',
      fetchImpl: async () => response({}, { ok: false, status: 503 }),
    });

    await assert.rejects(
      client.suggestEvent('announcement', new Date()),
      (error) => error instanceof ModelUnavailableError && error.reason === 'status 503',
    );
  });

  await t.test('invalid provider JSON', async () => {
    const client = createGitHubModelsClient({
      token: 'test-token',
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        async json() { throw new SyntaxError('invalid'); },
      }),
    });

    await assert.rejects(
      client.suggestEvent('announcement', new Date()),
      (error) => error instanceof ModelUnavailableError
        && error.reason === 'provider returned invalid JSON',
    );
  });

  await t.test('garbage still throws an invalid JSON error', async () => {
    const client = createGitHubModelsClient({
      token: 'test-token',
      fetchImpl: async () => response({
        choices: [{ message: { content: 'not json' } }],
      }),
    });

    await assert.rejects(
      client.suggestEvent('announcement', new Date()),
      (error) => error instanceof ModelUnavailableError
        && error.reason === 'provider returned invalid JSON',
    );
  });

  await t.test('JSON wrapped in a markdown fence', async () => {
    const client = createGitHubModelsClient({
      token: 'test-token',
      fetchImpl: async () => response({
        choices: [{ message: { content: '```json\n{"title":"Workshop"}\n```' } }],
      }),
    });

    assert.deepEqual(await client.suggestEvent('announcement', new Date()), { title: 'Workshop' });
  });

  await t.test('JSON surrounded by text', async () => {
    const client = createGitHubModelsClient({
      token: 'test-token',
      fetchImpl: async () => response({
        choices: [{ message: { content: 'Here is the result: {"title":"Workshop"} Hope this helps.' } }],
      }),
    });

    assert.deepEqual(await client.suggestEvent('announcement', new Date()), { title: 'Workshop' });
  });

  await t.test('missing generated content', async () => {
    const client = createGitHubModelsClient({
      token: 'test-token',
      fetchImpl: async () => response({ choices: [{ message: {} }] }),
    });

    await assert.rejects(
      client.suggestEvent('announcement', new Date()),
      (error) => error instanceof ModelUnavailableError
        && error.reason === 'provider returned no suggestion',
    );
  });
});
