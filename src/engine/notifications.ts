// Notifications : ce qui a changé au classement entre deux versions des données.
// Toute la règle d'affaires est ici ; la fonction Lambda ne fait que pousser les messages.

import type { BockData, Joueur } from '../model';
import type { LigneClassement, Statut } from './classement';
import { classementRonde, getTournoi } from './tournoi';

/** Message envoyé à la Lambda, qui le pousse aux abonnés qui suivent `joueur`. */
export interface MessageNotification {
  /** Joueur concerné (absent : message pour tous les abonnés, ex. un test) */
  joueur?: number;
  titre: string;
  texte: string;
  /** Une notification par joueur : la nouvelle remplace la précédente du même joueur */
  tag: string;
  /** Page à ouvrir au toucher (adresse relative, ex. #/t/38/saison) */
  url: string;
}

type Ronde = 'Saison' | 'Séries';

const ordinal = (n: number) => (n === 1 ? '1er' : `${n}e`);

const LIBELLE_STATUT: Record<Statut, string> = {
  C: 'champion (C)',
  s: 'assuré des séries (s)',
  X: 'éliminé des séries (x)',
  ' ': 'aucun',
};

const plage = (l: LigneClassement) =>
  l.meilleurRang === l.pireRang ? ordinal(l.meilleurRang) : `${ordinal(l.meilleurRang)} à ${ordinal(l.pireRang)}`;

/** Empreinte de ce qui influence le classement d'un tournoi (sert à ignorer les tournois inchangés). */
function empreinte(data: BockData, id: number): string {
  const t = data.tournois.find((x) => x.id === id);
  if (!t) return '';
  const parts = data.participations.filter((p) => p.tournoi === id);
  const matchs = data.matchs
    .filter((m) => m.tournoi === id && (m.type === 'Saison' || m.type === 'Séries'))
    .map((m) => [m.type, m.gagnant, m.perdant, m.scoreG, m.scoreP].join(','))
    .sort();
  return JSON.stringify([t, parts, matchs]);
}

/** Rondes suivies d'un tournoi : la saison, et les séries quand elles se jouent à la ronde. */
function rondes(data: BockData, id: number): Ronde[] {
  const t = getTournoi(data, id);
  const r: Ronde[] = ['Saison'];
  if (t.typeSeries === 'ronde' && t.nbJoueursSeries && data.matchs.some((m) => m.tournoi === id && m.type === 'Séries')) r.push('Séries');
  return r;
}

/** Changements d'une ligne de classement, en phrases courtes ; vide si rien n'a changé. */
export function changements(avant: LigneClassement, apres: LigneClassement): string[] {
  const c: string[] = [];
  if (avant.rang !== apres.rang) c.push(`${ordinal(avant.rang)} → ${ordinal(apres.rang)}`);
  else c.push(`toujours ${ordinal(apres.rang)}`);
  if (avant.meilleurRang !== apres.meilleurRang || avant.pireRang !== apres.pireRang)
    c.push(
      apres.meilleurRang === apres.pireRang
        ? `rang final assuré (avant ${plage(avant)})`
        : `peut finir ${plage(apres)} (avant ${plage(avant)})`,
    );
  if (avant.statut !== apres.statut) c.push(apres.statut === ' ' ? `statut retiré (${LIBELLE_STATUT[avant.statut]})` : LIBELLE_STATUT[apres.statut]);
  // Seule la mention « toujours Xe » : rien n'a changé
  return c.length === 1 && avant.rang === apres.rang ? [] : c;
}

/**
 * Messages à envoyer entre la version publiée `avant` et la nouvelle `apres` :
 * un message par joueur dont le rang, le rang possible (min/max) ou le statut a changé,
 * pour la saison et les séries à la ronde. Un joueur absent du classement d'avant
 * (nouveau tournoi, nouveau participant) ne déclenche rien.
 */
export function messagesNotification(avant: BockData | undefined, apres: BockData): MessageNotification[] {
  if (!avant) return [];
  const nom = (id: number) => {
    const j: Joueur | undefined = apres.joueurs.find((x) => x.id === id);
    return j?.nomCourt || j?.nom || `#${id}`;
  };
  const messages: MessageNotification[] = [];
  for (const t of [...apres.tournois].sort((a, b) => a.id - b.id)) {
    if (!avant.tournois.some((x) => x.id === t.id)) continue;
    if (empreinte(avant, t.id) === empreinte(apres, t.id)) continue;
    const rondesAvant = new Set(rondes(avant, t.id));
    for (const ronde of rondes(apres, t.id)) {
      if (!rondesAvant.has(ronde)) continue;
      const lignesAvant = new Map(classementRonde(avant, t.id, ronde).map((l) => [l.joueur, l]));
      for (const l of classementRonde(apres, t.id, ronde)) {
        const a = lignesAvant.get(l.joueur);
        if (!a) continue;
        const c = changements(a, l);
        if (!c.length) continue;
        messages.push({
          joueur: l.joueur,
          titre: `${nom(l.joueur)} · ${ronde === 'Saison' ? 'saison' : 'séries'} du tournoi ${t.id}`,
          texte: c.join(' · '),
          tag: `bock-joueur-${l.joueur}`,
          url: `#/t/${t.id}/${ronde === 'Saison' ? 'saison' : 'series'}`,
        });
      }
    }
  }
  return messages;
}
