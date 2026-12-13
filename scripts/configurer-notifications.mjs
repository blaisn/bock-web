// Met en place (ou met à jour) les notifications sur AWS, dans la région du bucket :
//   table DynamoDB, rôle IAM, fonction Lambda, URL de fonction (CORS + permissions publiques).
// Se relance sans risque : ce qui existe est conservé, les clés VAPID et le secret sont réutilisés.
//
// Usage : npm run notifications:configurer   (tout)
//         npm run deploy:lambda              (code de la fonction seulement)
// Lit S3_BUCKET (et facultativement LAMBDA_FONCTION) dans .env ; y écrit VITE_NOTIF_URL et VITE_VAPID_PUBLIC.

import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import webpush from 'web-push';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const bucket = process.env.S3_BUCKET?.trim();
if (!bucket) arreter('S3_BUCKET est absent : ajoutez la ligne S3_BUCKET=nom-du-bucket au fichier .env');
const NOM = process.env.LAMBDA_FONCTION?.trim() || 'bock-notifications';
const codeSeulement = process.argv.includes('--code');

function arreter(message) {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

/** Lance l'AWS CLI ; renvoie la sortie JSON (ou null si `toleres` contient le code d'erreur AWS). */
function aws(args, toleres = []) {
  const r = spawnSync('aws', [...args, '--output', 'json'], { encoding: 'utf8' });
  if (r.error) arreter(`Impossible de lancer l'AWS CLI : ${r.error.message}`);
  if (r.status !== 0) {
    if (toleres.some((code) => r.stderr.includes(code))) return null;
    arreter(`aws ${args.slice(0, 2).join(' ')} a échoué :\n${r.stderr.trim()}`);
  }
  return r.stdout.trim() ? JSON.parse(r.stdout) : {};
}
const etape = (texte) => console.log(`• ${texte}`);
const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));

// Région : celle du bucket
let region = aws(['s3api', 'get-bucket-location', '--bucket', bucket]).LocationConstraint;
if (!region || region === 'None') region = 'us-east-1';
const R = ['--region', region];
const origine = `https://${bucket}.s3.${region}.amazonaws.com`;

// Code de la fonction
etape('Construction de la fonction');
const build = spawnSync(process.execPath, ['scripts/construire-lambda.mjs'], { stdio: 'inherit' });
if (build.status !== 0) arreter('construction de la fonction échouée');
const zip = 'fileb://dist-lambda/lambda.zip';

if (codeSeulement) {
  aws(['lambda', 'update-function-code', '--function-name', NOM, '--zip-file', zip, ...R]);
  console.log(`\n✓ Code de la fonction ${NOM} mis à jour (${region}).`);
  process.exit(0);
}

const compte = aws(['sts', 'get-caller-identity']).Account;

// 1. Table des abonnements
if (aws(['dynamodb', 'describe-table', '--table-name', NOM, ...R], ['ResourceNotFoundException'])) etape(`Table ${NOM} : existe déjà`);
else {
  etape(`Table ${NOM} : création`);
  aws([
    'dynamodb', 'create-table', '--table-name', NOM,
    '--attribute-definitions', 'AttributeName=endpoint,AttributeType=S',
    '--key-schema', 'AttributeName=endpoint,KeyType=HASH',
    '--billing-mode', 'PAY_PER_REQUEST', ...R,
  ]);
  aws(['dynamodb', 'wait', 'table-exists', '--table-name', NOM, ...R]);
}
const arnTable = `arn:aws:dynamodb:${region}:${compte}:table/${NOM}`;

