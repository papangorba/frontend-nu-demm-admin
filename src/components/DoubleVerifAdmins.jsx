import { useEffect, useState } from 'react';
import { apiSms, apiUsers, Auth, ROLE_MAP } from '../services/api';

const SENSIBLES = ['SUPER_ADMIN', 'ADMIN', 'FINANCE'];
const MODES = [
  ['AUCUN', 'Désactivée — mot de passe seul'],
  ['SENSIBLES', 'Rôles sensibles — super admin, admin, finance'],
  ['TOUS', 'Tous les comptes de l\'administration'],
];
/** Même règle que le serveur : mobile sénégalais (70, 75, 76, 77, 78) sur 9 chiffres */
export const telephoneValide = t => {
  let d = String(t || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('221')) d = d.slice(3);
  return /^7[05678]\d{7}$/.test(d);
};

/**
 * Réglage ADMIN_DOUBLE_VERIF : code SMS en plus du mot de passe pour les admins. Enregistré avec le bouton
 * « Enregistrer » de la page. Montre qui n'a pas de numéro valide (il se connecterait sans code).
 */
export default function DoubleVerifAdmins({ form, set }) {
  const [sms, setSms] = useState(null);
  const [admins, setAdmins] = useState(null);

  useEffect(() => {
    apiSms.stats().then(setSms).catch(() => setSms({}));
    apiUsers.admins().then(setAdmins).catch(() => setAdmins([]));
  }, []);

  const mode = (form.ADMIN_DOUBLE_VERIF || 'AUCUN').toUpperCase();
  const concernes = (admins || []).filter(a => mode === 'TOUS' || (mode === 'SENSIBLES' && SENSIBLES.includes(a.role)));
  const sansNumero = concernes.filter(a => !telephoneValide(a.telephone));
  const moi = (admins || []).find(a => a.email === Auth.user()?.email);

  return (
    <div className="nd-card" style={{ marginTop: 16 }}>
      <div className="nd-card-header"><span className="nd-card-title">📱 Double vérification des admins</span></div>
      <div className="nd-card-body">
        <small className="nd-cell-sub" style={{ display: 'block', marginBottom: 12 }}>
          Après le bon mot de passe, un code à 6 chiffres est envoyé par SMS au numéro du compte : un mot de passe volé
          ne suffit plus pour entrer. Chaque connexion coûte un SMS. Mêmes règles que le code des apps (validité, essais).
        </small>
        <div className="nd-form-group" style={{ maxWidth: 460 }}>
          <label>Demander un code SMS à</label>
          <select className="nd-input nd-select" aria-label="Double vérification des admins" value={mode}
            onChange={e => set('ADMIN_DOUBLE_VERIF', e.target.value)}>
            {MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        {mode !== 'AUCUN' && <>
          {sms && sms.smsConfigures === false && (
            <div className="nd-alert nd-alert-warn" style={{ marginTop: 10 }}>
              ⚠ Les SMS Orange ne sont pas configurés sur le serveur : tant qu'ils ne le sont pas, la connexion reste par mot de passe seul.
            </div>
          )}
          {moi && !telephoneValide(moi.telephone) && concernes.includes(moi) && (
            <div className="nd-alert nd-alert-warn" style={{ marginTop: 10 }}>
              ⚠ Votre propre compte n'a pas de numéro valide : ajoutez-le dans « Administrateurs » avant d'enregistrer.
            </div>
          )}
          {admins && (
            <small className="nd-cell-sub" style={{ display: 'block', marginTop: 10 }}>
              {concernes.length} compte(s) concerné(s).{' '}
              {sansNumero.length === 0 ? 'Tous ont un numéro valide.' : <>
                Sans numéro valide (connexion sans code, signalée au journal) :{' '}
                <strong>{sansNumero.map(a => `${a.name || a.email} (${ROLE_MAP[a.role]?.label || a.role})`).join(', ')}</strong>
                {' '}— ajoutez leur numéro dans « Administrateurs ».
              </>}
            </small>
          )}
          <small className="nd-cell-sub" style={{ display: 'block', marginTop: 8 }}>
            En cas de panne des SMS d'Orange : ajoutez sur Render la variable ADMIN_DOUBLE_VERIF_COUPEE=true pour
            revenir au mot de passe seul, le temps de la panne.
          </small>
        </>}
      </div>
    </div>
  );
}
