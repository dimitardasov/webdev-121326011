const test = require('node:test');
const assert = require('node:assert/strict');
const { createModelClient } = require('../src/app');
const { ModelUnavailableError } = require('../src/model/gemini');

test('MODEL_PROVIDER selects GitHub Models and defaults to Gemini', async () => {
  const env = {
    provider: process.env.MODEL_PROVIDER,
    githubToken: process.env.GITHUB_MODELS_TOKEN,
    geminiKey: process.env.GEMINI_API_KEY,
  };
  delete process.env.GITHUB_MODELS_TOKEN;
  delete process.env.GEMINI_API_KEY;

  try {
    process.env.MODEL_PROVIDER = 'github';
    await assert.rejects(
      createModelClient().suggestEvent('announcement', new Date()),
      (error) => error instanceof ModelUnavailableError
        && error.reason === 'GITHUB_MODELS_TOKEN is not set',
    );

    for (const provider of [undefined, 'gemini', 'anything-else']) {
      if (provider === undefined) delete process.env.MODEL_PROVIDER;
      else process.env.MODEL_PROVIDER = provider;
      await assert.rejects(
        createModelClient().suggestEvent('announcement', new Date()),
        (error) => error instanceof ModelUnavailableError
          && error.reason === 'GEMINI_API_KEY is not set',
      );
    }
  } finally {
    for (const [key, value] of [
      ['MODEL_PROVIDER', env.provider],
      ['GITHUB_MODELS_TOKEN', env.githubToken],
      ['GEMINI_API_KEY', env.geminiKey],
    ]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
