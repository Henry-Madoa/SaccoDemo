/*
 * Lets `node test/verify.ts` load modules that import Next's server APIs.
 *
 * Next's bundler resolves `next/headers` and `next/navigation` for server code; plain Node does
 * not — Next 15 has no package "exports" map, so the bare specifiers fail, and the client build of
 * `next/navigation` needs React's client APIs, which the react-server condition leaves out. This
 * maps them to the files Next itself uses on the server. Test-only: the app's imports are unchanged.
 */
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(`
const MAP = {
  'next/headers': 'next/headers.js',
  'next/navigation': 'next/dist/client/components/navigation.react-server.js',
};
export async function resolve(specifier, context, next) {
  return next(MAP[specifier] ?? specifier, context);
}
`));
