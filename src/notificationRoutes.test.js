import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveNotificationDestination } from './notificationRoutes.js';

test('Admin notification can open each allowlisted Accounts tab', () => {
  for (const tab of ['overview', 'collections', 'outstanding', 'expenses', 'profit-loss', 'reconciliation', 'reports']) {
    assert.deepEqual(resolveNotificationDestination(`/accounts?tab=${tab}`, 'admin'), {
      type: 'accounts', tab, navigate: true,
    });
  }
});

test('unknown Accounts tab safely falls back to overview', () => {
  assert.deepEqual(resolveNotificationDestination('/accounts?tab=delete-all', 'admin'), {
    type: 'accounts', tab: 'overview', navigate: true,
  });
});

test('Accounts user receives selected tab without Admin workspace navigation', () => {
  assert.deepEqual(resolveNotificationDestination('/accounts?tab=expenses', 'accounts'), {
    type: 'accounts', tab: 'expenses', navigate: false,
  });
});

test('Admin notification routes only the explicit attendance workspace', () => {
  assert.deepEqual(resolveNotificationDestination('/admin?view=attendance', 'admin'), {
    type: 'admin', view: 'attendance',
  });
  assert.deepEqual(resolveNotificationDestination('/admin?view=unknown', 'admin'), {
    type: 'admin', view: 'admin',
  });
});

test('non-Admin roles cannot navigate to the Admin workspace', () => {
  assert.equal(resolveNotificationDestination('/admin?view=attendance', 'accounts'), null);
  assert.equal(resolveNotificationDestination('/admin', 'staff'), null);
});

test('attendance notification routes to the role default dashboard', () => {
  assert.deepEqual(resolveNotificationDestination('/attendance', 'staff'), {
    type: 'attendance', view: 'dashboard',
  });
});

test('unsupported, external, and non-string destinations are rejected', () => {
  for (const value of [
    null,
    undefined,
    42,
    'https://example.com/accounts?tab=expenses',
    '//example.com/accounts?tab=expenses',
    '/accounts/expenses',
    '/unknown',
  ]) {
    assert.equal(resolveNotificationDestination(value, 'admin'), null);
  }
});
