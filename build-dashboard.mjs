import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
const result = await build({ entryPoints: ['dashboard/src/dashboard.js'], bundle: true, minify: true, format: 'esm', target: ['es2022'], write: false, legalComments: 'none' });
const template = await readFile('dashboard/template.html', 'utf8');
// Keep a literal closing script sequence out of inline JavaScript.
const bundle = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
await writeFile('dashboard/index.html', template.replace('/*__BUNDLE__*/', () => bundle));
console.log('Self-contained dashboard/index.html generated. Network is required only for Firebase.');
