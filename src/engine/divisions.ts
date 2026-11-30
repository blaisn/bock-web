// Divisions : statistiques agrégées des joueurs selon leur division au moment de chaque tournoi.
//
// Convention : la fiche d'une division est la somme des fiches de ses joueurs. Un match entre
// deux joueurs d'une même division compte donc pour une victoire ET une défaite de la division.

import type { BockData, TypeMatch } from '../model';
import { type Fiche, ficheVide, inscrireResultat } from './fiche';
import { type ContexteTournoi, HORS_SERIES, resultatJoueur } from './tournoi';

/** null = participation sans division */
export type CleDivision = number | null;

/** Division de chaque participation : clé « tournoi-joueur » */
export function divisionsParticipations(data: BockData): Map<string, CleDivision> {
  return new Map(data.participations.map((p) => [`${p.tournoi}-${p.joueur}`, p.division ?? null]));
}

export interface StatsDivision {
  division: CleDivision;
  fiche: Fiche;
  /** Nombre de participations (un joueur à un tournoi) */
  participations: number;
  /** Nombre de joueurs différents */
  joueurs: number;
  /** Nombre de tournois où la division était représentée */
  tournois: number;
  /** Rang de saison moyen ramené sur 10 (rang ÷ participants × 10), sur toutes les participations */
  rangMoyen: number;
  titresSaison: number;
  titresSeries: number;
  titresConsolation: number;
}

export interface FiltreDivisions {
  types: TypeMatch[];
  /** Tournois inclus (ids). Absent = tous */
  tournois?: number[];
}

export function statsDivisions(data: BockData, contexte: (id: number) => ContexteTournoi, f: FiltreDivisions): StatsDivision[] {
  const div = divisionsParticipations(data);
  const inclus = new Set(f.tournois ?? data.tournois.map((t) => t.id));
  const parDiv = new Map<CleDivision, StatsDivision & { ratio: number; ensJoueurs: Set<number>; ensTournois: Set<number> }>();
  const s = (d: CleDivision) => {
    if (!parDiv.has(d))
      parDiv.set(d, { division: d, fiche: ficheVide(), participations: 0, joueurs: 0, tournois: 0, rangMoyen: 0, titresSaison: 0, titresSeries: 0, titresConsolation: 0, ratio: 0, ensJoueurs: new Set(), ensTournois: new Set() });
    return parDiv.get(d)!;
  };
  for (const d of data.divisions ?? []) s(d.id);

  for (const m of data.matchs) {
    if (!inclus.has(m.tournoi) || !f.types.includes(m.type)) continue;
    inscrireResultat(s(div.get(`${m.tournoi}-${m.gagnant}`) ?? null).fiche, m.scoreG, m.scoreP, m.blanchissage, m.supplementaire);
    inscrireResultat(s(div.get(`${m.tournoi}-${m.perdant}`) ?? null).fiche, m.scoreP, m.scoreG, m.blanchissage, m.supplementaire);
  }
  for (const t of data.tournois) {
    if (!inclus.has(t.id)) continue;
    const ctx = contexte(t.id);
    for (const l of ctx.saison) {
      const x = s(div.get(`${t.id}-${l.joueur}`) ?? null);
      x.participations++;
      x.ratio += l.rang / ctx.saison.length;
      x.ensJoueurs.add(l.joueur);
      x.ensTournois.add(t.id);
    }
    const c = ctx.champions;
    const titre = (j: number | undefined, k: 'titresSaison' | 'titresSeries' | 'titresConsolation') => {
      if (j !== undefined) s(div.get(`${t.id}-${j}`) ?? null)[k]++;
    };
    titre(c.saison, 'titresSaison');
    titre(c.series, 'titresSeries');
    titre(c.consolation, 'titresConsolation');
  }
  return [...parDiv.values()]
    .filter((x) => x.division !== null || x.participations > 0)
    .map(({ ratio, ensJoueurs, ensTournois, ...x }) => ({
      ...x,
      joueurs: ensJoueurs.size,
      tournois: ensTournois.size,
      rangMoyen: x.participations ? (ratio / x.participations) * 10 : 0,
    }));
}

