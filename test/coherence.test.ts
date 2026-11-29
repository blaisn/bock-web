// Cohérence entre les titres (champions officiels) et les résultats par tournoi
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BockData } from '../src/model';
import { contexteTournoi, participantsTournoi, resultatJoueur } from '../src/engine/tournoi';

const data: BockData = JSON.parse(readFileSync(new URL('../data-import/bock.json', import.meta.url), 'utf8'));
const contextes = data.tournois.map((t) => contexteTournoi(data, t.id));

describe('Résultats par tournoi', () => {
  it('chaque champion officiel a « Champion » dans son résultat, et lui seul', () => {
    const ecarts: string[] = [];
    for (const ctx of contextes) {
      const c = ctx.champions;
      for (const j of participantsTournoi(data, ctx.tournoi.id)) {
        const r = resultatJoueur(j, ctx)!;
        if ((r.niveauSeries === 0) !== (c.series === j)) ecarts.push(`T${ctx.tournoi.id} J${j} séries`);
        if ((r.niveauConsolation === 0) !== (c.consolation === j)) ecarts.push(`T${ctx.tournoi.id} J${j} consolation`);
        if (r.champSaison !== (c.saison === j)) ecarts.push(`T${ctx.tournoi.id} J${j} saison`);
      }
    }
    expect(ecarts).toEqual([]);
  });

  it('cas signalé : D a 3 titres des séries et 3 de consolation', () => {
    const titres = (j: number, k: 'champSeries' | 'champConsolation') =>
      contextes.filter((ctx) => resultatJoueur(j, ctx)?.[k]).map((ctx) => ctx.tournoi.id);
    expect(titres(3, 'champSeries')).toEqual([1, 28, 34]); // 1987 : séries à la ronde incomplètes, champion inscrit
    expect(titres(3, 'champConsolation')).toEqual([3, 19, 27]); // 1989 : champion inscrit
    expect(titres(14, 'champConsolation')).toContain(4); // 1990 : champion inscrit
  });
});
