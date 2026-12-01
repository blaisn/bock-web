// Règle « relatif » : MG, MP, relatif tournoi (cote, %), PP, PC, relatif à vie (cote, %), G0, P0, à vie (cote, %)
import { describe, expect, it } from 'vitest';
import type { Match } from '../src/model';
import { calculerClassement, type ParamsClassement } from '../src/engine/classement';

const m = (g: number, p: number, sg = 3, sp = 1, tournoi = 9): Match => ({
  tournoi, type: 'Saison', gagnant: g, perdant: p, scoreG: sg, scoreP: sp, supplementaire: sg === 4 && sp === 3, blanchissage: sp === 0,
});
const classer = (joueurs: number[], matchs: Match[], autres: Partial<ParamsClassement> = {}) =>
  calculerClassement({ joueurs, matchs, deltaAvantPP: false, pointsGagnants: 3, nbQualifies: 2, regle: 'relatif', ...autres });
const ordre = (cl: { joueur: number }[]) => cl.map((l) => l.joueur);

describe('Règle « relatif »', () => {
  // J1 et J2 à 2-1 ; J1 a battu J2, mais J2 a de meilleurs points
  const matchs = [m(1, 2, 3, 2), m(1, 4, 3, 2), m(3, 1, 3, 2), m(2, 3, 3, 0), m(2, 4, 3, 0), m(4, 3, 3, 1)];

  it('le face-à-face du tournoi passe avant les points', () => {
    expect(ordre(classer([1, 2, 3, 4], matchs))).toEqual([1, 2, 4, 3]);
    // Avec la règle d'Access (PP, PC avant la fiche relative), J2 passe devant
    expect(ordre(classer([1, 2, 3, 4], matchs, { regle: 'pp' })).slice(0, 2)).toEqual([2, 1]);
  });

  it('un groupe scindé en partie : face-à-face recalculé entre les joueurs restants', () => {
    // A=1, B=2, C=3, D=4 tous à 3-3 ; E=5, F=6, G=7 hors du groupe
    const ms = [
      m(1, 2, 3, 0), m(1, 3, 3, 0), m(1, 4, 3, 1), // A bat B, C, D
      m(2, 3, 3, 0), m(3, 4, 3, 0), m(4, 2, 3, 0), // cycle B > C > D > B
      m(5, 1, 3, 0), m(6, 1, 3, 0), m(7, 1, 3, 0), // A perd contre E, F, G
      m(2, 5, 3, 0), m(2, 6, 3, 0), m(7, 2, 3, 0),
      m(3, 5, 3, 0), m(3, 6, 3, 0), m(7, 3, 3, 2), // C a plus de points pour que B au total
      m(4, 5, 3, 0), m(4, 6, 3, 0), m(7, 4, 3, 0),
    ];
    const cl = classer([1, 2, 3, 4, 5, 6, 7], ms);
    // Entre A, B, C, D : A 3-0 ; B, C, D 1-2 ; % : D .400, B et C .333 ex aequo
    // → recalcul entre B et C seulement : B a battu C. (Sans recalcul, PP aurait placé C devant B.)
    expect(ordre(cl)).toEqual([7, 1, 4, 2, 3, 5, 6]);
    expect(cl.find((l) => l.joueur === 2)!.FR).toMatchObject({ MG: 1, MP: 0 }); // fiche relative du sous-groupe {B, C}
  });

  it('PP et PC égaux : la fiche relative à vie départage', () => {
    // J1 et J2 : 1-0 contre J3, pas de match entre eux ; J1 a battu J2 dans un tournoi antérieur
    const ms = [m(1, 3, 3, 1), m(2, 3, 3, 1)];
    const anterieurs = [m(1, 2, 3, 2, 1)];
    expect(ordre(classer([2, 1, 3], ms, { matchsAnterieurs: anterieurs }))).toEqual([1, 2, 3]);
    expect(ordre(classer([2, 1, 3], ms, { matchsAnterieurs: [] }))).toEqual([2, 1, 3]); // aucun match : ordre d'inscription
  });

  it('puis les blanchissages donnés (G0)', () => {
    // J1 et J2 : 2-1, 7 pour 5 contre ; J1 a un blanchissage, J2 aucun
    const ms = [m(1, 3, 3, 0), m(1, 4, 3, 2), m(5, 1, 3, 1), m(2, 3, 3, 1), m(2, 4, 3, 1), m(5, 2, 3, 1)];
    expect(ordre(classer([2, 1, 3, 4, 5], ms)).slice(0, 3)).toEqual([5, 1, 2]);
  });

  it('rangs possibles toujours vrais : seuls MG et MP se prédisent', () => {
    // Un seul match joué : J1 bat J2. J1 peut encore finir 1er comme 3e (égalité à trois 1-1)
    const cl = classer([1, 2, 3], [m(1, 2)]);
    const j1 = cl.find((l) => l.joueur === 1)!;
    expect([j1.meilleurRang, j1.pireRang]).toEqual([1, 3]);
    expect(j1.statut).toBe(' ');
  });

  it('saison terminée : rangs possibles = rang final', () => {
    const cl = classer([1, 2, 3, 4], matchs);
    for (const l of cl) expect([l.meilleurRang, l.pireRang]).toEqual([l.rang, l.rang]);
    expect(cl[0].statut).toBe('C');
  });
});
