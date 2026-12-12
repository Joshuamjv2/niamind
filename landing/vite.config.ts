import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';

const root = import.meta.dirname;
const pages = ['index', 'faq', 'privacy', 'terms', '404'];

/**
 * Shared header and footer. Each page marks where they go with <!-- @header --> and
 * <!-- @footer -->, and the shared <head> tags with <!-- @head -->, so they are written once. %APP_URL% becomes the app's address.
 */
function partials(appUrl: string): Plugin {
  return {
    name: 'niamind-partials',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        const read = (name: string) => readFileSync(resolve(root, 'src/partials', `${name}.html`), 'utf8');
        return html
          .replace('<!-- @head -->', read('head'))
          .replace('<!-- @header -->', read('header'))
          .replace('<!-- @footer -->', read('footer'))
          .replaceAll('%APP_URL%', appUrl);
      },
    },
  };
}

export default defineConfig(({ mode }) => {
  // Where "Join" and "Sign in" go. Set VITE_APP_URL to override (see .env.example).
  const env = loadEnv(mode, root, 'VITE_');
  const appUrl = (env.VITE_APP_URL || (mode === 'production' ? 'https://app.niamind.com' : 'http://localhost:5173')).replace(/\/$/, '');
  return {
    appType: 'mpa',
    plugins: [partials(appUrl)],
    server: { port: 5174 },
    preview: { port: 4174 },
    build: {
      rollupOptions: { input: Object.fromEntries(pages.map((p) => [p, resolve(root, `${p}.html`)])) },
    },
  };
});
