// Réglages des notifications : abonnement sur un téléphone, secret et test sur le PC de saisie
import { avis, h, type Child } from '../dom';
import { dateCourte, ilYa } from '../format';
import { store } from '../store';
import {
  abonner,
  desabonner,
  envoyerMessages,
  etatAppareil,
  joueursSuivis,
  notificationsConfigurees,
  raisonNonSupporte,
} from '../notifications';
import { champ } from './commun';

const EXPLICATION =
  'Une notification arrive quand le rang, le rang possible (minimal et maximal) ou le statut (C, s, x) d’un joueur suivi change, en saison et dans les séries jouées à la ronde.';

/** Téléphone (lecture seule) : choisir les joueurs suivis et s'abonner. */
export function sectionNotificationsAppareil(): Child {
  const corps = h('div', { class: 'notif-corps' }, h('p', { class: 'discret' }, 'Vérification…'));
  const remplir = async () => corps.replaceChildren(h('div', null, ...(await contenuAppareil(remplir))));
  void remplir();
  return h('section', { class: 'notif' }, h('h2', null, 'Notifications'), h('p', { class: 'discret' }, EXPLICATION), corps);
}

async function contenuAppareil(rafraichir: () => Promise<void>): Promise<Child[]> {
  const etat = await etatAppareil();
  switch (etat) {
    case 'non configuré':
      return [h('p', null, 'Les notifications ne sont pas offertes sur ce site pour le moment.')];
    case 'installer':
      return [
        h('p', null, 'Sur iPhone, les notifications fonctionnent seulement dans l’application ajoutée à l’écran d’accueil (iOS 16.4 ou plus récent) :'),
        h(
          'ol',
          { class: 'notif-etapes' },
          h('li', null, 'Dans Safari, touchez le bouton Partager (le carré avec une flèche vers le haut).'),
          h('li', null, 'Choisissez « Sur l’écran d’accueil », puis « Ajouter ».'),
          h('li', null, 'Ouvrez Bock depuis sa nouvelle icône et revenez ici, dans ⚙ Réglages.'),
        ),
      ];
    case 'non supporté':
      return [
        h('p', { class: 'avertissement' }, 'Cet appareil ne peut pas recevoir les notifications pour l’instant.'),
        h('p', null, raisonNonSupporte),
        h('div', { class: 'boutons' }, h('button', { type: 'button', onclick: () => void rafraichir() }, 'Vérifier de nouveau')),
      ];
    case 'refusé':
      return [h('p', { class: 'avertissement' }, 'Les notifications sont bloquées pour ce site. Autorisez-les dans les réglages du navigateur (ou de l’application), puis revenez ici.')];
  }

  const suivis = new Set(joueursSuivis());
  const joueurs = [...store.data.joueurs].sort((a, b) => (a.nomCourt || a.nom).localeCompare(b.nomCourt || b.nom, 'fr'));
  const cases = joueurs.map((j) => {
    const c = h('input', { type: 'checkbox', value: j.id, checked: suivis.has(j.id) }) as HTMLInputElement;
    return { c, el: h('label', { class: 'notif-joueur', title: j.nom }, c, ' ', j.nomCourt || j.nom) };
  });
  const choisis = () => cases.filter((x) => x.c.checked).map((x) => Number(x.c.value));
  const nomsSuivis = joueurs.filter((j) => suivis.has(j.id)).map((j) => j.nomCourt || j.nom);

  const action = (texte: string, classe: string, f: () => Promise<void>, succes: string) =>
    h(
      'button',
      {
        type: 'button',
        class: classe,
        onclick: async (e: Event) => {
          const b = e.currentTarget as HTMLButtonElement;
          b.disabled = true;
          try {
            await f();
            avis(succes);
          } catch (err) {
            avis(err instanceof Error ? err.message : String(err), 'erreur');
          }
          await rafraichir();
        },
      },
      texte,
    );

  return [
    etat === 'actif'
      ? h('p', { class: 'notif-etat actif' }, '🔔 Activées sur cet appareil pour ', h('b', null, nomsSuivis.join(', ')), '.')
      : h('p', { class: 'notif-etat' }, 'Cochez les joueurs à suivre, puis activez les notifications.'),
    h('div', { class: 'notif-joueurs' }, ...cases.map((x) => x.el)),
    h(
      'div',
      { class: 'boutons' },
      etat === 'actif'
        ? [
            action('Mettre à jour les joueurs suivis', 'principal', () => abonner(choisis()), 'Joueurs suivis mis à jour'),
            action('Désactiver', '', desabonner, 'Notifications désactivées sur cet appareil'),
          ]
        : action('Activer les notifications', 'principal', () => abonner(choisis()), 'Notifications activées 🔔'),
    ),
  ];
}

