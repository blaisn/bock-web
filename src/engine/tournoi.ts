// Calculs au niveau d'un tournoi : classement de saison, tableaux, champions

import { type BockData, type Match, regleDe, type Tournoi, type TypeMatch } from '../model';
import { construireTableau, rangsTableau, type Tableau } from './bracket';
import { calculerClassement, type LigneClassement } from './classement';
import { type Fiche, ficheVide, inscrireResultat } from './fiche';

export function getTournoi(data: BockData, id: number): Tournoi {
  const t = data.tournois.find((x) => x.id === id);
  if (!t) throw new Error(`Tournoi ${id} introuvable`);
  return t;
}

export function participantsTournoi(data: BockData, id: number): number[] {
  return data.participations
    .filter((p) => p.tournoi === id)
    .map((p) => p.joueur)
    .sort((a, b) => a - b);
}

export function matchsTournoi(data: BockData, id: number, types?: TypeMatch[]): Match[] {
  return data.matchs.filter((m) => m.tournoi === id && (!types || types.includes(m.type)));
}

/** Matchs (tous types) des tournois antérieurs à `date` */
export function matchsAvant(data: BockData, date: string): Match[] {
  const anterieurs = new Set(data.tournois.filter((t) => t.date < date).map((t) => t.id));
  return data.matchs.filter((m) => anterieurs.has(m.tournoi));
}

/** Fiche à vie de chaque joueur pour tous les matchs (tous types) des tournois antérieurs à `date`. */
export function fichesVieAvant(data: BockData, date: string): Map<number, Fiche> {
  const anterieurs = new Set(data.tournois.filter((t) => t.date < date).map((t) => t.id));
  const fiches = new Map<number, Fiche>();
  const f = (j: number) => {
    if (!fiches.has(j)) fiches.set(j, ficheVide());
    return fiches.get(j)!;
  };
  for (const m of data.matchs) {
    if (!anterieurs.has(m.tournoi)) continue;
    inscrireResultat(f(m.gagnant), m.scoreG, m.scoreP, m.blanchissage, m.supplementaire);
    inscrireResultat(f(m.perdant), m.scoreP, m.scoreG, m.blanchissage, m.supplementaire);
  }
  return fiches;
}

/** Classement d'une ronde : 'Saison' (ou 'Séries' quand les séries se jouent à la ronde). */
export function classementRonde(data: BockData, id: number, type: 'Saison' | 'Séries' = 'Saison'): LigneClassement[] {
  const t = getTournoi(data, id);
  let joueurs = participantsTournoi(data, id);
  if (type === 'Séries') {
    const saison = classementRonde(data, id, 'Saison');
    joueurs = saison.filter((l) => l.rang <= t.nbJoueursSeries).map((l) => l.joueur);
  }
  const rangsForces = new Map<number, number>();
  for (const p of data.participations) {
    const rf = p.rangForce?.[type];
    if (p.tournoi === id && rf) rangsForces.set(p.joueur, rf);
  }
  return calculerClassement({
    joueurs,
    matchs: matchsTournoi(data, id, [type]),
    regle: regleDe(t),
    deltaAvantPP: regleDe(t) === 'differentiel',
    pointsGagnants: t.pointsGagnants[type],
    fichesVie: fichesVieAvant(data, t.date),
    matchsAnterieurs: matchsAvant(data, t.date),
    rangsForces,
    nbQualifies: type === 'Saison' ? t.nbJoueursSeries : 1,
  });
}

/** Tableau à élimination des séries ou de la consolation, d'après le classement de saison. */
export function tableauTournoi(data: BockData, id: number, type: 'Séries' | 'Consolation'): Tableau | null {
  const t = getTournoi(data, id);
  if (type === 'Séries' && t.typeSeries === 'ronde') return null;
  const saison = classementRonde(data, id, 'Saison');
  const n = t.nbJoueursSeries;
  const tetes = saison
    .filter((l) => (type === 'Séries' ? l.rang <= n : l.rang > n))
    .sort((a, b) => a.rang - b.rang)
    .map((l) => l.joueur);
  // Un seul joueur en consolation : pas de tableau (Access ne couronnait personne)
  if (tetes.length < 2) return null;
  const matchs = matchsTournoi(data, id, type === 'Séries' ? ['Séries', 'Finale'] : ['Consolation']);
  return construireTableau(type, tetes, matchs);
}

export interface Champions {
  saison?: number;
  series?: number;
  consolation?: number;
  /** La saison est-elle terminée (tous les matchs joués) ? */
  saisonTerminee: boolean;
}

export function championsTournoi(data: BockData, id: number): Champions {
  const t = getTournoi(data, id);
  const saison = classementRonde(data, id, 'Saison');
  const saisonTerminee = saison.length > 1 && saison.every((l) => l.matchsRestants === 0);
  const c: Champions = { saisonTerminee };
  if (saison.length && saison[0].statut === 'C') c.saison = saison[0].joueur;
  if (t.typeSeries === 'ronde') {
    const s = classementRonde(data, id, 'Séries');
    if (s.length && s[0].statut === 'C') c.series = s[0].joueur;
  } else {
    c.series = tableauTournoi(data, id, 'Séries')?.champion;
  }
  c.consolation = tableauTournoi(data, id, 'Consolation')?.champion;
  // Champions inscrits manuellement (historique Access) : ils ont préséance
  const ins = t.championsInscrits;
  if (ins) {
    if (ins.saison !== undefined) c.saison = ins.saison ?? undefined;
    if (ins.series !== undefined) c.series = ins.series ?? undefined;
    if (ins.consolation !== undefined) c.consolation = ins.consolation ?? undefined;
  }
  return c;
}

