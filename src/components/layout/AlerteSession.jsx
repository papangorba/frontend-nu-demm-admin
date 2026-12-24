import { useEffect, useRef, useState } from 'react';
import { Auth, apiSession } from '../../services/api';
import { useToast } from '../../context/AppContext';

/** Moments où l'admin est prévenu, en secondes avant la fin de sa session */
const SEUILS = [600, 300, 60];

const finJeton = () => {
  const d = Auth.decodeToken(Auth.token() || '');
  return d?.exp ? d.exp * 1000 : null;
};

const duree = s => {
  if (s >= 60) {
    const m = Math.floor(s / 60), r = s % 60;
    return `${m} min${r ? ` ${String(r).padStart(2, '0')} s` : ''}`;
  }
  return `${s} s`;
};

/**
 * Prévient l'admin avant la fin de sa session : à 10 min, 5 min et 1 min, avec un bouton « Rester connecté »
 * qui demande un jeton neuf au serveur. Le serveur plafonne la durée totale (12 h) : passé ce plafond, il
 * faut retaper le mot de passe. Fonctionne aussi d'un onglet à l'autre (le jeton est partagé).
 */
export default function AlerteSession() {
  const toast = useToast();
  const [reste, setReste] = useState(null);       // secondes avant la fin de session
  const [ouvert, setOuvert] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState('');
  const vus = useRef(new Set());                   // seuils déjà annoncés pour ce jeton
  const jeton = useRef(Auth.token());

  useEffect(() => {
    const tick = () => {
      const fin = finJeton();
      if (!fin) { setReste(null); return; }
      if (Auth.token() !== jeton.current) {         // session prolongée (ici ou dans un autre onglet)
        jeton.current = Auth.token();
        vus.current = new Set();
        setOuvert(false); setRefus('');
      }
      // isTokenExpired garde 30 s de marge : on compte jusqu'à ce moment-là
      const s = Math.max(0, Math.floor((fin - 30000 - Date.now()) / 1000));
      setReste(s);
      const seuil = SEUILS.find(x => s <= x && !vus.current.has(x) && SEUILS.filter(y => y < x).every(y => s > y));
      if (seuil) { vus.current.add(seuil); setOuvert(true); }
      if (s === 0) Auth.logout('expiree');
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  const rester = async () => {
    setEnvoi(true); setRefus('');
    try {
      const r = await apiSession.prolonger();
      if (!r?.token) throw new Error('Réponse inattendue du serveur');
      Auth.save(r.token, Auth.user());
      jeton.current = r.token;
      vus.current = new Set();
      setOuvert(false);
      const fin = new Date(r.finSession).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      toast(`Session prolongée jusqu'à ${fin}`, 'success');
    } catch (e) {
      setRefus(e.message);
    } finally {
      setEnvoi(false);
    }
  };

  if (!ouvert || reste == null) return null;
  const urgent = reste <= 60;
  return (
    <div role="alertdialog" aria-live="assertive" aria-label="Fin de session" className="nd-card nd-alerte-session"
      style={{
        position: 'fixed', right: 24, bottom: 24, zIndex: 1000, width: 340, maxWidth: 'calc(100vw - 32px)',
        boxShadow: '0 12px 32px rgba(0,0,0,.18)',
        borderLeft: `4px solid ${urgent ? 'var(--nd-primary)' : 'var(--nd-amber)'}`,
      }}>
      <div className="nd-card-body" style={{ padding: '14px 16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>
            {urgent ? '⏳' : '🔑'} Votre session se termine dans {duree(reste)}
          </div>
          <button className="nd-btn-icon" aria-label="Fermer" onClick={() => setOuvert(false)}>✕</button>
        </div>
        <div style={{ fontSize: 12, color: 'var(--nd-text-muted)', margin: '6px 0 12px' }}>
          {refus || 'Ensuite, vous serez déconnecté et ce qui n\'est pas enregistré sera perdu.'}
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button className="nd-btn nd-btn-outline nd-btn-sm" onClick={() => Auth.logout()}>Se déconnecter</button>
          {!refus && (
            <button className="nd-btn nd-btn-primary nd-btn-sm" onClick={rester} disabled={envoi}>
              {envoi ? 'Un instant…' : 'Rester connecté'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