/** PC de saisie : secret partagé avec la Lambda et envoi d'un test. */
export function sectionNotificationsSaisie(): Child {
  if (!notificationsConfigurees())
    return h(
      'section',
      { class: 'notif' },
      h('h2', null, 'Notifications'),
      h('p', { class: 'discret' }, 'Non configurées dans cette version du site : lancez ', h('code', null, 'npm run notifications:configurer'), ' puis ', h('code', null, 'npm run deploy'), '.'),
    );
  const secret = h('input', { type: 'password', value: store.config.notif?.secret ?? '', autocomplete: 'off' }) as HTMLInputElement;
  const [quand, bilan] = store.bilanNotifications?.split('|') ?? [];
  const nomJoueur = (id: number) => {
    const j = store.data.joueurs.find((x) => x.id === id);
    return j ? j.nomCourt || j.nom : `#${id}`;
  };
  const cible = h(
    'select',
    { 'aria-label': 'Destinataires du test', title: 'Seuls les appareils qui suivent ce joueur reçoivent le test' },
    h('option', { value: '' }, 'Tous les abonnés'),
    ...[...store.data.joueurs]
      .sort((a, b) => (a.nomCourt || a.nom).localeCompare(b.nomCourt || b.nom, 'fr'))
      .map((j) => h('option', { value: j.id }, `Abonnés de ${j.nomCourt || j.nom}`)),
  ) as HTMLSelectElement;
  return h(
    'section',
    { class: 'notif' },
    h('h2', null, 'Notifications'),
    h('p', { class: 'discret' }, EXPLICATION, ' Elles partent après chaque publication, en comparant avec la version publiée précédente.'),
    h('div', { class: 'formulaire' }, champ('Secret', secret, 'Affiché par npm run notifications:configurer ; conservé dans ce navigateur seulement')),
    h(
      'div',
      { class: 'boutons' },
      h(
        'button',
        {
          type: 'button',
          class: 'principal',
          onclick: () => {
            const v = secret.value.trim();
            store.sauverConfig({ notif: v ? { secret: v, suspendues: store.config.notif?.suspendues } : undefined });
            avis(v ? 'Secret enregistré : les notifications partiront avec les publications' : 'Notifications désactivées sur ce poste');
          },
        },
        'Enregistrer',
      ),
    ),
    h(
      'div',
      { class: 'boutons notif-test' },
      cible,
      h(
        'button',
        {
          type: 'button',
          onclick: async () => {
            const v = secret.value.trim();
            if (!v) return avis('Inscrivez d’abord le secret', 'erreur');
            const joueur = cible.value === '' ? undefined : Number(cible.value);
            const qui = joueur === undefined ? 'tous les abonnés' : nomJoueur(joueur);
            try {
              const r = await envoyerMessages(
                [{ ...(joueur !== undefined ? { joueur } : {}), titre: `Bock · test${joueur !== undefined ? ` (${qui})` : ''}`, texte: 'Les notifications fonctionnent 🎯', tag: 'bock-test', url: '#/' }],
                v,
              );
              const expires = r.expires ? ` · ${r.expires} abonnement(s) expiré(s) retiré(s)` : '';
              if (r.envoyes === 0 && joueur !== undefined) avis(`Aucun appareil abonné ne suit ${qui}${expires}`, 'erreur');
              else avis(`Test envoyé à ${r.envoyes} appareil(s)${joueur !== undefined ? ` qui suivent ${qui}` : ''}${expires}`);
            } catch (e) {
              avis(`Test refusé : ${e instanceof Error ? e.message : e}`, 'erreur');
            }
          },
        },
        'Envoyer un test',
      ),
    ),
    store.config.notif?.secret
      ? h(
          'label',
          { class: `notif-suspendre${store.config.notif.suspendues ? ' suspendues' : ''}` },
          h('input', {
            type: 'checkbox',
            checked: !!store.config.notif.suspendues,
            onchange: (e: Event) => {
              const suspendues = (e.target as HTMLInputElement).checked;
              store.sauverConfig({ notif: { ...store.config.notif!, suspendues } });
              avis(suspendues ? '🔕 Notifications suspendues : les publications n’en enverront pas' : '🔔 Notifications réactivées');
            },
          }),
          ' 🔕 Suspendre les notifications (pendant des tests)',
          store.config.notif.suspendues ? h('span', { class: 'discret' }, ' · aucune notification ne part avec les publications') : null,
        )
      : null,
        store.erreurNotifications ? h('p', { class: 'avertissement' }, h('b', null, 'Dernier envoi échoué : '), store.erreurNotifications) : null,
    quand ? h('p', { class: 'discret' }, `Dernier envoi : ${ilYa(quand)} (${dateCourte(quand)}) · ${bilan}`) : null,
  );
}
