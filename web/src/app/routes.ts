export const ROUTES = [
  { path: 'orders', label: 'Shift orders', hint: 'every channel, one board' },
  { path: 'intake', label: 'Email review', hint: 'drafts the agent was unsure of' },
  { path: 'sync', label: 'System sync', hint: 'Beeline · Fieldglass · SFTP' },
] as const;

export type Route = (typeof ROUTES)[number]['path'];

export function routeFromHash(hash: string): Route {
  const p = hash.replace(/^#\/?/, '');
  return (ROUTES.find((r) => r.path === p)?.path ?? 'orders') as Route;
}
