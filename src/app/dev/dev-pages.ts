// Whether the dev pages (/dev/poster, /dev/export) answer. They show bundled sample data only
// and are `noindex`, but a production site has no use for them (owner's answer 19), so:
//   - off in production builds by default (404);
//   - on in `next dev`;
//   - TRANSIT_LIFE_DEV_PAGES=1 turns them on anywhere (the e2e server and CI set it, since e2e
//     runs the production build), and TRANSIT_LIFE_DEV_PAGES=0 turns them off anywhere.
// Read at request time (the pages are dynamic), so `next start` honours it without a rebuild.

export function devPagesEnabled(env: Readonly<Record<string, string | undefined>>): boolean {
  const flag = env['TRANSIT_LIFE_DEV_PAGES'];
  if (flag === '1') return true;
  if (flag === '0') return false;
  return env['NODE_ENV'] !== 'production';
}
