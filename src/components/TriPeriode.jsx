import { useEffect, useMemo, useState } from 'react';

/**
 * Tri + période + export CSV, commun aux listes de l'admin (clients, chauffeurs, courses, livraisons,
 * trajets, réservations, véhicules, colis). Les données restent toutes en mémoire : le tri et la période
 * portent sur toute la liste, puis la pagination découpe l'affichage. Le choix est gardé par page (navigateur).
 *
 * const { lignes, barre } = useTriPeriode(filtered, {
 *   cle: 'clients',
 *   dates: [['INSCRIPTION', 'Inscription', c => c.dateInscription], ['CONNEXION', 'Dernière connexion', c => c.derniereConnexion]],
 *   tris: [['NOM', 'Nom (A → Z)', (a, b) => …]],      // en plus de « plus récents » / « plus anciens »
 *   csv: { nom: 'clients', colonnes: [['ID', c => c.id], …] },
 * });
 */

const JOUR = 86400000;

export const PERIODES = [
  ['TOUT', 'Toutes les dates'],
  ['AUJOURDHUI', "Aujourd'hui"],
  ['7J', '7 derniers jours'],
  ['30J', '30 derniers jours'],
  ['MOIS', 'Ce mois-ci'],
  ['MOIS_DERNIER', 'Le mois dernier'],
  ['ANNEE', 'Cette année'],
  ['ANNEE_DERNIERE', "L'année dernière"],
  ['PLUS_6M', 'Il y a plus de 6 mois'],
  ['PLUS_1AN', "Il y a plus d'un an"],
  ['PLUS_2ANS', 'Il y a plus de 2 ans'],
  ['PERSO', 'Dates précises…'],
];
/** Pour les dates dans le futur (départs de trajets, courses programmées) */
const PERIODES_FUTUR = [
  ['DEMAIN', 'Demain'],
  ['PROCHAINS_7J', '7 prochains jours'],
  ['PROCHAINS_30J', '30 prochains jours'],
];

export const dateDe = v => {
  if (!v) return null;
  const d = Array.isArray(v) ? new Date(v[0], (v[1] || 1) - 1, v[2] || 1, v[3] || 0, v[4] || 0) : new Date(v);
  return isNaN(d) ? null : d;
};

const debutJour = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const moisPlus = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, d.getDate(), d.getHours(), d.getMinutes());

/** [début inclus, fin exclue] de la période (null = sans borne) */
export function bornes(periode, du, au, maintenant = new Date()) {
  const j = debutJour(maintenant);
  switch (periode) {
    case 'AUJOURDHUI': return [j, new Date(j.getTime() + JOUR)];
    case 'DEMAIN': return [new Date(j.getTime() + JOUR), new Date(j.getTime() + 2 * JOUR)];
    case '7J': return [new Date(maintenant.getTime() - 7 * JOUR), maintenant];
    case '30J': return [new Date(maintenant.getTime() - 30 * JOUR), maintenant];
    case 'PROCHAINS_7J': return [maintenant, new Date(maintenant.getTime() + 7 * JOUR)];
    case 'PROCHAINS_30J': return [maintenant, new Date(maintenant.getTime() + 30 * JOUR)];
    case 'MOIS': return [new Date(j.getFullYear(), j.getMonth(), 1), new Date(j.getFullYear(), j.getMonth() + 1, 1)];
    case 'MOIS_DERNIER': return [new Date(j.getFullYear(), j.getMonth() - 1, 1), new Date(j.getFullYear(), j.getMonth(), 1)];
    case 'ANNEE': return [new Date(j.getFullYear(), 0, 1), new Date(j.getFullYear() + 1, 0, 1)];
    case 'ANNEE_DERNIERE': return [new Date(j.getFullYear() - 1, 0, 1), new Date(j.getFullYear(), 0, 1)];
    case 'PLUS_6M': return [null, moisPlus(maintenant, -6)];
    case 'PLUS_1AN': return [null, moisPlus(maintenant, -12)];
    case 'PLUS_2ANS': return [null, moisPlus(maintenant, -24)];
    case 'PERSO': {
      const d = du ? dateDe(`${du}T00:00:00`) : null;
      const a = au ? dateDe(`${au}T00:00:00`) : null;
      return [d, a ? new Date(a.getTime() + JOUR) : null];
    }
    default: return [null, null];
  }
}

/** Le moment [d] est-il dans la période ? (sans date : seulement « Toutes les dates ») */
export function dansPeriode(d, periode, du, au, maintenant = new Date()) {
  if (periode === 'TOUT' || !periode) return true;
  if (!d) return false;
  const [debut, fin] = bornes(periode, du, au, maintenant);
  return (!debut || d >= debut) && (!fin || d < fin);
}

