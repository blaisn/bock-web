// Notifications Web Push, côté navigateur.
//  - Téléphone (lecture seule) : s'abonner pour suivre des joueurs.
//  - PC de saisie : envoyer à la Lambda les messages composés par src/engine/notifications.ts.
// L'adresse de la Lambda et la clé publique VAPID viennent du build (.env : VITE_NOTIF_URL, VITE_VAPID_PUBLIC).

import type { MessageNotification } from './engine/notifications';

const URL_NOTIF = (import.meta.env.VITE_NOTIF_URL as string | undefined)?.trim().replace(/\/?$/, '/') ?? '';
const VAPID_PUBLIC = (import.meta.env.VITE_VAPID_PUBLIC as string | undefined)?.trim() ?? '';
const CLE_SUIVIS = 'bock.suivis';
const CLE_RAFRAICHI = 'bock.suivisRafraichis';

/** Les notifications sont-elles configurées dans ce build ? */
export const notificationsConfigurees = () => !!URL_NOTIF && !!VAPID_PUBLIC;

export const estIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const estInstallee = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

export type EtatAppareil = 'non configuré' | 'installer' | 'non supporté' | 'refusé' | 'inactif' | 'actif';

export function joueursSuivis(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLE_SUIVIS) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => Number.isInteger(x)) : [];
  } catch {
    return [];
  }
}

async function enregistrement(): Promise<ServiceWorkerRegistration | undefined> {
  if (!('serviceWorker' in navigator)) return undefined;
  return Promise.race([navigator.serviceWorker.ready, new Promise<undefined>((ok) => setTimeout(() => ok(undefined), 4000))]);
}

export async function etatAppareil(): Promise<EtatAppareil> {
  if (!notificationsConfigurees()) return 'non configuré';
  // Sur iPhone, Web Push n'existe que dans l'application ajoutée à l'écran d'accueil
  if (estIOS() && !estInstallee()) return 'installer';
  if (!window.isSecureContext || !('PushManager' in window) || !('Notification' in window) || !('serviceWorker' in navigator)) return 'non supporté';
  if (Notification.permission === 'denied') return 'refusé';
  const reg = await enregistrement();
  if (!reg) return 'non supporté';
  const abo = await reg.pushManager.getSubscription();
  return abo && joueursSuivis().length ? 'actif' : 'inactif';
}

function cleServeur(): Uint8Array<ArrayBuffer> {
  const b64 = (VAPID_PUBLIC + '='.repeat((4 - (VAPID_PUBLIC.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

async function appeler(route: string, corps: unknown, entetes: Record<string, string> = {}): Promise<Record<string, unknown>> {
  const r = await fetch(URL_NOTIF + route, { method: 'POST', headers: { 'Content-Type': 'application/json', ...entetes }, body: JSON.stringify(corps) });
  const reponse = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) throw new Error(`${r.status}${reponse.erreur ? ` : ${reponse.erreur}` : ''}`);
  return reponse;
}

/** Abonne cet appareil (ou met à jour ses joueurs suivis). Doit suivre un geste de l'utilisateur. */
export async function abonner(joueurs: number[]): Promise<void> {
  if (!joueurs.length) throw new Error('Choisissez au moins un joueur à suivre.');
  const reg = await enregistrement();
  if (!reg) throw new Error('Le mode hors ligne (service worker) n’est pas actif sur cet appareil.');
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Les notifications ont été refusées pour ce site.');
  const abo = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cleServeur() }));
  await appeler('abonner', { abonnement: abo.toJSON(), joueurs });
  localStorage.setItem(CLE_SUIVIS, JSON.stringify(joueurs));
  localStorage.setItem(CLE_RAFRAICHI, new Date().toISOString());
}

export async function desabonner(): Promise<void> {
  const reg = await enregistrement();
  const abo = await reg?.pushManager.getSubscription();
  if (abo) {
    await appeler('desabonner', { endpoint: abo.endpoint }).catch(() => undefined);
    await abo.unsubscribe();
  }
  localStorage.removeItem(CLE_SUIVIS);
  localStorage.removeItem(CLE_RAFRAICHI);
}

/**
 * Au démarrage d'un téléphone abonné : renvoie l'abonnement une fois par jour.
 * Le navigateur peut changer d'abonnement à tout moment ; la Lambda garde ainsi le bon.
 */
export async function rafraichirAbonnement(): Promise<void> {
  const joueurs = joueursSuivis();
  if (!notificationsConfigurees() || !joueurs.length || !('Notification' in window) || Notification.permission !== 'granted') return;
  const dernier = localStorage.getItem(CLE_RAFRAICHI);
  if (dernier && Date.now() - Date.parse(dernier) < 24 * 3600 * 1000) return;
  const reg = await enregistrement();
  const abo = (await reg?.pushManager.getSubscription()) ?? (await reg?.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cleServeur() }));
  if (!abo) return;
  await appeler('abonner', { abonnement: abo.toJSON(), joueurs });
  localStorage.setItem(CLE_RAFRAICHI, new Date().toISOString());
}

/** PC de saisie : envoie les messages à la Lambda, qui les pousse aux abonnés. */
export async function envoyerMessages(messages: MessageNotification[], secret: string): Promise<{ envoyes: number; expires: number; echecs: number }> {
  const r = await appeler('notifier', { messages }, { 'x-bock-secret': secret });
  return { envoyes: Number(r.envoyes ?? 0), expires: Number(r.expires ?? 0), echecs: Number(r.echecs ?? 0) };
}
