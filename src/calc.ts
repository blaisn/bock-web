// Calculs mémorisés pour l'interface + statistiques à vie
import type { Tournoi, TypeMatch } from './model';
import type { Tableau } from './engine/bracket';
import {
  type CleDivision,
  type EtapeDivision,
  type FiltreDivisions,
  type MembreDivision,
  membresDivision,
  parcoursDivision,
  type StatsDivision,
  statsDivisions,
} from './engine/divisions';
import type { LigneClassement } from './engine/classement';
import { type Fiche, ficheVide, inscrireResultat } from './engine/fiche';
import {
  type Champions,
  championsTournoi,
  classementRonde,
  type ContexteTournoi,
  HORS_SERIES,
  NIVEAUX_SERIES,
  type ResultatJoueur,
  resultatJoueur,
  tableauTournoi,
} from './engine/tournoi';
import { memo, store } from './store';

export const classement = (id: number, type: 'Saison' | 'Séries' = 'Saison'): LigneClassement[] =>
  memo(`cl-${id}-${type}`, () => classementRonde(store.data, id, type));

export const tableau = (id: number, type: 'Séries' | 'Consolation'): Tableau | null =>
  memo(`tab-${id}-${type}`, () => tableauTournoi(store.data, id, type));

export const champions = (id: number): Champions => memo(`ch-${id}`, () => championsTournoi(store.data, id));

export function joueur(id: number) {
  return store.data.joueurs.find((j) => j.id === id);
}

export function nomCourt(id?: number): string {
  if (id === undefined) return '';
  return joueur(id)?.nomCourt || joueur(id)?.nom || `#${id}`;
}

export function nom(id?: number): string {
  if (id === undefined) return '';
  return joueur(id)?.nom || `#${id}`;
}

export const tournoisRecentsDabord = () => [...store.data.tournois].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

export interface StatsVie {
  joueur: number;
  fiche: Fiche;
  participations: number;
  /** Rang moyen normalisé sur 10 (rang / nb participants × 10) */
  rangMoyen: number;
  titresSaison: number;
  titresSeries: number;
  titresConsolation: number;
}

export interface FiltreVie {
  types: TypeMatch[];
  /** Tournois inclus (ids). Vide = tous */
  tournois?: number[];
}

export function statsVie(f: FiltreVie): StatsVie[] {
  return memo(`vie-${f.types.join()}-${f.tournois?.join() ?? '*'}`, () => {
    const inclus = new Set(f.tournois?.length ? f.tournois : store.data.tournois.map((t) => t.id));
    const parJoueur = new Map<number, StatsVie & { sommeRatio: number }>();
    const s = (j: number) => {
      if (!parJoueur.has(j))
        parJoueur.set(j, { joueur: j, fiche: ficheVide(), participations: 0, rangMoyen: 0, titresSaison: 0, titresSeries: 0, titresConsolation: 0, sommeRatio: 0 });
      return parJoueur.get(j)!;
    };
    for (const m of store.data.matchs) {
      if (!inclus.has(m.tournoi) || !f.types.includes(m.type)) continue;
      inscrireResultat(s(m.gagnant).fiche, m.scoreG, m.scoreP, m.blanchissage, m.supplementaire);
      inscrireResultat(s(m.perdant).fiche, m.scoreP, m.scoreG, m.blanchissage, m.supplementaire);
    }
    for (const t of store.data.tournois) {
      if (!inclus.has(t.id)) continue;
      const cl = classement(t.id);
      for (const l of cl) {
        const x = s(l.joueur);
        x.participations++;
        x.sommeRatio += l.rang / cl.length;
      }
      const c = champions(t.id);
      if (c.saison) s(c.saison).titresSaison++;
      if (c.series) s(c.series).titresSeries++;
      if (c.consolation) s(c.consolation).titresConsolation++;
    }
    return [...parJoueur.values()].map(({ sommeRatio, ...x }) => ({ ...x, rangMoyen: x.participations ? (sommeRatio / x.participations) * 10 : 0 }));
  });
}