const echapperCsv = v => {
  const s = v == null ? '' : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Fichier CSV (séparateur « ; » et BOM pour Excel en français) téléchargé par le navigateur */
export function telechargerCsv(nom, colonnes, lignes) {
  const entete = colonnes.map(([l]) => echapperCsv(l)).join(';');
  const corps = lignes.map(x => colonnes.map(([, f]) => echapperCsv(f(x))).join(';')).join('\r\n');
  const blob = new Blob(['\uFEFF' + entete + '\r\n' + corps], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${nom}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const lire = cle => {
  try { return JSON.parse(localStorage.getItem(`nd2_tri_${cle}`)) || {}; } catch { return {}; }
};

export function useTriPeriode(lignes, { cle, dates, tris = [], triDefaut = 'RECENT', futur = false, csv, libelleRecent, libelleAncien }) {
  const [reglages, setReglages] = useState(() => ({ [cle]: lire(cle) }));
  const r = reglages[cle] || lire(cle);
  const dateCle = dates.some(([k]) => k === r.date) ? r.date : dates[0][0];
  const tri = r.tri && (['RECENT', 'ANCIEN'].includes(r.tri) || tris.some(([k]) => k === r.tri)) ? r.tri : triDefaut;
  const periode = r.periode || 'TOUT';
  const du = r.du || '', au = r.au || '';

  const changer = (k, v) => setReglages(x => {
    const n = { ...(x[cle] || lire(cle)), [k]: v };
    try { localStorage.setItem(`nd2_tri_${cle}`, JSON.stringify(n)); } catch { /* navigation privée */ }
    return { ...x, [cle]: n };
  });
  // Changement de page ou d'onglet : réglages de cette liste
  useEffect(() => { setReglages(x => (x[cle] ? x : { ...x, [cle]: lire(cle) })); }, [cle]);

  const [, libDate, lireDate] = dates.find(([k]) => k === dateCle);
  const resultat = useMemo(() => {
    const maintenant = new Date();
    const garde = lignes.filter(x => dansPeriode(dateDe(lireDate(x)), periode, du, au, maintenant));
    const autre = tris.find(([k]) => k === tri);
    if (autre) return [...garde].sort(autre[2]);
    const sens = tri === 'ANCIEN' ? 1 : -1;
    return [...garde].sort((a, b) => {
      const da = dateDe(lireDate(a)), db = dateDe(lireDate(b));
      if (!da && !db) return 0;
      if (!da) return 1; // sans date : toujours à la fin
      if (!db) return -1;
      return sens * (da - db);
    });
  }, [lignes, lireDate, periode, du, au, tri, tris]);

  const listePeriodes = futur ? [...PERIODES.slice(0, 2), ...PERIODES_FUTUR, ...PERIODES.slice(2)] : PERIODES;
  const barre = (
    <div className="nd-tri-periode" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 12 }}>
      {dates.length > 1 && (
        <select className="nd-input nd-select" style={{ width: 'auto', minWidth: 150 }} value={dateCle} onChange={e => changer('date', e.target.value)}
          aria-label="Date utilisée" title="Date utilisée pour le tri et la période">
          {dates.map(([k, l]) => <option key={k} value={k}>📅 {l}</option>)}
        </select>
      )}
      <select className="nd-input nd-select" style={{ width: 'auto', minWidth: 190 }} value={tri} onChange={e => changer('tri', e.target.value)} aria-label="Trier">
        <option value="RECENT">↓ {libelleRecent || `${libDate} : plus récents d'abord`}</option>
        <option value="ANCIEN">↑ {libelleAncien || `${libDate} : plus anciens d'abord`}</option>
        {tris.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      <select className="nd-input nd-select" style={{ width: 'auto', minWidth: 170 }} value={periode} onChange={e => changer('periode', e.target.value)} aria-label="Période">
        {listePeriodes.map(([k, l]) => <option key={k} value={k}>{k === 'TOUT' ? l : `${libDate} : ${l.charAt(0).toLowerCase()}${l.slice(1)}`}</option>)}
      </select>
      {periode === 'PERSO' && <>
        <label className="nd-cell-sub" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>du
          <input type="date" className="nd-input" style={{ width: 'auto' }} value={du} onChange={e => changer('du', e.target.value)} /></label>
        <label className="nd-cell-sub" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>au
          <input type="date" className="nd-input" style={{ width: 'auto' }} value={au} onChange={e => changer('au', e.target.value)} /></label>
      </>}
      {(periode !== 'TOUT' || tri !== triDefaut) && (
        <button type="button" className="nd-btn nd-btn-ghost nd-btn-sm" onClick={() => { changer('periode', 'TOUT'); changer('tri', triDefaut); }}>✕ Effacer</button>
      )}
      <span className="nd-cell-sub" style={{ marginLeft: 'auto' }}>{resultat.length} résultat(s)</span>
      {csv && (
        <button type="button" className="nd-btn nd-btn-outline nd-btn-sm" disabled={!resultat.length}
          onClick={() => telechargerCsv(csv.nom, csv.colonnes, resultat)} title="Exporter la liste affichée (tous les résultats, pas seulement la page)">
          ⬇ Exporter (CSV)
        </button>
      )}
    </div>
  );
  return { lignes: resultat, barre, periode, tri };
}
