// Onglet Divisions : liste des divisions et fiche d'une division
import { divisions, membresDiv, nomDivision, parcoursDiv, statsDivisionsVie } from '../calc';
import { h, type Child } from '../dom';
import type { CleDivision, EtapeDivision, StatsDivision } from '../engine/divisions';
import { type Fiche, ficheVide } from '../engine/fiche';

import { store } from '../store';
import { colonnesFiche, colonnesTitres, FILTRES_TYPES, iconeConsolation, libelleTournoi, lienJoueur, lienTournoi, resultatTableau, tableTriable, tdFiche, thFiche, titre } from './commun';
import { graphiqueEvolution, graphiquesFiche } from './graphiques';

/** Identifiant dans l'adresse : 0 = sans division */
const versCle = (id: number): CleDivision => (id === 0 ? null : id);
const versId = (d: CleDivision) => d ?? 0;
export const lienDivision = (d: CleDivision) => h('a', { href: `#/d/${versId(d)}`, class: d === null ? 'discret' : '' }, nomDivision(d));

const ordinal = (r: number) => (r === 1 ? '1er' : `${r}e`);
const NOTE =
  'La fiche d’une division additionne celles de ses joueurs, selon leur division au moment de chaque tournoi. Un match entre deux joueurs d’une même division compte pour une victoire et une défaite de la division.';

let typeDivisions = 0;

export function pageDivisions(): Child {
  const gerer = store.saisie ? h('a', { href: '#/reglages', class: 'bouton' }, 'Gérer les divisions') : null;
  if (!divisions().length) {
    return h(
      'div',
      null,
      titre('Divisions', gerer),
      h('p', { class: 'vide' }, store.saisie ? 'Aucune division n’est définie. Créez-les dans ⚙ Réglages, puis affectez-y les joueurs.' : 'Aucune division n’est encore définie.'),
    );
  }
  const zone = h('div');
  const selType = h(
    'select',
    { onchange: (e: Event) => { typeDivisions = Number((e.target as HTMLSelectElement).value); rendre(); } },
    FILTRES_TYPES.map(([l], i) => h('option', { value: i, selected: i === typeDivisions }, l)),
  );
  const rendre = () => {
    const lignes = statsDivisionsVie({ types: FILTRES_TYPES[typeDivisions][1] });
    zone.replaceChildren(
      tableTriable<StatsDivision>(
        [
          { titre: 'Division', cle: (x) => (x.division === null ? '~' : nomDivision(x.division)), rendu: (x) => lienDivision(x.division) },
          { titre: 'Joueurs', aide: 'Joueurs différents', num: true, cle: (x) => x.joueurs, rendu: (x) => x.joueurs },
          { titre: 'Tourn.', aide: 'Tournois où la division était représentée', num: true, cle: (x) => x.tournois, rendu: (x) => x.tournois },
          { titre: 'Partic.', aide: 'Participations (un joueur à un tournoi)', num: true, cle: (x) => x.participations, rendu: (x) => x.participations },
          { titre: 'Rang moy.', aide: 'Rang de saison moyen ramené sur 10 (rang ÷ participants × 10)', num: true, cle: (x) => -x.rangMoyen, rendu: (x) => (x.participations ? x.rangMoyen.toFixed(1) : '') },
          ...colonnesFiche<StatsDivision>((x) => x.fiche, ['MG', 'PP', 'G0', 'GS']),
          ...colonnesTitres<StatsDivision>((x) => x),
        ],
        lignes,
        { col: 5, desc: true },
      ),
    );
  };
  rendre();
  return h('div', null, titre('Divisions', gerer), h('div', { class: 'filtres' }, h('label', null, 'Matchs ', selType)), zone, h('p', { class: 'legende' }, NOTE));
}

