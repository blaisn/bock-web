// Dernier bris d'égalité : matchs à vie ENTRE les joueurs encore à égalité (cote, puis %)
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BockData, Match } from '../src/model';
import { calculerClassement } from '../src/engine/classement';
import { classementRonde } from '../src/engine/tournoi';

const base: BockData = JSON.parse(readFileSync(new URL('../data-import/bock.json', import.meta.url), 'utf8'));
const m = (tournoi: number, g: number, p: number, sg = 3, sp = 1): Match => ({ tournoi, type: 'Saison', gagnant: g, perdant: p, scoreG: sg, scoreP: sp, supplementaire: false, blanchissage: sp === 0 });

describe('Égalité parfaite dans le tournoi', () => {
  it('départage par les matchs à vie entre les joueurs à égalité (cote, puis %)', () => {
    // Cycle parfait à 3 : chacun 1-1, 4 pour 4 contre
    const matchs = [m(9, 1, 2), m(9, 2, 3), m(9, 3, 1)];
    const anterieurs = [m(1, 3, 1), m(1, 3, 2), m(2, 2, 1, 3, 2), m(2, 1, 2, 3, 1)];
    // à vie entre eux : J3 2-0 (cote 1.000) ; J1 et J2 1-2 (cote .333) → départagés par le % :
    // J1 6 pour, 7 contre (.462) ; J2 5 pour, 8 contre (.385)
    const cl = calculerClassement({ joueurs: [1, 2, 3], matchs, deltaAvantPP: false, pointsGagnants: 3, matchsAnterieurs: anterieurs, nbQualifies: 2 });
    expect(cl.map((l) => l.joueur)).toEqual([3, 1, 2]);
    expect(cl[0].FVR).toMatchObject({ MG: 2, MP: 0 });
    expect(cl[1].FVR).toMatchObject({ MG: 1, MP: 2, PP: 6, PC: 7 });
  });

  it('sans aucun match entre eux : ordre d’inscription conservé', () => {
    const matchs = [m(9, 1, 2), m(9, 2, 3), m(9, 3, 1)];
    const cl = calculerClassement({ joueurs: [1, 2, 3], matchs, deltaAvantPP: false, pointsGagnants: 3, matchsAnterieurs: [], nbQualifies: 2 });
    expect(cl.map((l) => l.joueur)).toEqual([1, 2, 3]);
  });

  it('saison test de l’organisateur (5 joueurs à 2-2, tous des 3-1)', () => {
    const d: BockData = structuredClone(base);
    const [D, MORI, NICO, NORM, OB] = [3, 2, 10, 5, 1];
    d.tournois.push({ id: 39, date: '2026-11-30', lieu: 'Test', nbJoueursSeries: 4, typeSeries: 'elimination', deltaAvantPP: false, pointsGagnants: { Saison: 3, Séries: 3, Consolation: 3, Finale: 4 } });
    for (const j of [D, MORI, NICO, NORM, OB]) d.participations.push({ tournoi: 39, joueur: j });
    d.matchs.push(m(39, D, MORI), m(39, D, NICO), m(39, NORM, D), m(39, OB, D), m(39, MORI, NICO), m(39, MORI, NORM), m(39, OB, MORI), m(39, NICO, NORM), m(39, NICO, OB), m(39, NORM, OB));
    const cl = classementRonde(d, 39);
    expect(cl.every((l) => l.FC.MG === 2 && l.FC.MP === 2)).toBe(true);
    // À vie entre eux (tous types) : O'Burnette 107-57 (.652), Mori 84-76 (.525), D 86-84 (.506),
    // Nico 77-87 (.470), Norm 53-103 (.340)
    expect(cl.map((l) => l.joueur)).toEqual([OB, MORI, D, NICO, NORM]);
  });
});
