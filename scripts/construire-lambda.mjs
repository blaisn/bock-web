// Construit la fonction Lambda des notifications : lambda/index.ts → dist-lambda/lambda.zip
// (un seul fichier index.js ; le SDK AWS est fourni par l'environnement Lambda Node.js).
import { build } from 'esbuild';
import { zipSync } from 'fflate';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
mkdirSync('dist-lambda', { recursive: true });
await build({
  entryPoints: ['lambda/index.ts'],
  outfile: 'dist-lambda/index.js',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['@aws-sdk/*'],
  legalComments: 'none',
  logLevel: 'warning',
});
// index.js est en CommonJS : on le précise, le package.json du projet étant en "type": "module"
const paquet = JSON.stringify({ type: 'commonjs' });
writeFileSync('dist-lambda/package.json', paquet);
// Date fixe : le zip ne change que si le code change
const fixe = { mtime: new Date('2020-01-01') };
const zip = zipSync(
  { 'index.js': [readFileSync('dist-lambda/index.js'), fixe], 'package.json': [new TextEncoder().encode(paquet), fixe] },
  { level: 9 },
);
writeFileSync('dist-lambda/lambda.zip', zip);
console.log(`dist-lambda/lambda.zip : ${(zip.length / 1024).toFixed(0)} Ko`);
