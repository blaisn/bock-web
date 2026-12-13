// Routes de la fonction Lambda, avec un stockage et un envoi simulés
import { describe, expect, it } from 'vitest';
import { type Abonne, type AbonnementPush, type Dependances, traiter } from '../lambda/routes';

function simulation(statuts: Record<string, number> = {}) {
  const abonnes = new Map<string, Abonne>();
  const envois: { endpoint: string; message: { joueur?: number; titre: string } }[] = [];
  const d: Dependances = {
    secret: 'le-secret',
    async enregistrer(a) {
      abonnes.set(a.abonnement.endpoint, a);
    },
    async supprimer(e) {
      abonnes.delete(e);
    },
    async tous() {
      return [...abonnes.values()];
    },
    async pousser(a, contenu) {
      envois.push({ endpoint: a.endpoint, message: JSON.parse(contenu) });
      return statuts[a.endpoint] ?? 201;
    },
  };
  return { d, abonnes, envois };
}

const abo = (n: number): AbonnementPush => ({ endpoint: `https://push.exemple/${n}`, keys: { p256dh: 'BCle', auth: 'auth' } });
const post = (chemin: string, corps: unknown, entetes: Record<string, string> = {}) => ({
  methode: 'POST',
  chemin,
  entetes,
  corps: JSON.stringify(corps),
});
const msg = (joueur: number | undefined, titre = `m${joueur}`) => ({ ...(joueur !== undefined ? { joueur } : {}), titre, texte: 't', tag: `bock-joueur-${joueur}`, url: '#/' });

describe('Lambda des notifications', () => {
  it("s'abonner, changer ses joueurs, se désabonner", async () => {
    const { d, abonnes } = simulation();
    expect((await traiter(post('/abonner', { abonnement: abo(1), joueurs: [3, 10, 3] }), d)).statusCode).toBe(200);
    expect(abonnes.get(abo(1).endpoint)!.joueurs).toEqual([3, 10]);
    await traiter(post('/abonner', { abonnement: abo(1), joueurs: [5] }), d);
    expect(abonnes.size).toBe(1);
    expect(abonnes.get(abo(1).endpoint)!.joueurs).toEqual([5]);
    await traiter(post('/desabonner/', { endpoint: abo(1).endpoint }), d);
    expect(abonnes.size).toBe(0);
  });

  it('refuse les abonnements mal formés', async () => {
    const { d, abonnes } = simulation();
    for (const corps of [
      { abonnement: { endpoint: 'http://non-https', keys: { p256dh: 'a', auth: 'b' } }, joueurs: [1] },
      { abonnement: abo(1), joueurs: ['3'] },
      { abonnement: abo(1), joueurs: Array.from({ length: 51 }, (_, i) => i) },
      { abonnement: { endpoint: 'https://x' }, joueurs: [1] },
    ])
      expect((await traiter(post('/abonner', corps), d)).statusCode).toBe(400);
    expect((await traiter({ methode: 'POST', chemin: '/abonner', entetes: {}, corps: '{pas du json' }, d)).statusCode).toBe(400);
    expect((await traiter({ methode: 'GET', chemin: '/abonner', entetes: {}, corps: '' }, d)).statusCode).toBe(405);
    expect(abonnes.size).toBe(0);
  });

  it('notifier exige le secret', async () => {
    const { d, envois } = simulation();
    await traiter(post('/abonner', { abonnement: abo(1), joueurs: [3] }), d);
    expect((await traiter(post('/notifier', { messages: [msg(3)] }), d)).statusCode).toBe(403);
    expect((await traiter(post('/notifier', { messages: [msg(3)] }, { 'x-bock-secret': 'mauvais' }), d)).statusCode).toBe(403);
    expect(envois).toEqual([]);
  });

  it('chaque abonné reçoit seulement les messages de ses joueurs (et ceux pour tous)', async () => {
    const { d, envois } = simulation();
    await traiter(post('/abonner', { abonnement: abo(1), joueurs: [3, 10] }), d);
    await traiter(post('/abonner', { abonnement: abo(2), joueurs: [10] }), d);
    await traiter(post('/abonner', { abonnement: abo(3), joueurs: [7] }), d);
    const r = await traiter(post('/notifier', { messages: [msg(3), msg(10), msg(5), msg(undefined, 'test')] }, { 'x-bock-secret': 'le-secret' }), d);
    expect(JSON.parse(r.body)).toMatchObject({ envoyes: 6, expires: 0, echecs: 0 });
    const recu = (n: number) => envois.filter((e) => e.endpoint === abo(n).endpoint).map((e) => e.message.titre);
    expect(recu(1)).toEqual(['m3', 'm10', 'test']);
    expect(recu(2)).toEqual(['m10', 'test']);
    expect(recu(3)).toEqual(['test']);
  });

  it('un abonnement expiré (410) est effacé', async () => {
    const { d, abonnes } = simulation({ [abo(2).endpoint]: 410 });
    await traiter(post('/abonner', { abonnement: abo(1), joueurs: [3] }), d);
    await traiter(post('/abonner', { abonnement: abo(2), joueurs: [3] }), d);
    const r = await traiter(post('/notifier', { messages: [msg(3)] }, { 'x-bock-secret': 'le-secret' }), d);
    expect(JSON.parse(r.body)).toMatchObject({ envoyes: 1, expires: 1 });
    expect([...abonnes.keys()]).toEqual([abo(1).endpoint]);
  });
});