// ---------- Résultat d'un joueur dans un tournoi ----------

/** Niveaux atteints dans un tableau (séries ou consolation), du meilleur au moins bon */
export const NIVEAUX_SERIES = ['Champion', 'Finaliste', 'Demi-finale', 'Quart de finale', 'Huitième de finale', 'Hors séries'] as const;
export const HORS_SERIES = NIVEAUX_SERIES.length - 1;

/** Rang final dans un tableau (1, 2, 3, 5, 9…) → indice dans NIVEAUX_SERIES */
export function niveauDepuisRang(r: number): number {
  if (r <= 1) return 0;
  if (r === 2) return 1;
  if (r <= 4) return 2;
  if (r <= 8) return 3;
  return 4;
}

export interface ContexteTournoi {
  tournoi: Tournoi;
  saison: LigneClassement[];
  /** Classement des séries quand elles se jouent à la ronde (tournoi 1) */
  seriesRonde?: LigneClassement[];
  tableauSeries: Tableau | null;
  tableauConsolation: Tableau | null;
  champions: Champions;
  /** Tous les matchs du tournoi (saison, séries, finale, consolation) */
  matchs: Match[];
}

export function contexteTournoi(data: BockData, id: number): ContexteTournoi {
  const t = getTournoi(data, id);
  return {
    tournoi: t,
    saison: classementRonde(data, id, 'Saison'),
    seriesRonde: t.typeSeries === 'ronde' ? classementRonde(data, id, 'Séries') : undefined,
    tableauSeries: tableauTournoi(data, id, 'Séries'),
    tableauConsolation: tableauTournoi(data, id, 'Consolation'),
    champions: championsTournoi(data, id),
    matchs: matchsTournoi(data, id),
  };
}

/** Fiche d'un joueur sur une liste de matchs */
export function ficheJoueur(matchs: Match[], j: number): Fiche {
  const f = ficheVide();
  for (const m of matchs) {
    if (m.gagnant === j) inscrireResultat(f, m.scoreG, m.scoreP, m.blanchissage, m.supplementaire);
    else if (m.perdant === j) inscrireResultat(f, m.scoreP, m.scoreG, m.blanchissage, m.supplementaire);
  }
  return f;
}

export interface ResultatJoueur {
  rang: number;
  nbParticipants: number;
  /** Rang de saison normalisé : 100 = premier, 0 = dernier */
  norm: number;
  ligneSaison: LigneClassement;
  /** Fiche de tous les matchs du tournoi : saison, séries, finale et consolation */
  ficheTournoi: Fiche;
  /** Indice dans NIVEAUX_SERIES ; undefined = inconnu (résultats incomplets ou pas encore joués) */
  niveauSeries?: number;
  /** Idem pour la consolation ; undefined si le joueur n'y a pas joué ou si son élimination n'est pas située */
  niveauConsolation?: number;
  /** Éliminé de la consolation à une ronde inconnue (matchs non joués : hors de combat = défaite) */
  elimineConsolation: boolean;
  champSaison: boolean;
  champSeries: boolean;
  champConsolation: boolean;
}

/**
 * Résultat d'un joueur dans un tournoi (undefined s'il n'y a pas participé).
 * Les champions officiels (dont ceux inscrits à la main dans Access) ont toujours
 * préséance sur le calcul des tableaux, qui peuvent être incomplets.
 */
export function resultatJoueur(j: number, ctx: ContexteTournoi): ResultatJoueur | undefined {
  const { tournoi: t, saison, champions: c } = ctx;
  const l = saison.find((x) => x.joueur === j);
  if (!l) return undefined;
  const r: ResultatJoueur = {
    rang: l.rang,
    nbParticipants: saison.length,
    norm: saison.length > 1 ? Math.round((1 - (l.rang - 1) / (saison.length - 1)) * 100) : 100,
    ligneSaison: l,
    ficheTournoi: ficheJoueur(ctx.matchs, j),
    champSaison: c.saison === j,
    champSeries: c.series === j,
    champConsolation: c.consolation === j,
    elimineConsolation: false,
  };
  const qualifie = l.rang <= t.nbJoueursSeries;

  // Séries
  if (r.champSeries) r.niveauSeries = 0;
  else if (!qualifie) r.niveauSeries = HORS_SERIES;
  else {
    let rangCalcule: number | undefined;
    if (ctx.seriesRonde) rangCalcule = ctx.seriesRonde.find((x) => x.joueur === j)?.rang;
    else if (ctx.tableauSeries) rangCalcule = rangsTableau(ctx.tableauSeries).get(j);
    // Un « champion » calculé qui contredit le champion officiel : résultat inconnu
    if (rangCalcule !== undefined && !(rangCalcule === 1 && c.series !== undefined)) r.niveauSeries = niveauDepuisRang(rangCalcule);
  }

  // Consolation. Règles : sans champion inscrit, la consolation n'a pas été jouée (aucun résultat) ;
  // avec un champion, les autres joueurs de la consolation ont perdu (un match non joué,
  // hors de combat, compte comme une défaite) : ronde de l'élimination si elle est connue.
  if (r.champConsolation) r.niveauConsolation = 0;
  else if (!qualifie && ctx.tableauConsolation && c.consolation !== undefined) {
    const rangCalcule = rangsTableau(ctx.tableauConsolation).get(j);
    if (rangCalcule !== undefined && rangCalcule !== 1) r.niveauConsolation = niveauDepuisRang(rangCalcule);
    else r.elimineConsolation = true;
  }
  return r;
}
