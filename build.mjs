import { mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('./', import.meta.url);
const read = (file, encoding = 'utf8') => readFile(new URL(file, root), encoding);
const [license, core, trend, web, html, css, image, standalone] = await Promise.all([
  read('LICENSE'), read('src/core.js'), read('src/trend.js'), read('src/web.js'), read('src/widget.html'),
  read('src/widget.css'), read('assets/river-stone.jpg', null), read('src/standalone.html')
]);

const scriptLiteral = (text) => JSON.stringify(text).replaceAll('<', '\\u003c');
const styles = css.replace('%%BACKDROP%%', image.toString('base64'));
const component = trend.replace('export function ', 'function ') + '\n' + web.replace(/^import [^\n]+\n/gm, '')
  .replace('__WIDGET_HTML__', () => scriptLiteral(html))
  .replace('__WIDGET_CSS__', () => scriptLiteral(styles));
const notice = `/*!\n${license.trim()}\n*/\n`;
const bundle = notice + core + '\n' + component;
const inline = notice + '(() => {\n' + core.replace('export function ', 'function ')
  + '\n' + component + '\n})();';

await mkdir(new URL('dist/', root), { recursive: true });
await Promise.all([
  writeFile(new URL('dist/between-tasks.js', root), bundle),
  writeFile(new URL('dist/index.html', root), standalone.replace('%%SCRIPT%%', () => inline))
]);