export interface EtapeDivision {
  tournoi: ContexteTournoi['tournoi'];
  present: boolean;
  /** Joueurs de la division à ce tournoi */
  membres: number[];
  /** Moyenne des rangs normalisés des membres (100 = 1er, 0 = dernier) */
  norm?: number;
  meilleurRang?: number;
  nbParticipants?: number;
  /** Fiche des membres sur tous les matchs du tournoi (somme) */
  ficheTournoi?: Fiche;
  /** Meilleur niveau atteint en séries par un membre (indice dans NIVEAUX_SERIES) */
  niveauSeries?: number;
  champSaison: boolean;
  champSeries: boolean;
  champConsolation: boolean;
}

/** Une étape par tournoi, en ordre chronologique. */
export function parcoursDivision(data: BockData, d: CleDivision, contexte: (id: number) => ContexteTournoi): EtapeDivision[] {
  const div = divisionsParticipations(data);
  return [...data.tournois]
    .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
    .map((t) => {
      const ctx = contexte(t.id);
      const membres = ctx.saison.map((l) => l.joueur).filter((j) => (div.get(`${t.id}-${j}`) ?? null) === d);
      const e: EtapeDivision = { tournoi: t, present: membres.length > 0, membres, champSaison: false, champSeries: false, champConsolation: false };
      if (!membres.length) return e;
      const res = membres.map((j) => resultatJoueur(j, ctx)!);
      e.norm = res.reduce((s, r) => s + r.norm, 0) / res.length;
      e.meilleurRang = Math.min(...res.map((r) => r.rang));
      e.nbParticipants = ctx.saison.length;
      e.ficheTournoi = res.reduce((f, r) => {
        for (const k of Object.keys(f) as (keyof Fiche)[]) f[k] += r.ficheTournoi[k];
        return f;
      }, ficheVide());
      const niveaux = res.map((r) => r.niveauSeries).filter((n): n is number => n !== undefined);
      // Meilleur niveau connu ; si un membre qualifié a un résultat inconnu et qu'aucun n'a mieux que « hors séries », inconnu
      const inconnu = res.some((r) => r.niveauSeries === undefined);
      const meilleur = niveaux.length ? Math.min(...niveaux) : undefined;
      e.niveauSeries = meilleur !== undefined && !(inconnu && meilleur === HORS_SERIES) ? meilleur : undefined;
      e.champSaison = res.some((r) => r.champSaison);
      e.champSeries = res.some((r) => r.champSeries);
      e.champConsolation = res.some((r) => r.champConsolation);
      return e;
    });
}

export interface MembreDivision {
  joueur: number;
  participations: number;
  premiereAnnee: string;
  derniereAnnee: string;
  /** La division est-elle celle de sa participation la plus récente ? */
  actuel: boolean;
}

export function membresDivision(data: BockData, d: CleDivision): MembreDivision[] {
  const dates = new Map(data.tournois.map((t) => [t.id, t.date]));
  const parJoueur = new Map<number, { dates: string[]; derniereGlobale: string; derniereDiv: CleDivision }>();
  for (const p of data.participations) {
    const date = dates.get(p.tournoi) ?? '';
    const x = parJoueur.get(p.joueur) ?? { dates: [], derniereGlobale: '', derniereDiv: null };
    if (date > x.derniereGlobale) {
      x.derniereGlobale = date;
      x.derniereDiv = p.division ?? null;
    }
    if ((p.division ?? null) === d) x.dates.push(date);
    parJoueur.set(p.joueur, x);
  }
  return [...parJoueur.entries()]
    .filter(([, x]) => x.dates.length)
    .map(([joueur, x]) => {
      x.dates.sort();
      return { joueur, participations: x.dates.length, premiereAnnee: x.dates[0].slice(0, 4), derniereAnnee: x.dates[x.dates.length - 1].slice(0, 4), actuel: x.derniereDiv === d };
    });
}

/** Division la plus récente d'un joueur (pour proposer une valeur par défaut) */
export function derniereDivision(data: BockData, joueur: number): CleDivision {
  const dates = new Map(data.tournois.map((t) => [t.id, t.date]));
  let meilleure = '';
  let d: CleDivision = null;
  for (const p of data.participations) {
    if (p.joueur !== joueur) continue;
    const date = dates.get(p.tournoi) ?? '';
    if (date > meilleure) {
      meilleure = date;
      d = p.division ?? null;
    }
  }
  return d;
}
