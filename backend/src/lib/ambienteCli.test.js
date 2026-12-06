import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ambienteCli } from './ambienteCli.js';

test('passano solo le variabili per avviare e autenticare le CLI', () => {
  const env = ambienteCli('/bin', {
    HOME: '/h', Path: 'vecchio', https_proxy: 'p', LC_ALL: 'it', XDG_CONFIG_HOME: '/x', GH_TOKEN: 't',
    SESSION_SECRET: 's', GOOGLE_CLIENT_SECRET: 'g', GEMINI_API_KEY: 'k', CLAUDE_API_KEY: 'k', GROQ_API_KEY: 'k', ALLOWED_EMAIL: 'a@example.com',
  });
  assert.deepEqual(env, { HOME: '/h', https_proxy: 'p', LC_ALL: 'it', XDG_CONFIG_HOME: '/x', GH_TOKEN: 't', PATH: '/bin' });
});