export interface FaceAFace {
  adversaire: number;
  fiche: Fiche;
}

export function faceAFace(j: number, types: TypeMatch[]): FaceAFace[] {
  return memo(`faf-${j}-${types.join()}`, () => {
    const res = new Map<number, Fiche>();
    const f = (a: number) => {
      if (!res.has(a)) res.set(a, ficheVide());
      return res.get(a)!;
    };
    for (const m of store.data.matchs) {
      if (!types.includes(m.type)) continue;
      if (m.gagnant === j) inscrireResultat(f(m.perdant), m.scoreG, m.scoreP, m.blanchissage, m.supplementaire);
      else if (m.perdant === j) inscrireResultat(f(m.gagnant), m.scoreP, m.scoreG, m.blanchissage, m.supplementaire);
    }
    return [...res.entries()].map(([adversaire, fiche]) => ({ adversaire, fiche }));
  });
}

/** Contexte de calcul d'un tournoi (classements, tableaux, champions), mémorisé */
export const contexte = (id: number): ContexteTournoi =>
  memo(`ctx-${id}`, () => ({
    tournoi: store.data.tournois.find((t) => t.id === id)!,
    saison: classement(id),
    seriesRonde: store.data.tournois.find((t) => t.id === id)?.typeSeries === 'ronde' ? classement(id, 'Séries') : undefined,
    tableauSeries: tableau(id, 'Séries'),
    tableauConsolation: tableau(id, 'Consolation'),
    champions: champions(id),
    matchs: store.data.matchs.filter((m) => m.tournoi === id),
  }));

export interface LigneHistorique extends ResultatJoueur {
  tournoi: number;
}

/** Tournois joués par un joueur, du plus récent au plus ancien */
export function historiqueJoueur(j: number): LigneHistorique[] {
  return memo(`hist-${j}`, () =>
    tournoisRecentsDabord().flatMap((t) => {
      const r = resultatJoueur(j, contexte(t.id));
      return r ? [{ tournoi: t.id, ...r }] : [];
    }),
  );
}

// ---------- Parcours d'un joueur (évolution, carte de chaleur) ----------

export { HORS_SERIES, NIVEAUX_SERIES };

export interface EtapeParcours extends Partial<ResultatJoueur> {
  tournoi: Tournoi;
  present: boolean;
  champSaison: boolean;
  champSeries: boolean;
  champConsolation: boolean;
}

/** Une étape par tournoi, en ordre chronologique (présent ou non). */
export function parcoursJoueur(j: number): EtapeParcours[] {
  return memo(`parcours-${j}`, () =>
    [...store.data.tournois]
      .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
      .map((t) => {
        const r = resultatJoueur(j, contexte(t.id));
        return r
          ? { tournoi: t, present: true, ...r }
          : { tournoi: t, present: false, champSaison: false, champSeries: false, champConsolation: false, elimineConsolation: false };
      }),
  );
}

// ---------- Divisions ----------

export const divisions = () => [...(store.data.divisions ?? [])].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));

export const nomDivision = (d: CleDivision | undefined): string =>
  d == null ? 'Sans division' : store.data.divisions?.find((x) => x.id === d)?.nom ?? `#${d}`;

export const statsDivisionsVie = (f: FiltreDivisions): StatsDivision[] =>
  memo(`div-${f.types.join()}-${f.tournois?.join() ?? '*'}`, () => statsDivisions(store.data, contexte, f));

export const parcoursDiv = (d: CleDivision): EtapeDivision[] => memo(`pdiv-${d}`, () => parcoursDivision(store.data, d, contexte));

export const membresDiv = (d: CleDivision): MembreDivision[] => memo(`mdiv-${d}`, () => membresDivision(store.data, d));

/** Division d'un joueur à un tournoi */
export const divisionParticipation = (tournoi: number, joueur: number): CleDivision =>
  store.data.participations.find((p) => p.tournoi === tournoi && p.joueur === joueur)?.division ?? null;
