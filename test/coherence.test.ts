// Cohérence entre les titres (champions officiels) et les résultats par tournoi
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BockData } from '../src/model';
import { contexteTournoi, participantsTournoi, resultatJoueur, tableauTournoi } from '../src/engine/tournoi';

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

  it('consolation : pas de « ? » ; sans champion inscrit, pas jouée ; avec champion, les autres ont perdu', () => {
    const ecarts: string[] = [];
    for (const ctx of contextes) {
      const t = ctx.tournoi;
      const c = ctx.champions.consolation;
      for (const j of participantsTournoi(data, t.id)) {
        const r = resultatJoueur(j, ctx)!;
        if (r.rang <= t.nbJoueursSeries || !ctx.tableauConsolation) continue;
        const aResultat = r.niveauConsolation !== undefined || r.elimineConsolation;
        if (c === undefined && aResultat) ecarts.push(`T${t.id} J${j} : résultat sans consolation jouée`);
        if (c !== undefined && !aResultat) ecarts.push(`T${t.id} J${j} : résultat inconnu malgré un champion`);
      }
    }
    expect(ecarts).toEqual([]);
    // Norm (5) en 1994 (tournoi 7) : pas de consolation inscrite → aucun résultat
    const norm1994 = resultatJoueur(5, contextes.find((x) => x.tournoi.id === 7)!)!;
    expect(norm1994.niveauConsolation).toBeUndefined();
    expect(norm1994.elimineConsolation).toBe(false);
  });

  it('cas signalé : D a 3 titres des séries et 3 de consolation', () => {
    const titres = (j: number, k: 'champSeries' | 'champConsolation') =>
      contextes.filter((ctx) => resultatJoueur(j, ctx)?.[k]).map((ctx) => ctx.tournoi.id);
    expect(titres(3, 'champSeries')).toEqual([1, 28, 34]); // 1987 : séries à la ronde incomplètes, champion inscrit
    expect(titres(3, 'champConsolation')).toEqual([3, 19, 27]); // 1989 : champion inscrit
    expect(titres(14, 'champConsolation')).toContain(4); // 1990 : champion inscrit
  });
});

describe('Tableaux à élimination', () => {
  it("aucun joueur n'apparaît deux fois dans une même ronde", () => {
    const doublons: string[] = [];
    for (const t of data.tournois)
      for (const type of ['Séries', 'Consolation'] as const) {
        const tb = tableauTournoi(data, t.id, type);
        tb?.rondes.forEach((ronde, i) => {
          const vus = ronde.flatMap((m) => [m.haut, m.bas]).flatMap((c) => (c.etat === 'joueur' ? [c.joueur] : []));
          if (new Set(vus).size !== vus.length) doublons.push(`T${t.id} ${type} ronde ${i + 1}`);
        });
      }
    expect(doublons).toEqual([]);
  });
});
