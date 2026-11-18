const ACCOUNT_TABS = new Set([
  'overview',
  'collections',
  'outstanding',
  'expenses',
  'profit-loss',
  'reconciliation',
  'reports',
]);

/**
 * Resolve a notification action URL to a supported in-app destination.
 * Returns null for unsupported paths and external/arbitrary URLs.
 */
export function resolveNotificationDestination(actionUrl, role) {
  if (typeof actionUrl !== 'string') return null;

  const [path, query = ''] = actionUrl.split('?');
  const params = new URLSearchParams(query);

  if (path === '/accounts') {
    const requestedTab = params.get('tab');
    return {
      type: 'accounts',
      tab: ACCOUNT_TABS.has(requestedTab) ? requestedTab : 'overview',
      navigate: role === 'admin',
    };
  }

  if (path === '/admin' && role === 'admin') {
    return {
      type: 'admin',
      view: params.get('view') === 'attendance' ? 'attendance' : 'admin',
    };
  }

  if (path === '/attendance') {
    return { type: 'attendance', view: 'dashboard' };
  }

  return null;
}
