// Réglages (poste de saisie) : liste des divisions et affectation des joueurs par période
import { divisions, nomCourt } from '../calc';
import { avis, h, type Child } from '../dom';
import { annee } from '../format';
import { store } from '../store';
import { selectDivision } from './edition';

const utilisations = (id: number) => store.data.participations.filter((p) => p.division === id).length;

export function sectionDivisions(): Child {
  const liste = divisions();
  const nouveau = h('input', { type: 'text', placeholder: 'ex. Beauce' });

  const ajouter = () => {
    const nom = nouveau.value.trim();
    if (!nom) return avis('Le nom est obligatoire.', 'erreur');
    const ok = store.modifier((d) => {
      d.divisions ??= [];
      d.divisions.push({ id: Math.max(0, ...d.divisions.map((x) => x.id)) + 1, nom });
    });
    if (ok) avis(`Division « ${nom} » ajoutée`);
  };

  const ligne = (div: { id: number; nom: string }) => {
    const champNom = h('input', { type: 'text', value: div.nom });
    const n = utilisations(div.id);
    return h(
      'tr',
      null,
      h('td', null, champNom),
      h('td', { class: 'num discret' }, n),
      h(
        'td',
        null,
        h('div', { class: 'boutons serres' },
          h('button', {
            type: 'button',
            class: 'mini',
            onclick: () => {
              const nom = champNom.value.trim();
              if (!nom) return avis('Le nom est obligatoire.', 'erreur');
              if (store.modifier((d) => (d.divisions!.find((x) => x.id === div.id)!.nom = nom))) avis('Division renommée');
            },
          }, 'Renommer'),
          h('button', {
            type: 'button',
            class: 'mini danger',
            disabled: n > 0,
            title: n > 0 ? `Utilisée par ${n} participation(s) : retirez d’abord ces affectations` : 'Supprimer cette division',
            onclick: () => {
              if (!confirm(`Supprimer la division « ${div.nom} » ?`)) return;
              if (store.modifier((d) => (d.divisions = d.divisions!.filter((x) => x.id !== div.id)))) avis('Division supprimée');
            },
          }, 'Supprimer'),
        ),
      ),
    );
  };

  return h(
    'div',
    null,
    h('h2', null, 'Divisions'),
    h('p', { class: 'discret' }, 'Divisions (essentiellement géographiques). Chaque participation d’un joueur à un tournoi peut être associée à une division : un joueur peut donc changer de division au fil des ans.'),
    liste.length
      ? h(
          'div',
          { class: 'defile' },
          h(
            'table',
            { class: 'donnees compact' },
            h('thead', null, h('tr', null, h('th', null, 'Nom'), h('th', { class: 'num', title: 'Nombre de participations affectées' }, 'Partic.'), h('th', null, ''))),
            h('tbody', null, liste.map(ligne)),
          ),
        )
      : h('p', { class: 'vide' }, 'Aucune division pour l’instant.'),
    h('div', { class: 'boutons' }, nouveau, h('button', { type: 'button', onclick: ajouter }, '+ Ajouter la division')),
    liste.length ? outilAffectation() : null,
  );
}

/** Affecter une division à toutes les participations d'un joueur sur une période */
function outilAffectation(): Child {
  const joueurs = [...store.data.joueurs].sort((a, b) => a.nomCourt.localeCompare(b.nomCourt, 'fr'));
  const ts = [...store.data.tournois].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const selJoueur = h('select', null, joueurs.map((j) => h('option', { value: j.id }, `${j.nomCourt} (${j.nom})`)));
  const selDivision = selectDivision(null, 'Aucune division');
  const optionsTournois = () => ts.map((t) => h('option', { value: t.id }, `${annee(t.date)} ${t.lieu}`));
  const selDe = h('select', null, optionsTournois());
  const selA = h('select', null, optionsTournois());
  const resume = h('p', { class: 'discret' });

  // Période proposée : de la première à la dernière participation du joueur choisi
  const majPeriode = () => {
    const j = Number(selJoueur.value);
    const siens = ts.filter((t) => store.data.participations.some((p) => p.tournoi === t.id && p.joueur === j));
    if (siens.length) {
      selDe.value = String(siens[0].id);
      selA.value = String(siens[siens.length - 1].id);
    }
    majResume();
  };
  const periode = () => {
    const iDe = ts.findIndex((t) => t.id === Number(selDe.value));
    const iA = ts.findIndex((t) => t.id === Number(selA.value));
    return new Set(ts.slice(Math.min(iDe, iA), Math.max(iDe, iA) + 1).map((t) => t.id));
  };
  const concernees = () => {
    const j = Number(selJoueur.value);
    const p = periode();
    return store.data.participations.filter((x) => x.joueur === j && p.has(x.tournoi));
  };
  const majResume = () => {
    const n = concernees().length;
    resume.textContent = `${n} participation${n > 1 ? 's' : ''} de ${nomCourt(Number(selJoueur.value))} dans cette période.`;
  };
  selJoueur.addEventListener('change', majPeriode);
  selDe.addEventListener('change', majResume);
  selA.addEventListener('change', majResume);
  setTimeout(majPeriode);

  return h(
    'div',
    { class: 'affectation' },
    h('h3', null, 'Affecter un joueur à une division'),
    h('p', { class: 'discret' }, 'Pratique pour l’historique : toutes les participations du joueur entre les deux tournois choisis (inclus) reçoivent la division. Les nouveaux tournois reprennent automatiquement la dernière division de chaque joueur.'),
    h('div', { class: 'filtres' }, h('label', null, 'Joueur ', selJoueur), h('label', null, 'Division ', selDivision), h('label', null, 'De ', selDe), h('label', null, 'à ', selA)),
    resume,
    h(
      'button',
      {
        type: 'button',
        class: 'principal',
        onclick: () => {
          const j = Number(selJoueur.value);
          const div = Number(selDivision.value) || null;
          const p = periode();
          const n = concernees().length;
          if (!n) return avis('Aucune participation dans cette période.', 'erreur');
          const ok = store.modifier((d) => {
            for (const x of d.participations) if (x.joueur === j && p.has(x.tournoi)) x.division = div;
          });
          if (ok) avis(`${n} participation${n > 1 ? 's' : ''} de ${nomCourt(j)} : ${div ? divisions().find((x) => x.id === div)?.nom : 'sans division'}`);
        },
      },
      'Affecter',
    ),
  );
}
