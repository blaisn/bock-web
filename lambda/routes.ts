// Fonction Lambda des notifications : enregistre les abonnements et pousse les messages reçus.
// Aucune règle d'affaires ici : le PC de saisie compose les messages (src/engine/notifications.ts).
//
//   POST /abonner     { abonnement, joueurs }  public (téléphones)
//   POST /desabonner  { endpoint }             public
//   POST /notifier    { messages }             réservé au PC : en-tête x-bock-secret

import { timingSafeEqual } from 'node:crypto';

export interface AbonnementPush {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface Abonne {
  abonnement: AbonnementPush;
  joueurs: number[];
}

export interface Message {
  joueur?: number;
  titre: string;
  texte: string;
  tag: string;
  url: string;
}

/** Ce dont les routes ont besoin : stockage et envoi (remplaçables dans les tests). */
export interface Dependances {
  secret: string;
  enregistrer(a: Abonne): Promise<void>;
  supprimer(endpoint: string): Promise<void>;
  tous(): Promise<Abonne[]>;
  /** Pousse un message ; renvoie le code HTTP du service de push (404/410 = abonnement expiré). */
  pousser(a: AbonnementPush, contenu: string): Promise<number>;
}

export interface Requete {
  methode: string;
  chemin: string;
  entetes: Record<string, string | undefined>;
  corps: string;
}

export interface Reponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

const MAX_JOUEURS = 50;
const MAX_MESSAGES = 200;

const json = (statusCode: number, corps: unknown): Reponse => ({
  statusCode,
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify(corps),
});

class Invalide extends Error {}

const chaine = (v: unknown, max: number, nom: string): string => {
  if (typeof v !== 'string' || !v || v.length > max) throw new Invalide(`${nom} invalide`);
  return v;
};

function lireAbonnement(v: unknown): AbonnementPush {
  const a = v as Partial<AbonnementPush> | undefined;
  const endpoint = chaine(a?.endpoint, 2048, 'endpoint');
  if (!/^https:\/\//.test(endpoint)) throw new Invalide('endpoint invalide');
  return { endpoint, keys: { p256dh: chaine(a?.keys?.p256dh, 256, 'p256dh'), auth: chaine(a?.keys?.auth, 64, 'auth') } };
}

function lireMessage(v: unknown): Message {
  const m = v as Partial<Message> | undefined;
  if (m?.joueur !== undefined && !Number.isInteger(m.joueur)) throw new Invalide('joueur invalide');
  return {
    ...(m?.joueur !== undefined ? { joueur: m.joueur } : {}),
    titre: chaine(m?.titre, 200, 'titre'),
    texte: chaine(m?.texte, 1000, 'texte'),
    tag: chaine(m?.tag, 100, 'tag'),
    url: chaine(m?.url, 200, 'url'),
  };
}

function secretValide(recu: string | undefined, attendu: string): boolean {
  if (!recu || !attendu) return false;
  const a = Buffer.from(recu);
  const b = Buffer.from(attendu);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function traiter(r: Requete, d: Dependances): Promise<Reponse> {
  if (r.methode !== 'POST') return json(405, { erreur: 'POST seulement' });
  let corps: Record<string, unknown>;
  try {
    corps = JSON.parse(r.corps || '{}');
  } catch {
    return json(400, { erreur: 'JSON invalide' });
  }
  try {
    switch (r.chemin.replace(/\/+$/, '')) {
      case '/abonner': {
        const abonnement = lireAbonnement(corps.abonnement);
        const joueurs = corps.joueurs;
        if (!Array.isArray(joueurs) || joueurs.length > MAX_JOUEURS || !joueurs.every((j) => Number.isInteger(j)))
          throw new Invalide('joueurs invalides');
        await d.enregistrer({ abonnement, joueurs: [...new Set(joueurs as number[])] });
        return json(200, { ok: true });
      }
      case '/desabonner': {
        await d.supprimer(chaine(corps.endpoint, 2048, 'endpoint'));
        return json(200, { ok: true });
      }
      case '/notifier': {
        if (!secretValide(r.entetes['x-bock-secret'], d.secret)) return json(403, { erreur: 'secret invalide' });
        const brut = corps.messages;
        if (!Array.isArray(brut) || brut.length > MAX_MESSAGES) throw new Invalide('messages invalides');
        const messages = brut.map(lireMessage);
        let envoyes = 0;
        let expires = 0;
        let echecs = 0;
        for (const a of await d.tous()) {
          const pour = messages.filter((m) => m.joueur === undefined || a.joueurs.includes(m.joueur));
          for (const m of pour) {
            let statut: number;
            try {
              statut = await d.pousser(a.abonnement, JSON.stringify(m));
            } catch {
              statut = 0;
            }
            if (statut === 404 || statut === 410) {
              await d.supprimer(a.abonnement.endpoint);
              expires++;
              break;
            }
            if (statut >= 200 && statut < 300) envoyes++;
            else echecs++;
          }
        }
        return json(200, { ok: true, envoyes, expires, echecs });
      }
      default:
        return json(404, { erreur: 'route inconnue' });
    }
  } catch (e) {
    if (e instanceof Invalide) return json(400, { erreur: e.message });
    throw e;
  }
}
