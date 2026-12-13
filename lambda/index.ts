// Point d'entrée Lambda (URL de fonction) : branche les routes sur DynamoDB et web-push.
// Variables d'environnement : TABLE, SECRET, VAPID_PUBLIC, VAPID_PRIVATE, VAPID_SUJET.

import { DeleteItemCommand, DynamoDBClient, PutItemCommand, ScanCommand } from '@aws-sdk/client-dynamodb';
import webpush from 'web-push';
import { type Abonne, type Dependances, traiter } from './routes';

const env = (nom: string) => {
  const v = process.env[nom];
  if (!v) throw new Error(`Variable d'environnement ${nom} absente`);
  return v;
};

const db = new DynamoDBClient({});
const TABLE = env('TABLE');
webpush.setVapidDetails(env('VAPID_SUJET'), env('VAPID_PUBLIC'), env('VAPID_PRIVATE'));

const dependances: Dependances = {
  secret: env('SECRET'),
  async enregistrer(a) {
    await db.send(
      new PutItemCommand({
        TableName: TABLE,
        Item: {
          endpoint: { S: a.abonnement.endpoint },
          abonnement: { S: JSON.stringify(a.abonnement) },
          joueurs: { S: JSON.stringify(a.joueurs) },
          maj: { S: new Date().toISOString() },
        },
      }),
    );
  },
  async supprimer(endpoint) {
    await db.send(new DeleteItemCommand({ TableName: TABLE, Key: { endpoint: { S: endpoint } } }));
  },
  async tous() {
    const abonnes: Abonne[] = [];
    let depart: Record<string, any> | undefined;
    do {
      const r = await db.send(new ScanCommand({ TableName: TABLE, ExclusiveStartKey: depart }));
      for (const it of r.Items ?? []) abonnes.push({ abonnement: JSON.parse(it.abonnement.S!), joueurs: JSON.parse(it.joueurs.S!) });
      depart = r.LastEvaluatedKey;
    } while (depart);
    return abonnes;
  },
  async pousser(a, contenu) {
    try {
      const r = await webpush.sendNotification(a, contenu, { TTL: 24 * 3600, urgency: 'normal' });
      return r.statusCode;
    } catch (e) {
      const statut = (e as { statusCode?: number }).statusCode;
      if (statut) return statut;
      throw e;
    }
  },
};

interface EvenementUrl {
  rawPath?: string;
  headers?: Record<string, string | undefined>;
  body?: string;
  isBase64Encoded?: boolean;
  requestContext?: { http?: { method?: string } };
}

export async function handler(e: EvenementUrl) {
  const corps = e.body ? (e.isBase64Encoded ? Buffer.from(e.body, 'base64').toString('utf8') : e.body) : '';
  try {
    return await traiter(
      { methode: e.requestContext?.http?.method ?? 'GET', chemin: e.rawPath ?? '/', entetes: e.headers ?? {}, corps },
      dependances,
    );
  } catch (err) {
    console.error(err);
    return { statusCode: 500, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ erreur: 'erreur interne' }) };
  }
}
