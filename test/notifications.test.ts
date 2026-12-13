// Messages de notification : comparaison de deux versions publiées
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BockData, Match } from '../src/model';
import { messagesNotification } from '../src/engine/notifications';
import { classementRonde } from '../src/engine/tournoi';

const data: BockData = JSON.parse(readFileSync(new URL('../data-import/bock.json', import.meta.url), 'utf8'));
const dernier = Math.max(...data.tournois.map((t) => t.id));

/** Copie des données sans les matchs retenus par `retirer` */
const sans = (retirer: (m: Match) => boolean): BockData => ({ ...structuredClone(data), matchs: data.matchs.filter((m) => !retirer(m)) });

describe('Messages de notification', () => {
  it('rien à envoyer sans version précédente ni changement', () => {
    expect(messagesNotification(undefined, data)).toEqual([]);
    expect(messagesNotification(structuredClone(data), data)).toEqual([]);
  });

  it("un match de saison ajouté : un message par joueur dont le classement a changé, et pour lui seul", () => {
    const dernierMatch = data.matchs.filter((m) => m.tournoi === dernier && m.type === 'Saison').at(-1)!;
    const avant = sans((m) => m === dernierMatch);
    const msgs = messagesNotification(avant, data);
    expect(msgs.length).toBeGreaterThan(0);
    // Chaque message correspond à un vrai changement de rang, de rang possible ou de statut
    const la = new Map(classementRonde(avant, dernier, 'Saison').map((l) => [l.joueur, l]));
    const lp = new Map(classementRonde(data, dernier, 'Saison').map((l) => [l.joueur, l]));
    const attendus = [...lp.keys()].filter((j) => {
      const a = la.get(j)!, p = lp.get(j)!;
      return a.rang !== p.rang || a.meilleurRang !== p.meilleurRang || a.pireRang !== p.pireRang || a.statut !== p.statut;
    });
    expect(msgs.map((m) => m.joueur).sort()).toEqual(attendus.sort());
    for (const m of msgs) {
      expect(m.url).toBe(`#/t/${dernier}/saison`);
      expect(m.tag).toBe(`bock-joueur-${m.joueur}`);
      expect(m.titre).toContain(`tournoi ${dernier}`);
    }
  });

  it('les matchs de séries à élimination ne déclenchent rien', () => {
    const avant = sans((m) => m.tournoi === dernier && m.type !== 'Saison');
    expect(messagesNotification(avant, data)).toEqual([]);
  });

  it('séries à la ronde : messages pour la ronde des séries', () => {
    // Dernier tournoi transformé : 4 joueurs en séries à la ronde
    const base = structuredClone(data);
    const t = base.tournois.find((x) => x.id === dernier)!;
    t.typeSeries = 'ronde';
    t.nbJoueursSeries = 4;
    base.matchs = base.matchs.filter((m) => !(m.tournoi === dernier && m.type !== 'Saison'));
    const [a, b, c] = classementRonde(base, dernier, 'Saison').map((l) => l.joueur);
    const serie = (g: number, p: number): Match => ({ tournoi: dernier, type: 'Séries', gagnant: g, perdant: p, scoreG: 3, scoreP: 1, supplementaire: false, blanchissage: false });
    const avant = { ...base, matchs: [...base.matchs, serie(a, b)] };
    const apres = { ...base, matchs: [...base.matchs, serie(a, b), serie(c, a)] };
    const msgs = messagesNotification(avant, apres);
    expect(msgs.length).toBeGreaterThan(0);
    expect(msgs.every((m) => m.url === `#/t/${dernier}/series` && m.titre.includes('séries'))).toBe(true);
    expect(msgs.some((m) => m.joueur === c)).toBe(true);
  });

  it('texte lisible : ancien et nouveau rang, rang possible, statut', () => {
    // Un tournoi où des joueurs ratent les séries ; saison presque vide → complète
    const id = data.tournois.filter((t) => data.participations.filter((p) => p.tournoi === t.id).length > t.nbJoueursSeries).at(-1)!.id;
    const saison = data.matchs.filter((m) => m.tournoi === id && m.type === 'Saison');
    const avant = sans((m) => saison.slice(2).includes(m));
    const msgs = messagesNotification(avant, data);
    const champion = classementRonde(data, id, 'Saison')[0];
    const msg = msgs.find((m) => m.joueur === champion.joueur)!;
    expect(msg.texte).toMatch(/(→ 1er|toujours 1er)/);
    expect(msg.texte).toContain('champion (C)');
    expect(msgs.some((m) => m.texte.includes('éliminé des séries (x)'))).toBe(true);
  });

  it("un nouveau tournoi ne déclenche rien tant qu'il n'existait pas dans la version publiée", () => {
    const avant = { ...sans(() => false), tournois: data.tournois.filter((t) => t.id !== dernier) };
    expect(messagesNotification(avant, data).some((m) => m.url.startsWith(`#/t/${dernier}/`))).toBe(false);
  });
});
