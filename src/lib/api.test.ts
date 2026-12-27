import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ApiError, api } from './api';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('session verification rejects an HTML SPA response instead of treating it as a session', async () => {
  globalThis.fetch = async () =>
    new Response('<!doctype html><html></html>', {
      headers: { 'Content-Type': 'text/html' },
    });

  await assert.rejects(api.getCurrentUser(), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 502);
    assert.match(error.message, /invalid response/i);
    return true;
  });
});

test('unavailable API connections produce a clear connection error', async () => {
  globalThis.fetch = async () => {
    throw new TypeError('Failed to fetch');
  };

  await assert.rejects(api.getCurrentUser(), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 0);
    assert.match(error.message, /could not connect/i);
    return true;
  });
});

test('API requests time out instead of remaining pending', async () => {
  globalThis.fetch = async (_input, init) =>
    new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      if (!signal) {
        reject(new Error('Expected the API request to use an abort signal.'));
        return;
      }
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {
        once: true,
      });
    });

  await assert.rejects(api.getCurrentUser(), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 0);
    assert.match(error.message, /timed out/i);
    return true;
  });
});

test('logout requires server confirmation and sends a same-origin cookie request', async () => {
  let responseBody: { logged_out: boolean } = { logged_out: false };
  globalThis.fetch = async (_input, init) => {
    assert.equal(init?.method, 'POST');
    assert.equal(init?.credentials, 'same-origin');
    return new Response(JSON.stringify(responseBody), {
      headers: { 'Content-Type': 'application/json' },
    });
  };

  await assert.rejects(api.logout(), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 502);
    assert.match(error.message, /did not confirm/i);
    return true;
  });

  responseBody = { logged_out: true };
  assert.deepEqual(await api.logout(), { logged_out: true });
});