// 2. Rôle d'exécution : journaux + table, rien d'autre
let role = aws(['iam', 'get-role', '--role-name', NOM], ['NoSuchEntity'])?.Role;
let roleNeuf = false;
if (role) etape(`Rôle ${NOM} : existe déjà`);
else {
  etape(`Rôle ${NOM} : création`);
  role = aws([
    'iam', 'create-role', '--role-name', NOM,
    '--assume-role-policy-document',
    JSON.stringify({ Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' }] }),
  ]).Role;
  roleNeuf = true;
}
aws(['iam', 'attach-role-policy', '--role-name', NOM, '--policy-arn', 'arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole']);
aws([
  'iam', 'put-role-policy', '--role-name', NOM, '--policy-name', 'abonnements',
  '--policy-document',
  JSON.stringify({
    Version: '2012-10-17',
    Statement: [{ Effect: 'Allow', Action: ['dynamodb:PutItem', 'dynamodb:DeleteItem', 'dynamodb:Scan'], Resource: arnTable }],
  }),
]);

// 3. Fonction : clés VAPID et secret réutilisés s'ils existent
const existante = aws(['lambda', 'get-function-configuration', '--function-name', NOM, ...R], ['ResourceNotFoundException']);
const ancien = existante?.Environment?.Variables ?? {};
const cles = ancien.VAPID_PUBLIC && ancien.VAPID_PRIVATE ? { publicKey: ancien.VAPID_PUBLIC, privateKey: ancien.VAPID_PRIVATE } : webpush.generateVAPIDKeys();
const secret = ancien.SECRET || randomBytes(32).toString('base64url');
const environnement = JSON.stringify({
  Variables: { TABLE: NOM, SECRET: secret, VAPID_PUBLIC: cles.publicKey, VAPID_PRIVATE: cles.privateKey, VAPID_SUJET: origine },
});
if (existante) {
  etape(`Fonction ${NOM} : mise à jour`);
  aws(['lambda', 'update-function-code', '--function-name', NOM, '--zip-file', zip, ...R]);
  aws(['lambda', 'wait', 'function-updated-v2', '--function-name', NOM, ...R]);
  aws(['lambda', 'update-function-configuration', '--function-name', NOM, '--environment', environnement, ...R]);
} else {
  etape(`Fonction ${NOM} : création`);
  if (roleNeuf) await attendre(10000); // un rôle tout neuf met quelques secondes à être utilisable
  const args = [
    'lambda', 'create-function', '--function-name', NOM,
    '--runtime', 'nodejs22.x', '--architectures', 'arm64', '--handler', 'index.handler',
    '--role', role.Arn, '--zip-file', zip, '--timeout', '30', '--memory-size', '256',
    '--environment', environnement, ...R,
  ];
  for (let essai = 1; !aws(args, essai < 6 ? ['InvalidParameterValueException'] : []); essai++) await attendre(5000);
}
aws(['lambda', 'wait', 'function-active-v2', '--function-name', NOM, ...R]);

// 4. URL de fonction publique, appelable seulement depuis le site
const cors = JSON.stringify({ AllowOrigins: [origine], AllowMethods: ['POST'], AllowHeaders: ['content-type', 'x-bock-secret'], MaxAge: 86400 });
let url = aws(['lambda', 'get-function-url-config', '--function-name', NOM, ...R], ['ResourceNotFoundException'])?.FunctionUrl;
if (url) aws(['lambda', 'update-function-url-config', '--function-name', NOM, '--auth-type', 'NONE', '--cors', cors, ...R]);
else url = aws(['lambda', 'create-function-url-config', '--function-name', NOM, '--auth-type', 'NONE', '--cors', cors, ...R]).FunctionUrl;
etape(`URL : ${url}`);
// Depuis octobre 2025, une URL publique exige les deux permissions
aws(['lambda', 'add-permission', '--function-name', NOM, '--statement-id', 'UrlPublique', '--action', 'lambda:InvokeFunctionUrl', '--principal', '*', '--function-url-auth-type', 'NONE', ...R], ['ResourceConflictException']);
const r = spawnSync('aws', ['lambda', 'add-permission', '--function-name', NOM, '--statement-id', 'UrlPubliqueInvoke', '--action', 'lambda:InvokeFunction', '--principal', '*', '--invoked-via-function-url', ...R], { encoding: 'utf8' });
if (r.status !== 0 && !r.stderr.includes('ResourceConflictException'))
  arreter(
    /invoked-via-function-url|Unknown options/.test(r.stderr)
      ? "Votre AWS CLI est trop ancienne (option --invoked-via-function-url inconnue) : mettez-la à jour, puis relancez."
      : `aws lambda add-permission a échoué :\n${r.stderr.trim()}`,
  );

// 5. .env : adresse et clé publique, pour le build du site
const lignes = existsSync('.env') ? readFileSync('.env', 'utf8').split(/\r?\n/) : [];
const fixer = (cle, valeur) => {
  const i = lignes.findIndex((l) => l.startsWith(`${cle}=`));
  if (i >= 0) lignes[i] = `${cle}=${valeur}`;
  else lignes.splice(lignes.at(-1) === '' ? lignes.length - 1 : lignes.length, 0, `${cle}=${valeur}`);
};
fixer('VITE_NOTIF_URL', url);
fixer('VITE_VAPID_PUBLIC', cles.publicKey);
writeFileSync('.env', lignes.join('\n').replace(/\n*$/, '\n'));

console.log(`
✓ Notifications prêtes (${region}).
  .env mis à jour : VITE_NOTIF_URL et VITE_VAPID_PUBLIC. Redéployez le site : npm run deploy

  Sur le PC de saisie, Réglages → Notifications, inscrivez ce secret :
    ${secret}
`);
