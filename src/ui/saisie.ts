// Saisie d'un match (port de frm_match)
import { nom, nomCourt } from '../calc';
import { avis, h, modale } from '../dom';
import { blocageMatch } from '../engine/integrite';
import { estBlanchissage, estSupplementaire, scoreParDefaut, scoreValide } from '../engine/regles';
import { maintenantLocal } from '../format';
import type { BockData, Match, TypeMatch } from '../model';
import { store } from '../store';

export interface ContexteSaisie {
  tournoi: number;
  type: TypeMatch;
  joueur1: number;
  joueur2: number;
  /** Pour les tableaux à élimination */
  ronde?: number;
  idMatch?: number;
}

/** Trouve le match correspondant au contexte (paire de joueurs ou position dans le tableau). */
export function trouverMatch(d: BockData, c: ContexteSaisie): Match | undefined {
  return d.matchs.find((m) => {
    if (m.tournoi !== c.tournoi) return false;
    if (c.ronde) return m.ronde === c.ronde && m.idMatch === c.idMatch && (m.type === c.type || (c.type === 'Séries' && m.type === 'Finale') || (c.type === 'Finale' && m.type === 'Séries'));
    return m.type === c.type && ((m.gagnant === c.joueur1 && m.perdant === c.joueur2) || (m.gagnant === c.joueur2 && m.perdant === c.joueur1));
  });
}

