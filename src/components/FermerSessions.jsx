import { useEffect, useState } from 'react';
import { apiSession, Auth, fmtDT } from '../services/api';
import { Modal } from './ui';
import { useToast } from '../context/AppContext';

const PROFILS = [
  ['ADMINS', '🛡 Tous les admins', 'Tous les comptes de l\'administration, sauf vous.',
    'Chaque admin devra retaper son email et son mot de passe.'],
  ['CHAUFFEURS', '🚗 Tous les chauffeurs', 'Toutes les sessions de l\'app Ñu Demm Pro.',
    'Les chauffeurs passent hors ligne : aucune course ne leur est proposée tant qu\'ils ne se sont pas reconnectés. Évitez les heures de pointe.'],
  ['CLIENTS', '👤 Tous les clients', 'Toutes les sessions de l\'app client.',
    'Les clients devront se reconnecter avant de commander.'],
];

/**
 * Super admin : ferme à distance toutes les sessions d'un profil (compte volé, faille, grosse mise à jour).
 * Les jetons déjà distribués sont refusés par le serveur ; chacun doit se reconnecter.
 */
export default function FermerSessions() {
  const toast = useToast();
  const [infos, setInfos] = useState(null);
  const [choix, setChoix] = useState(null);       // profil en cours de confirmation
  const [saisie, setSaisie] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const charger = () => apiSession.fermetures().then(setInfos).catch(() => setInfos({ profils: {} }));
  useEffect(() => { charger(); }, []);

  const fermer = async () => {
    setEnvoi(true);
    try {
      const r = await apiSession.fermer(choix[0]);
      if (r?.token) Auth.save(r.token, Auth.user()); // vous restez connecté
      toast(`Sessions fermées : ${choix[1].replace(/^\S+\s/, '').toLowerCase()}`, 'success');
      setChoix(null);
      charger();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setEnvoi(false);
    }
  };

  const sms = infos?.codeSmsObligatoire;
  const p = choix && infos?.profils?.[choix[0]];

  return (
    <div className="nd-card" style={{ marginTop: 16 }}>
      <div className="nd-card-header"><span className="nd-card-title">🚪 Déconnecter tout le monde</span></div>
      <div className="nd-card-body">
        <small className="nd-cell-sub" style={{ display: 'block', marginBottom: 12 }}>
          En cas de problème (téléphone ou ordinateur volé, mot de passe divulgué, faille) ou après une grosse mise
          à jour : ferme toutes les sessions ouvertes d'un profil. Chacun devra se reconnecter. Pour un seul compte,
          utilisez le bouton « Déconnecter » de sa fiche. Réservé au super administrateur ; noté au journal d'audit.
        </small>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          {PROFILS.map(pr => {
            const i = infos?.profils?.[pr[0]];
            return (
              <div key={pr[0]} style={{ border: '1px solid var(--nd-border)', borderRadius: 10, padding: 14 }}>
                <div style={{ fontWeight: 700, marginBottom: 4 }}>{pr[1]}</div>
                <small className="nd-cell-sub" style={{ display: 'block' }}>{pr[2]}</small>
                <small className="nd-cell-sub" style={{ display: 'block', margin: '6px 0 10px' }}>
                  {i ? `${i.comptes} compte(s) · ${i.derniere ? `dernière fermeture : ${fmtDT(i.derniere)}` : 'jamais fermées'}` : '…'}
                </small>
                <button className="nd-btn nd-btn-outline nd-btn-sm" style={{ color: 'var(--nd-primary)', borderColor: 'var(--nd-primary)' }}
                  onClick={() => { setSaisie(''); setChoix(pr); }}>Déconnecter</button>
              </div>
            );
          })}
        </div>
      </div>

      <Modal open={!!choix} title={choix ? `Déconnecter : ${choix[1].replace(/^\S+\s/, '').toLowerCase()}` : ''} onClose={() => setChoix(null)}
        footer={<>
          <button className="nd-btn nd-btn-outline" onClick={() => setChoix(null)}>Annuler</button>
          <button className="nd-btn nd-btn-primary" onClick={fermer} disabled={envoi || saisie.trim().toUpperCase() !== 'DECONNECTER'}>
            {envoi ? 'Un instant…' : 'Déconnecter maintenant'}
          </button>
        </>}>
        {choix && <>
          <p style={{ marginTop: 0 }}>
            <strong>{p ? `${p.comptes} compte(s)` : 'Tous les comptes'}</strong> seront déconnectés tout de suite. {choix[3]}
          </p>
          {choix[0] !== 'ADMINS' && (
            <div className="nd-alert nd-alert-warn" style={{ marginBottom: 12 }}>
              <span>💬</span>
              {sms
                ? <span>Le code SMS est obligatoire : chaque reconnexion envoie un SMS payant (Orange). Avec {p?.comptes ?? 'tous les'} comptes, le coût peut être élevé — à réserver aux vrais problèmes.</span>
                : <span>Le code SMS n'est pas obligatoire en ce moment : la reconnexion ne coûte rien. S'il est activé plus tard, chaque reconnexion enverra un SMS payant.</span>}
            </div>
          )}
          <label className="nd-form-group" style={{ display: 'block' }}>
            <span style={{ fontSize: 13 }}>Pour confirmer, tapez <strong>DECONNECTER</strong></span>
            <input className="nd-input" value={saisie} onChange={e => setSaisie(e.target.value)} autoFocus aria-label="Confirmation" />
          </label>
        </>}
      </Modal>
    </div>
  );
}
