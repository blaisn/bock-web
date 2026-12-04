// Saisie d'un match (port de frm_match)
import { nom, nomCourt } from '../calc';
import { avis, h, modale } from '../dom';
import { blocageMatch } from '../engine/integrite';
import { participantsTournoi } from '../engine/tournoi';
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

export function ouvrirSaisie(depart: ContexteSaisie): void {
  // Les joueurs se choisissent dans la fenêtre : on part de ceux qui étaient affichés
  const c: ContexteSaisie = { ...depart };
  const t = store.data.tournois.find((x) => x.id === c.tournoi)!;
  const max = t.pointsGagnants[c.type];
  const tableau = !!c.ronde;
  const participants = participantsTournoi(store.data, c.tournoi).sort((a, b) => nomCourt(a).localeCompare(nomCourt(b), 'fr'));
  let existant: Match | undefined;
  let verrou: string | undefined;

  // Pointages choisis par tuiles (null = rien de choisi)
  let s1: number | null = null;
  let s2: number | null = null;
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
  const inDate = h('input', { type: 'date' });
  const inHeure = h('input', { type: 'time' });
  const inRem = h('textarea', { rows: 2, placeholder: 'Remarque (facultatif)' });
  const badges = h('div', { class: 'badges' });
  const message = h('div', { class: 'erreur' });
  const avisVerrou = h('p', { class: 'erreur' });
  const avisExistant = h('div', { class: 'saisie-etat' });

  const selecteur = (cote: 1 | 2) => {
    const sel = h(
      'select',
      { class: 'saisie-nom', 'aria-label': `Joueur ${cote}` },
      h('option', { value: '' }, '— Joueur —'),
      ...participants.map((j) => h('option', { value: j, title: nom(j) }, nomCourt(j))),
    ) as HTMLSelectElement;
    sel.value = String(cote === 1 ? c.joueur1 : c.joueur2);
    sel.addEventListener('change', () => {
      const v = sel.value === '' ? NaN : Number(sel.value);
      if (cote === 1) c.joueur1 = v;
      else c.joueur2 = v;
      recharger();
    });
    return sel;
  };
  const sel1 = selecteur(1);
  const sel2 = selecteur(2);
  const joueursChoisis = () => Number.isInteger(c.joueur1) && Number.isInteger(c.joueur2) && c.joueur1 !== c.joueur2;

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
    if (Number.isInteger(c.joueur1) && c.joueur1 === c.joueur2) message.textContent = 'Choisissez deux joueurs différents';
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

  /** Relit le match enregistré pour les joueurs (ou la position du tableau) choisis. */
  const recharger = () => {
    existant = tableau || joueursChoisis() ? trouverMatch(store.data, c) : undefined;
    verrou = existant ? blocageMatch(store.data, existant) : undefined;
    const pointage = (j: number) =>
      existant && (existant.gagnant === j || existant.perdant === j) ? (existant.gagnant === j ? existant.scoreG : existant.scoreP) : null;
    s1 = pointage(c.joueur1);
    s2 = pointage(c.joueur2);
    if (s1 === null || s2 === null) s1 = s2 = null;
    const dh = existant?.dateHeure || maintenantLocal();
    if (existant || !inDate.value) {
      inDate.value = dh.slice(0, 10);
      inHeure.value = dh.slice(11, 16);
    }
    inRem.value = existant?.remarque ?? '';
    avisVerrou.textContent = verrou ?? '';
    avisVerrou.style.display = verrou ? '' : 'none';
    avisExistant.textContent = existant
      ? `Match enregistré : ${nomCourt(existant.gagnant)} ${existant.scoreG}-${existant.scoreP} ${nomCourt(existant.perdant)}`
      : joueursChoisis() ? 'Nouveau match' : '';
    if (boutonSupprimer) boutonSupprimer.style.visibility = existant ? '' : 'hidden';
    majBadges();
  };

  const ligne = (sel: HTMLSelectElement, liste: HTMLButtonElement[], cote: number) =>
    h('div', { class: 'saisie-joueur' },
      sel,
      h('div', { class: 'tuiles', role: 'group', 'aria-label': `Pointage du joueur ${cote}` }, ...liste));

  const enregistrer = (a: number, b: number): boolean => {
    if (verrou) {
      avis(verrou, 'erreur');
      return false;
    }
    if (!joueursChoisis()) {
      message.textContent = 'Choisissez deux joueurs différents';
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
  const enregistrerChoix = (): boolean =>
    s1 === null || s2 === null ? ((message.textContent = 'Choisissez le pointage des deux joueurs'), false) : enregistrer(s1, s2);

  const actions: Parameters<typeof modale>[2] = [
    {
      texte: 'Supprimer le match',
      classe: 'danger',
      action: () => {
        const ex = existant;
        if (!ex) return false;
        return confirm(`Supprimer le match ${nomCourt(ex.gagnant)} ${ex.scoreG}-${ex.scoreP} ${nomCourt(ex.perdant)} ?`) ? enregistrer(0, 0) : false;
      },
    },
    { texte: 'Annuler', action: () => {} },
  ];
  if (!tableau)
    actions.push({
      texte: 'Enregistrer et suivant',
      action: () => {
        if (!enregistrerChoix()) return false;
        avis(`Enregistré : ${nomCourt(c.joueur1)} ${s1}-${s2} ${nomCourt(c.joueur2)}`);
        c.joueur1 = c.joueur2 = NaN;
        sel1.value = sel2.value = '';
        recharger();
        sel1.focus();
        return false;
      },
    });
  actions.push({ texte: 'Enregistrer', classe: 'principal', action: enregistrerChoix });

  const titreType = c.type === 'Saison' ? 'Match de saison' : c.type === 'Finale' ? 'Grande finale' : `Match de ${c.type.toLowerCase()}`;
  modale(
    `${titreType} · ${max} de ${2 * max - 1}`,
    h(
      'form',
      { class: 'saisie', onsubmit: (e: Event) => e.preventDefault() },
      avisVerrou,
      h('div', { class: 'saisie-scores' }, ligne(sel1, t1, 1), inverser, ligne(sel2, t2, 2)),
      avisExistant,
      badges,
      message,
      h('div', { class: 'ligne' }, inDate, inHeure),
      inRem,
    ),
    actions,
  );
  const boutonSupprimer = [...document.querySelectorAll<HTMLButtonElement>('dialog.modale .modale-actions .danger')].pop();
  recharger();
  setTimeout(() => (t1.find((b) => !b.disabled) ?? t1[0]).focus(), 50);
}
