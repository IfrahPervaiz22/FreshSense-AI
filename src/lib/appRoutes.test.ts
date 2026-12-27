import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dashboardPath, resolveAppRoute } from './appRoutes';

test('resolves public website routes', () => {
  assert.deepEqual(resolveAppRoute('/'), { kind: 'public', page: 'home' });
  assert.deepEqual(resolveAppRoute('/about'), { kind: 'public', page: 'about' });
  assert.deepEqual(resolveAppRoute('/contact'), { kind: 'public', page: 'contact' });
  assert.deepEqual(resolveAppRoute('/sign-in'), { kind: 'public', page: 'sign-in' });
  assert.deepEqual(resolveAppRoute('/signin'), { kind: 'public', page: 'sign-in' });
  assert.deepEqual(resolveAppRoute('/signup'), { kind: 'public', page: 'sign-up' });
});

test('preserves dashboard routes and legacy page paths', () => {
  assert.deepEqual(resolveAppRoute('/dashboard'), {
    kind: 'dashboard',
    page: 'dashboard',
  });
  assert.deepEqual(resolveAppRoute('/dashboard/recipes'), {
    kind: 'dashboard',
    page: 'recipes',
  });
  assert.deepEqual(resolveAppRoute('/recipes/'), {
    kind: 'dashboard',
    page: 'recipes',
  });
  assert.equal(dashboardPath('fridge'), '/dashboard/fridge');
});

test('returns not found for unknown routes', () => {
  assert.deepEqual(resolveAppRoute('/missing-page'), { kind: 'not-found' });
  assert.deepEqual(resolveAppRoute('/dashboard/not-a-page'), { kind: 'not-found' });
});