export function pageDivision(id: number): Child {
  const d = versCle(id);
  if (d !== null && !store.data.divisions?.some((x) => x.id === d)) return h('p', null, 'Division introuvable.');
  const div = store.data.divisions?.find((x) => x.id === d);
  const stat = (types: (typeof FILTRES_TYPES)[number][1]) => statsDivisionsVie({ types }).find((x) => x.division === d);
  const tout = stat(FILTRES_TYPES[0][1]);
  const lignesTypes: [string, Fiche | undefined][] = [
    ['Saison', stat(['Saison'])?.fiche],
    ['Séries', stat(['Séries', 'Finale'])?.fiche],
    ['Consolation', stat(['Consolation'])?.fiche],
    ['Total', tout?.fiche],
  ];
  const parcours = parcoursDiv(d);
  const presents = parcours.filter((e) => e.present).reverse();
  const membres = membresDiv(d).sort((a, b) => Number(b.actuel) - Number(a.actuel) || b.participations - a.participations);

  return h(
    'div',
    null,
    titre(h('span', null, nomDivision(d), ' ', h('small', null, 'division'))),
    div?.remarque ? h('p', { class: 'pre' }, div.remarque) : null,
    tout && tout.participations
      ? h(
          'div',
          { class: 'chiffres' },
          h('div', null, h('b', null, tout.joueurs), tout.joueurs > 1 ? 'joueurs' : 'joueur'),
          h('div', null, h('b', null, tout.tournois), tout.tournois > 1 ? 'tournois' : 'tournoi'),
          h('div', { title: 'Rang de saison moyen ramené sur 10 (rang ÷ participants × 10)' }, h('b', null, tout.rangMoyen.toFixed(1)), 'rang moyen /10'),
          h('div', null, h('b', null, tout.titresSaison), `${tout.titresSaison > 1 ? 'titres' : 'titre'} de saison ★`),
          h('div', null, h('b', null, tout.titresSeries), `${tout.titresSeries > 1 ? 'titres' : 'titre'} des séries 🏆`),
          h('div', null, h('b', null, tout.titresConsolation), h('span', null, `${tout.titresConsolation > 1 ? 'titres' : 'titre'} de consolation `, iconeConsolation())),
        )
      : h('p', { class: 'vide' }, 'Aucun joueur n’est encore affecté à cette division.'),
    tout && tout.participations
      ? [
          h('h2', null, 'Fiche à vie'),
          h(
            'div',
            { class: 'defile' },
            h(
              'table',
              { class: 'donnees' },
              h('thead', null, h('tr', null, h('th', null, ''), thFiche())),
              h('tbody', null, lignesTypes.filter(([, f]) => f && f.MG + f.MP).map(([l, f]) => h('tr', { class: l === 'Total' ? 'total' : '' }, h('th', null, l), tdFiche(f!)))),
            ),
          ),
          h('p', { class: 'legende' }, NOTE),
          tout.fiche.MG + tout.fiche.MP ? graphiquesFiche(tout.fiche) : null,
          presents.length > 1
            ? graphiqueEvolution<EtapeDivision>(parcours, {
                sousTitre: 'rang moyen des joueurs de la division (points) et moyenne des 3 dernières présences (ligne) · meilleur résultat en séries (escalier)',
                infoSaison: (e) =>
                  `${e.membres.length} joueur${e.membres.length > 1 ? 's' : ''} · meilleur : ${ordinal(e.meilleurRang!)} sur ${e.nbParticipants}${e.champSaison ? ' ★' : ''}`,
              })
            : null,
          h('h2', null, 'Tournoi par tournoi'),
          h('p', { class: 'discret' }, 'Joueurs de la division, meilleur rang de la saison, fiche de tous leurs matchs du tournoi (saison, séries et consolation), puis meilleur résultat en séries.'),
          h(
            'div',
            { class: 'defile' },
            h(
              'table',
              { class: 'donnees' },
              h('thead', null, h('tr', null, h('th', null, 'Tournoi'), h('th', null, 'Joueurs'), h('th', { class: 'num', title: 'Meilleur rang de saison / participants' }, 'Meilleur'), thFiche(), h('th', null, 'Séries'), h('th', null, 'Titres'))),
              h(
                'tbody',
                null,
                presents.map((e) =>
                  h(
                    'tr',
                    null,
                    h('td', null, lienTournoi(e.tournoi.id, libelleTournoi(e.tournoi))),
                    h('td', { class: 'membres' }, e.membres.map((j, i) => [i ? ', ' : '', lienJoueur(j)])),
                    h('td', { class: 'num' }, h('b', null, e.meilleurRang), h('span', { class: 'discret' }, `/${e.nbParticipants}`)),
                    tdFiche(e.ficheTournoi ?? ficheVide()),
                    h('td', null, resultatTableau(e.niveauSeries, 'séries')),
                    h('td', null, e.champSaison ? '★ ' : '', e.champSeries ? '🏆 ' : '', e.champConsolation ? iconeConsolation() : ''),
                  ),
                ),
              ),
            ),
          ),
        ]
      : null,
    membres.length
      ? [
          h('h2', null, 'Joueurs'),
          h(
            'div',
            { class: 'defile' },
            h(
              'table',
              { class: 'donnees' },
              h('thead', null, h('tr', null, h('th', null, 'Joueur'), h('th', { class: 'num' }, 'Tournois'), h('th', null, 'Période'), h('th', null, 'Division actuelle'))),
              h(
                'tbody',
                null,
                membres.map((m) =>
                  h(
                    'tr',
                    null,
                    h('td', null, lienJoueur(m.joueur)),
                    h('td', { class: 'num' }, m.participations),
                    h('td', null, m.premiereAnnee === m.derniereAnnee ? m.premiereAnnee : `${m.premiereAnnee}–${m.derniereAnnee}`),
                    h('td', null, m.actuel ? '✓' : h('span', { class: 'discret' }, 'a changé de division')),
                  ),
                ),
              ),
            ),
          ),
        ]
      : null,
  );
}