export function ouvrirSaisie(c: ContexteSaisie): void {
  const t = store.data.tournois.find((x) => x.id === c.tournoi)!;
  const max = t.pointsGagnants[c.type];
  const existant = trouverMatch(store.data, c);
  const verrou = existant ? blocageMatch(store.data, existant) : undefined;
  const s1Init = existant ? (existant.gagnant === c.joueur1 ? existant.scoreG : existant.scoreP) : '';
  const s2Init = existant ? (existant.gagnant === c.joueur2 ? existant.scoreG : existant.scoreP) : '';
  const dh = existant?.dateHeure || maintenantLocal();

  // Pointages choisis par tuiles (null = rien de choisi)
  let s1: number | null = s1Init === '' ? null : Number(s1Init);
  let s2: number | null = s2Init === '' ? null : Number(s2Init);
  const valeurs = Array.from({ length: max + 2 }, (_, i) => i);
  const permis = (v: number, autre: number | null) =>
    autre === null || (scoreValide(max, v, autre) && !(v === 0 && autre === 0));
  const tuiles = (cote: 1 | 2) =>
    valeurs.map((v) =>
      h('button', {
        type: 'button',
        class: 'tuile',
        'data-v': v,
        onclick: () => choisir(cote, v),
      }, String(v)),
    );
  const t1 = tuiles(1);
  const t2 = tuiles(2);
  const inDate = h('input', { type: 'date', value: dh.slice(0, 10) });
  const inHeure = h('input', { type: 'time', value: dh.slice(11, 16) });
  const inRem = h('textarea', { rows: 2, placeholder: 'Remarque (facultatif)' }, existant?.remarque ?? '');
  const badges = h('div', { class: 'badges' });
  const message = h('div', { class: 'erreur' });

  const majTuiles = (liste: HTMLButtonElement[], moi: number | null, autre: number | null) => {
    for (const b of liste) {
      const v = Number(b.dataset.v);
      const choisi = v === moi;
      b.classList.toggle('choisie', choisi);
      b.setAttribute('aria-pressed', String(choisi));
      b.disabled = !choisi && !permis(v, autre);
    }
  };
  const majBadges = () => {
    majTuiles(t1, s1, s2);
    majTuiles(t2, s2, s1);
    badges.replaceChildren();
    message.textContent = '';
    if (s1 === null || s2 === null) return;
    if (!scoreValide(max, s1, s2)) message.textContent = `Pointage invalide pour un match à ${max} points`;
    if (estBlanchissage(max, s1, s2)) badges.append(h('span', { class: 'badge blanchissage' }, 'Blanchissage'));
    if (estSupplementaire(max, s1, s2)) badges.append(h('span', { class: 'badge supplementaire' }, 'Supplémentaire'));
  };
  const choisir = (cote: 1 | 2, v: number) => {
    const moi = cote === 1 ? s1 : s2;
    let autre = cote === 1 ? s2 : s1;
    const nouveau = moi === v ? null : v;
    if (nouveau !== null && autre === null) autre = scoreParDefaut(max, nouveau);
    if (cote === 1) [s1, s2] = [nouveau, autre];
    else [s2, s1] = [nouveau, autre];
    majBadges();
  };
  const inverser = h('button', {
    type: 'button',
    class: 'inverser',
    title: 'Inverser les pointages',
    'aria-label': 'Inverser les pointages',
    onclick: () => {
      [s1, s2] = [s2, s1];
      majBadges();
    },
  }, '⇄');
  majBadges();

  const ligne = (j: number, liste: HTMLButtonElement[]) =>
    h('div', { class: 'saisie-joueur' },
      h('span', { class: 'saisie-nom', title: nom(j) }, nomCourt(j)),
      h('div', { class: 'tuiles', role: 'group', 'aria-label': `Pointage de ${nom(j)}` }, ...liste));

  const enregistrer = (a: number, b: number): boolean => {
    if (verrou) {
      avis(verrou, 'erreur');
      return false;
    }
    if (!scoreValide(max, a, b)) {
      message.textContent = `Pointage invalide pour un match à ${max} points`;
      return false;
    }
    return store.modifier((d) => {
      const ex = trouverMatch(d, c);
      d.matchs = d.matchs.filter((m) => m !== ex);
      if (a === 0 && b === 0) return;
      const g1 = a > b;
      const m: Match = {
        tournoi: c.tournoi,
        type: c.type,
        gagnant: g1 ? c.joueur1 : c.joueur2,
        perdant: g1 ? c.joueur2 : c.joueur1,
        scoreG: Math.max(a, b),
        scoreP: Math.min(a, b),
        supplementaire: estSupplementaire(max, a, b),
        blanchissage: estBlanchissage(max, a, b),
        dateHeure: `${inDate.value || maintenantLocal().slice(0, 10)}T${inHeure.value || '00:00'}:00`,
      };
      if (c.ronde) {
        m.ronde = c.ronde;
        m.idMatch = c.idMatch;
      }
      const rem = inRem.value.trim();
      if (rem) m.remarque = rem;
      d.matchs.push(m);
    });
  };

  const actions: Parameters<typeof modale>[2] = [
    { texte: 'Annuler', action: () => {} },
  ];
  if (existant)
    actions.unshift({
      texte: 'Supprimer le match',
      classe: 'danger',
      action: () => (confirm(`Supprimer le match ${nomCourt(existant.gagnant)} ${existant.scoreG}-${existant.scoreP} ${nomCourt(existant.perdant)} ?`) ? enregistrer(0, 0) : false),
    });
  actions.push({ texte: 'Enregistrer', classe: 'principal', action: () => (s1 === null || s2 === null ? ((message.textContent = 'Choisissez le pointage des deux joueurs'), false) : enregistrer(s1, s2)) });

  const titreType = c.type === 'Saison' ? 'Match de saison' : c.type === 'Finale' ? 'Grande finale' : `Match de ${c.type.toLowerCase()}`;
  modale(
    `${titreType} · ${max} de ${2 * max - 1}`,
    h(
      'form',
      { class: 'saisie', onsubmit: (e: Event) => e.preventDefault() },
      verrou ? h('p', { class: 'erreur' }, verrou) : null,
      h('div', { class: 'saisie-scores' }, ligne(c.joueur1, t1), inverser, ligne(c.joueur2, t2)),
      badges,
      message,
      h('div', { class: 'ligne' }, inDate, inHeure),
      inRem,
    ),
    actions,
  );
  setTimeout(() => (t1.find((b) => !b.disabled) ?? t1[0]).focus(), 50);
}
