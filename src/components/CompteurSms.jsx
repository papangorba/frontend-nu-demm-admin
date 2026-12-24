import { useEffect, useState } from 'react';
import { apiSms, fmtDate } from '../services/api';

/**
 * Compteur des SMS Orange (codes de vérification + SMS des colis) : envoyés (payants), en échec, et demandes
 * de code refusées par les limites (aucun SMS payé). Aujourd'hui, ce mois-ci, le mois dernier, 14 derniers jours.
 */
export default function CompteurSms() {
  const [s, setS] = useState(null);
  const [erreur, setErreur] = useState('');
  const [detail, setDetail] = useState(false);

  useEffect(() => { apiSms.stats().then(setS).catch(e => setErreur(e.message)); }, []);

  if (erreur) return <small className="nd-cell-sub">Compteur des SMS indisponible : {erreur}</small>;
  if (!s) return <small className="nd-cell-sub">Compteur des SMS…</small>;

  const bloc = (titre, t) => (
    <div style={{ border: '1px solid var(--nd-border)', borderRadius: 10, padding: '10px 14px' }}>
      <div className="nd-cell-sub" style={{ fontSize: 12 }}>{titre}</div>
      <div style={{ fontSize: 22, fontWeight: 800 }}>{t.envoyes} <small style={{ fontSize: 12, fontWeight: 500 }}>SMS envoyés</small></div>
      <small className="nd-cell-sub">
        <span style={{ color: t.echecs ? 'var(--nd-primary)' : undefined }}>{t.echecs} en échec</span> · {t.refuses} demande(s) refusée(s)
      </small>
    </div>
  );

  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8, flexWrap: 'wrap' }}>
        <b>📊 SMS envoyés</b>
        <small className="nd-cell-sub">
          {!s.smsConfigures ? '⚠ SMS Orange non configurés sur le serveur'
            : s.simulation ? 'Mode simulation : aucun SMS réel (non comptés)'
            : s.codeSmsActif ? 'Code SMS actif' : 'Code SMS désactivé (seuls les SMS des colis partent)'}
        </small>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
        {bloc("Aujourd'hui", s.aujourdhui)}
        {bloc('Ce mois-ci', s.ceMois)}
        {bloc('Le mois dernier', s.moisDernier)}
      </div>
      <small className="nd-cell-sub" style={{ display: 'block', marginTop: 6 }}>
        Comparez avec la facture Orange. « Refusées » : demandes de code bloquées par les limites ci-dessus (rien n'est payé).
        {' '}{s.jours?.length > 0 && <button type="button" className="nd-btn-link" style={{ background: 'none', border: 0, color: 'var(--nd-primary)', cursor: 'pointer', padding: 0 }}
          onClick={() => setDetail(d => !d)}>{detail ? 'Masquer le détail' : 'Détail par jour'}</button>}
      </small>
      {detail && (
        <div className="nd-table-wrap" style={{ marginTop: 8, maxHeight: 260, overflow: 'auto' }}>
          <table className="nd-table">
            <thead><tr><th>Jour</th><th>Envoyés</th><th>En échec</th><th>Refusées</th></tr></thead>
            <tbody>
              {s.jours.map(j => (
                <tr key={j.jour}><td>{fmtDate(j.jour)}</td><td>{j.envoyes}</td><td>{j.echecs}</td><td>{j.refuses}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
