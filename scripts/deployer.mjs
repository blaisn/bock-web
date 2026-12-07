// Déploie l'application (dist/) dans le bucket S3 nommé par S3_BUCKET dans .env.
// Usage : npm run deploy                     (build + envoi, sans bock.json)
//         npm run deploy -- --avec-donnees   (PREMIER déploiement seulement : envoie
//                                            aussi bock.json, ce qui écraserait sinon
//                                            les résultats publiés par le PC de saisie)
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const bucket = process.env.S3_BUCKET?.trim();
if (!bucket) {
  console.error('S3_BUCKET est absent : ajoutez la ligne S3_BUCKET=nom-du-bucket au fichier .env');
  process.exit(1);
}
if (!existsSync('dist/index.html')) {
  console.error('dist/ est vide : lancez « npm run deploy » (qui fait le build) plutôt que ce script seul.');
  process.exit(1);
}
const avecDonnees = process.argv.includes('--avec-donnees');

function aws(args, sortie = false) {
  const r = spawnSync('aws', args, { stdio: sortie ? ['inherit', 'pipe', 'inherit'] : 'inherit', encoding: 'utf8' });
  if (r.error) {
    console.error(`Impossible de lancer l'AWS CLI : ${r.error.message}`);
    process.exit(1);
  }
  if (r.status !== 0) process.exit(r.status ?? 1);
  return r.stdout?.trim();
}

// Fichiers à noms versionnés (assets/) : cache long ; les autres : toujours revalider
aws(['s3', 'sync', 'dist/assets', `s3://${bucket}/assets`, '--cache-control', 'public, max-age=31536000, immutable']);
aws(['s3', 'sync', 'dist', `s3://${bucket}`, '--exclude', 'assets/*', '--exclude', 'bock.json', '--cache-control', 'no-cache']);
if (avecDonnees)
  aws(['s3', 'cp', 'dist/bock.json', `s3://${bucket}/bock.json`, '--cache-control', 'no-cache', '--content-type', 'application/json; charset=utf-8']);

let region = aws(['s3api', 'get-bucket-location', '--bucket', bucket, '--query', 'LocationConstraint', '--output', 'text'], true);
if (!region || region === 'None') region = 'us-east-1';
console.log(`Déployé${avecDonnees ? ' (avec bock.json)' : ''} : https://${bucket}.s3.${region}.amazonaws.com/index.html`);
