import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BockData, TypeMatch } from '../src/model';
import { CHAMPS_FICHE } from '../src/engine/fiche';
import { derniereDivision, membresDivision, parcoursDivision, statsDivisions } from '../src/engine/divisions';
import { contexteTournoi, type ContexteTournoi } from '../src/engine/tournoi';

const base: BockData = JSON.parse(readFileSync(new URL('../data-import/bock.json', import.meta.url), 'utf8'));
const TOUS: TypeMatch[] = ['Saison', 'Séries', 'Finale', 'Consolation'];

// Données d'essai : D (3) en Beauce jusqu'en 2010, puis à Québec ; O'Burnette (1) en Beauce ; les autres sans division
function avecDivisions(): BockData {
  const d: BockData = structuredClone(base);
  d.divisions = [
    { id: 1, nom: 'Beauce' },
    { id: 2, nom: 'Québec' },
  ];
  const dates = new Map(d.tournois.map((t) => [t.id, t.date]));
  for (const p of d.participations) {
    if (p.joueur === 3) p.division = dates.get(p.tournoi)! < '2011' ? 1 : 2;
    if (p.joueur === 1) p.division = 1;
  }
  return d;
}

describe('Divisions', () => {
  const data = avecDivisions();
  const cache = new Map<number, ContexteTournoi>();
  const ctx = (id: number) => cache.get(id) ?? cache.set(id, contexteTournoi(data, id)).get(id)!;
  const stats = statsDivisions(data, ctx, { types: TOUS });
  const sd = (k: number | null) => stats.find((s) => s.division === k)!;

  it('la somme des divisions (et « sans division ») redonne le total des matchs', () => {
    for (const k of CHAMPS_FICHE) {
      const somme = stats.reduce((s, x) => s + x.fiche[k], 0);
      const attendu = base.matchs.reduce((s, m) => {
        const g = { MG: 1, MP: 0, PP: m.scoreG, PC: m.scoreP, G0: +m.blanchissage, P0: 0, GS: +m.supplementaire, PS: 0 }[k];
        const p = { MG: 0, MP: 1, PP: m.scoreP, PC: m.scoreG, G0: 0, P0: +m.blanchissage, GS: 0, PS: +m.supplementaire }[k];
        return s + g + p;
      }, 0);
      expect(somme).toBe(attendu);
    }
    expect(stats.reduce((s, x) => s + x.participations, 0)).toBe(base.participations.length);
  });

  it('les titres suivent la division du champion au moment du tournoi', () => {
    // D : séries 1987, 2015, 2022 → Beauce (1987) et Québec (2015, 2022)
    // O'Burnette (toujours Beauce) s'ajoute à la Beauce
    const beauce = sd(1);
    const quebec = sd(2);
    expect(quebec.titresSeries).toBe(2);
    expect(beauce.joueurs).toBe(2);
    expect(quebec.joueurs).toBe(1);
    expect(beauce.titresSeries + quebec.titresSeries + sd(null).titresSeries).toBe(base.tournois.filter((t) => contexteTournoi(base, t.id).champions.series).length);
  });

  it('parcours : présence et membres par tournoi', () => {
    const p = parcoursDivision(data, 2, ctx);
    expect(p.filter((e) => e.present).every((e) => e.membres.length === 1 && e.membres[0] === 3)).toBe(true);
    expect(p.filter((e) => e.present).every((e) => e.tournoi.date >= '2011')).toBe(true);
    expect(p.filter((e) => e.champSeries).map((e) => e.tournoi.id)).toEqual([28, 34]);
  });

  it('membres et division actuelle', () => {
    const m = membresDivision(data, 1);
    expect(m.find((x) => x.joueur === 3)?.actuel).toBe(false); // D a déménagé à Québec
    expect(m.find((x) => x.joueur === 1)?.actuel).toBe(true);
    expect(derniereDivision(data, 3)).toBe(2);
    expect(derniereDivision(data, 5)).toBeNull();
  });
});
