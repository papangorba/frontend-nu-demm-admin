import { useState, useEffect, useMemo } from 'react';
import {
  apiLivraisons,
  apiNotifs, apiUsers, apiJournal, deconnecterCompte, fmtDate, fmtDT, Audit, Auth, ROLE_MAP
} from '../services/api';
import {
  StatusBadge, RoleBadge, Avatar, MiniCard, Modal,
  EmptyRow, LoadingRow, DetailRow, usePagination
} from '../components/ui';
import useAuChargement from '../hooks/useAuChargement';
import { useTriPeriode } from '../components/TriPeriode';
import { useToast } from '../context/AppContext';
import { telephoneValide } from '../components/DoubleVerifAdmins';
import StatsLivraisons from '../components/StatsLivraisons';

/** Photos du colis (commande, retrait, remise), chargées avec le jeton de l'admin */
function PhotosColis({ id }) {
  const [photos, setPhotos] = useState(null);
  useEffect(() => {
    let urls = [];
    (async () => {
      try {
        const liste = await apiLivraisons.photos(id) || [];
        urls = await Promise.all(liste.map(async p => ({ ...p, src: await apiLivraisons.photo(p.url).catch(() => null) })));
        setPhotos(urls);
      } catch { setPhotos([]); }
    })();
    return () => urls.forEach(p => p.src && URL.revokeObjectURL(p.src));
  }, [id]);
  const ETAPES = { CLIENT: 'À la commande', RETRAIT: 'Au retrait', REMISE: 'À la remise' };
  if (photos === null) return <small className="nd-cell-sub">Chargement des photos…</small>;
  if (!photos.length) return <small className="nd-cell-sub">Aucune photo</small>;
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      {photos.map(p => (
        <a key={p.id} href={p.src || '#'} target="_blank" rel="noreferrer" style={{ textAlign: 'center', fontSize: 11 }}>
          {p.src ? <img src={p.src} alt={p.etape} style={{ width: 84, height: 84, objectFit: 'cover', borderRadius: 10, display: 'block' }} /> : '—'}
          {ETAPES[p.etape] || p.etape}
        </a>
      ))}
    </div>
  );
}

/** Livraison (moto) ou Cargo (3 roues, fourgonnette, camion), comme le serveur */
const serviceLivraison = l => (l?.service || (['TROIS_ROUES','FOURGONNETTE','CAMION'].includes(String(l?.vehiculeType||'').toUpperCase()) ? 'CARGO' : 'LIVRAISON'));
const VEHICULES_LIVRAISON = { MOTO: '🏍 Moto', TROIS_ROUES: '🛺 Moto 3 roues', FOURGONNETTE: '🚐 Fourgonnette', CAMION: '🚚 Camion' };
const BadgeService = ({ l }) => serviceLivraison(l)==='CARGO'
  ? <span className="nd-badge" style={{background:'rgba(21,112,239,.12)',color:'#1570EF'}}>🚚 Cargo · {(VEHICULES_LIVRAISON[String(l.vehiculeType).toUpperCase()]||'').replace(/^\S+ /,'')}</span>
  : <span className="nd-badge" style={{background:'rgba(247,144,9,.12)',color:'#B54708'}}>📦 Livraison</span>;

// ─── LIVRAISONS ──────────────────────────────────────────────────
/** Livraisons : tri, période et export */
const DATES_LIV = [['CREATION', 'Demande', l => l.createdAt]];
const TRIS_LIV = [['PRIX', 'Prix le plus élevé', (a, b) => (b.prix || 0) - (a.prix || 0)]];
const CSV_LIV = { nom: 'livraisons', colonnes: [['ID', l => l.id], ['Service', l => serviceLivraison(l)], ['Véhicule', l => l.vehiculeType], ['Départ', l => l.departAdresse],
  ['Destination', l => l.destination], ['Client', l => l.clientId], ['Livreur', l => l.chauffeurId], ['Prix (F)', l => l.prix], ['Statut', l => l.status], ['Demandée le', l => fmtDT(l.createdAt)]] };

export function Livraisons() {
  const toast = useToast();
  const [all, setAll] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterService, setFilterService] = useState('');
  const [voirStats, setVoirStats] = useState(false);
  const [detailItem, setDetailItem] = useState(null);

  const load = async () => {
    setLoading(true);
    try { setAll(await apiLivraisons.all()); }
    catch(e) { toast(e.message,'error'); }
    finally { setLoading(false); }
  };
  useAuChargement(load);

  const filtered = all.filter(l => {
    const q = search.toLowerCase();
    const mQ = !q || String(l.id).includes(q)||(l.departAdresse||'').toLowerCase().includes(q)||(l.destination||'').toLowerCase().includes(q);
    const mS = !filterStatus || l.status===filterStatus;
    const mV = !filterService || serviceLivraison(l)===filterService;
    return mQ && mS && mV;
  });
  const { lignes: tries, barre: barreTri } = useTriPeriode(filtered, { cle: 'livraisons', dates: DATES_LIV, tris: TRIS_LIV, csv: CSV_LIV });
  // 50 lignes par page à l'écran ; la recherche, les filtres et le tri portent sur toute la liste
  const { visibles: lignesPage, barre: barrePages } = usePagination(tries);

  const counts = {
    total:all.length, att:all.filter(l=>l.status==='EN_ATTENTE').length,
    cours:all.filter(l=>l.status==='EN_COURS').length, livrees:all.filter(l=>l.status==='LIVREE').length,
    ann:all.filter(l=>l.status==='ANNULEE').length
  };

  const showDetail = async id => {
    const base = all.find(l=>l.id===id) || {};
    try { const d = await apiLivraisons.detail(id); setDetailItem({ ...base, ...d }); }
    catch { setDetailItem(base); }
  };

  /** Annulation admin : statut ANNULEE, le client et le livreur sont notifiés. */
  const annuler = async l => {
    if (!window.confirm(`Annuler la livraison #${l.id} ? Le client${l.chauffeurId ? ' et le livreur seront prévenus' : ' sera prévenu'} par notification.`)) return;
    try {
      await apiLivraisons.annuler(l.id);
      toast(`Livraison #${l.id} annulée`,'success');
      Audit.log('ANNULER_LIVRAISON',`Livraison #${l.id} annulée par l'admin`);
      load();
    } catch(e) { toast(e.message,'error'); }
  };

  return (
    <div className="fade-in">
      <div className="nd-page-header">
        <div className="nd-page-header-left">
          <h1>Gestion des Livraisons</h1>
          <p>{loading?'Chargement...':`${tries.length} / ${all.length} livraison(s)`}</p>
        </div>
        <div className="nd-page-header-actions">
          <div className="nd-search-box"><span>🔍</span><input placeholder="Rechercher..." value={search} onChange={e=>setSearch(e.target.value)}/></div>
          <select className="nd-input nd-select" style={{width:150}} value={filterService} onChange={e=>setFilterService(e.target.value)}>
            <option value="">Livraison + Cargo</option>
            <option value="LIVRAISON">📦 Livraison (moto)</option>
            <option value="CARGO">🚚 Cargo</option>
          </select>
          <select className="nd-input nd-select" style={{width:140}} value={filterStatus} onChange={e=>setFilterStatus(e.target.value)}>
            <option value="">Tous statuts</option>
            {['EN_ATTENTE','ACCEPTEE','EN_COURS','LIVREE','ANNULEE','EXPIREE'].map(s=><option key={s} value={s}>{s}</option>)}
          </select>
          <button className={`nd-btn ${voirStats ? 'nd-btn-primary' : 'nd-btn-outline'}`} onClick={() => setVoirStats(v => !v)}>📊 Tableau de bord</button>
          <button className="nd-btn nd-btn-outline" onClick={load}>↺</button>
        </div>
      </div>
      {voirStats && <StatsLivraisons />}
      <div className="nd-mini-stats nd-mini-stats-5" style={{marginBottom:22}}>
        <MiniCard color="var(--nd-primary)" value={counts.total} label="Total"/>
        <MiniCard color="var(--nd-amber)"   value={counts.att}   label="En attente"/>
        <MiniCard color="var(--nd-blue)"    value={counts.cours} label="En cours"/>
        <MiniCard color="var(--nd-green)"   value={counts.livrees} label="Livrées"/>
        <MiniCard color="var(--nd-text-dim)"value={counts.ann}   label="Annulées"/>
      </div>
      {barreTri}
      <div className="nd-card"><div className="nd-card-body-p0"><div className="nd-table-wrap">
        <table className="nd-table">
          <thead><tr><th>#</th><th>Service</th><th>Départ</th><th>Destination</th><th>Colis</th><th>Client</th><th>Statut</th><th>Créé le</th><th>Actions</th></tr></thead>
          <tbody>
            {loading ? <LoadingRow cols={9}/> : !tries.length ? <EmptyRow cols={9} msg="Aucune livraison"/> :
              lignesPage.map(l => (
                <tr key={l.id}>
                  <td className="nd-table-id">#{l.id}</td>
                  <td><BadgeService l={l}/></td>
                  <td style={{maxWidth:130,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}><small>{l.departAdresse||'—'}</small></td>
                  <td style={{maxWidth:130,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}><small>{l.destination||'—'}</small></td>
                  <td><small>{serviceLivraison(l)==='CARGO' ? (l.descriptionColis||'Cargo') : (l.tailleColis||'—')}</small>{l.aideChargement && <div className="nd-cell-sub">🤝 aide au chargement</div>}</td>
                  <td><small className="nd-cell-sub">ID: {l.clientId||'—'}</small></td>
                  <td><StatusBadge status={l.status||'EN_ATTENTE'}/></td>
                  <td><small className="nd-cell-sub">{fmtDT(l.createdAt)}</small></td>
                  <td>
                    <div style={{display:'flex',gap:5}}>
                      <button className="nd-btn-icon info" onClick={()=>showDetail(l.id)} title="Détail">👁</button>
                      {!['LIVREE','ANNULEE','EXPIREE'].includes(l.status) &&
                        <button className="nd-btn-icon danger" onClick={()=>annuler(l)} title="Annuler la livraison">✕</button>}
                    </div>
                  </td>
                </tr>
              ))
            }
          </tbody>
        </table>
        {barrePages}
      </div></div></div>
      <Modal open={!!detailItem} title={`Détail Livraison #${detailItem?.id}`} onClose={()=>setDetailItem(null)}>
        {detailItem && [
          ['Retrait', detailItem.pickupAddress || detailItem.departAdresse],
          ['Livraison', detailItem.recipientAddress || detailItem.destination],
          ['Destinataire', [detailItem.recipientName, detailItem.recipientPhone].filter(Boolean).join(' · ')],
          ['Colis', [detailItem.packageDescription, detailItem.colisSize, detailItem.colisWeight && `${detailItem.colisWeight} kg`].filter(Boolean).join(' · ')],
          ['Client', detailItem.client ? `${detailItem.client.name} · ${detailItem.client.telephone}` : detailItem.clientId],
          ['Livreur', detailItem.chauffeur ? `${detailItem.chauffeur.name} · ${detailItem.chauffeur.telephone}` : (detailItem.chauffeurId || 'Aucun')],
          ['Service', <BadgeService l={detailItem}/>],
          ['Véhicule', VEHICULES_LIVRAISON[String(detailItem.vehiculeType||'MOTO').toUpperCase()] || detailItem.vehiculeType],
          ['Aide au chargement', serviceLivraison(detailItem)==='CARGO' ? (detailItem.aideChargement ? 'Oui' : 'Non') : null],
          ['Prix', detailItem.prix != null ? `${Number(detailItem.prix).toLocaleString('fr-FR')} FCFA`
            + (detailItem.prixAides ? ` (dont manutention ${Number(detailItem.prixAides).toLocaleString('fr-FR')} F)` : '')
            + (detailItem.fraisArrets ? ` (dont arrêts ${Number(detailItem.fraisArrets).toLocaleString('fr-FR')} F)` : '') : null],
          ['Manutentionnaires', detailItem.nombreAides ? `${detailItem.nombreAides}` : null],
          ['Assurance', detailItem.assuree ? `Valeur déclarée ${Number(detailItem.valeurDeclaree || 0).toLocaleString('fr-FR')} F · supplément ${Number(detailItem.prixAssurance || 0).toLocaleString('fr-FR')} F` : null],
          ['Note du destinataire', detailItem.noteDestinataire ? `${'★'.repeat(detailItem.noteDestinataire)}${detailItem.commentaireDestinataire ? ` « ${detailItem.commentaireDestinataire} »` : ''}` : null],
          ['Programmée pour', detailItem.dateProgrammee ? fmtDT(detailItem.dateProgrammee) : null],
          ['Code de remise', detailItem.codeRemise ? `${detailItem.codeRemise} (donné au destinataire)` : null],
          ['Arrêts de la tournée', detailItem.arrets?.length ? (
            <div>{detailItem.arrets.map(a => (
              <div key={a.id}>{a.statut === 'LIVRE' ? '✅' : '⏳'} {a.ordre}. {a.adresse} — {a.nomDestinataire} {a.telephoneDestinataire}{a.codeRemise ? ` · code ${a.codeRemise}` : ''}</div>
            ))}</div>) : null],
          ['Paiement du destinataire', detailItem.paiementConfirme
            ? `Confirmé par le livreur (${{ ESPECE: 'espèces', WAVE: 'Wave', ORANGE_MONEY: 'Orange Money' }[detailItem.modePaiementRecu] || detailItem.modePaiementRecu})` : null],
          ['Photos du colis', <PhotosColis id={detailItem.id}/>],

          ['Colis récupéré', detailItem.colisRecupere ? 'Oui' : 'Non'],
          ['Statut', <StatusBadge status={detailItem.status}/>],
          ['Créée le', fmtDT(detailItem.createdAt)],
        ].map(([l,v]) => <DetailRow key={l} label={l} value={v || '—'}/>)}
      </Modal>
    </div>
  );
}

// Trajets, Véhicules, Réservations : voir pages/Historique.jsx (historique complet)

// ─── NOTIFICATIONS ──────────────────────────────────────────────────
export function Notifications() {
  const toast = useToast();
  const [notifs, setNotifs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [userId, setUserId] = useState('');
  const [userType, setUserType] = useState('CLIENT');

  const load = async () => {
    if (!userId) { toast('Entrez un ID utilisateur','warning'); return; }
    setLoading(true);
    try { setNotifs(await apiNotifs.get(userId, userType)); }
    catch(e) { toast(e.message,'error'); }
    finally { setLoading(false); }
  };

  const markAllRead = async () => {
    if (!userId) return;
    try { await apiNotifs.markAllRead(userId, userType); toast('Toutes marquées comme lues','success'); load(); }
    catch(e) { toast(e.message,'error'); }
  };

  return (
    <div className="fade-in">
      <div className="nd-page-header">
        <div className="nd-page-header-left"><h1>Notifications</h1></div>
      </div>
      <div className="nd-card" style={{marginBottom:20}}>
        <div className="nd-card-body">
          <div style={{display:'flex',gap:10,alignItems:'flex-end',flexWrap:'wrap'}}>
            <div className="nd-form-group" style={{flex:1}}>
              <label>ID Utilisateur</label>
              <input className="nd-input" placeholder="Ex: 12" value={userId} onChange={e=>setUserId(e.target.value)}/>
            </div>
            <div className="nd-form-group" style={{width:140}}>
              <label>Type</label>
              <select className="nd-input nd-select" value={userType} onChange={e=>setUserType(e.target.value)}>
                <option value="CLIENT">Client</option>
                <option value="CHAUFFEUR">Chauffeur</option>
                <option value="ADMIN">Admin</option>
              </select>
            </div>
            <button className="nd-btn nd-btn-primary" onClick={load}>Charger</button>
            {notifs.length>0 && <button className="nd-btn nd-btn-outline" onClick={markAllRead}>Tout marquer lu</button>}
          </div>
        </div>
      </div>
      {loading ? <div style={{textAlign:'center',padding:40}}><div className="nd-spinner"/></div> :
        <div className="nd-card"><div className="nd-card-body">
          {!notifs.length ? <div style={{textAlign:'center',color:'var(--nd-text-dim)',padding:30}}>
            {userId?'Aucune notification trouvée':'Entrez un ID utilisateur et cliquez sur Charger'}
          </div> :
            notifs.map(n=>(
              <div key={n.id} className="nd-activity-item" style={{opacity:n.lue?0.5:1}}>
                <div className="nd-activity-icon" style={{background:n.lue?'rgba(100,116,139,.1)':'rgba(230,57,70,.15)',color:n.lue?'#64748b':'#e63946',fontSize:20}}>
                  {n.lue?'📭':'🔔'}
                </div>
                <div>
                  <div className="nd-activity-text"><strong>{n.titre||n.title||'Notification'}</strong></div>
                  <div style={{fontSize:12,color:'var(--nd-text-muted)',marginTop:2}}>{n.message||n.contenu||'—'}</div>
                  <div className="nd-activity-time">{fmtDT(n.createdAt||n.dateCreation)} {n.lue && '· Lu'}</div>
                </div>
              </div>
            ))
          }
        </div></div>
      }
    </div>
  );
}

// ─── ADMINS ──────────────────────────────────────────────────
export function Admins() {
  const toast = useToast();
  const [all, setAll] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({ name:'',email:'',password:'',telephone:'',role:'ADMIN' });
  const gere = a => Auth.role()==='SUPER_ADMIN' || (Auth.role()==='ADMIN' && a.role!=='SUPER_ADMIN');
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState('');

  const load = async () => {
    setLoading(true);
    try { setAll(await apiUsers.admins()); }
    catch(e) { toast(e.message,'error'); }
    finally { setLoading(false); }
  };
  useAuChargement(load);

  const del = async id => {
    if (!window.confirm('Supprimer cet admin ?')) return;
    try { await apiUsers.del(id); toast('Supprimé','success'); load(); }
    catch(e) { toast(e.message,'error'); }
  };

  /** Numéro du compte : reçoit le code SMS de la double vérification */
  const changerTelephone = async a => {
    const saisi = window.prompt(`Téléphone de ${a.name||a.email} (reçoit le code SMS de connexion) :`, a.telephone || '');
    if (saisi == null) return;
    const t = saisi.replace(/\D/g, '').replace(/^221(?=\d{9}$)/, '');
    if (!telephoneValide(t)) { toast('Numéro invalide : 9 chiffres, mobile sénégalais (ex. 77 123 45 67)', 'warning'); return; }
    try { await apiUsers.update(a.id, { telephone: t }); toast('Téléphone enregistré', 'success'); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  const submit = async () => {
    if (form.telephone && !telephoneValide(form.telephone)) { setErr('Téléphone invalide : 9 chiffres, mobile sénégalais'); return; }
    setErr(''); setSubmitting(true);
    try {
      await apiUsers.registerAdmin(form);
      toast('Admin créé','success'); Audit.log('CREATE_ADMIN',`Admin ${form.email} créé`);
      setModal(false); load();
    } catch(e) { setErr(e.message); }
    finally { setSubmitting(false); }
  };

  const inp = (field,props={}) => <input {...props} className="nd-input" value={form[field]} onChange={e=>setForm(f=>({...f,[field]:e.target.value}))}/>;

  return (
    <div className="fade-in">
      <div className="nd-page-header">
        <div className="nd-page-header-left">
          <h1>Administrateurs</h1>
          <p>{loading?'Chargement...':`${all.length} admin(s)`}</p>
        </div>
        <div className="nd-page-header-actions">
          <button className="nd-btn nd-btn-outline" onClick={load}>↺</button>
          <button className="nd-btn nd-btn-primary" onClick={()=>{setErr('');setForm({name:'',email:'',password:'',telephone:'',role:'ADMIN'});setModal(true);}}>+ Nouvel Admin</button>
        </div>
      </div>
      <div className="nd-card"><div className="nd-card-body-p0"><div className="nd-table-wrap">
        <table className="nd-table">
          <thead><tr><th>#</th><th>Admin</th><th>Email</th><th>Téléphone</th><th>Rôle</th><th>Inscrit le</th><th>Actions</th></tr></thead>
          <tbody>
            {loading?<LoadingRow cols={7}/>:!all.length?<EmptyRow cols={7} msg="Aucun admin"/>:
              all.map(a=>(
                <tr key={a.id}>
                  <td className="nd-table-id">#{a.id}</td>
                  <td><div className="nd-cell-user"><Avatar name={a.name||a.email||'A'} size={32}/><div className="nd-cell-name">{a.name||a.email||'—'}</div></div></td>
                  <td><small>{a.email||'—'}</small></td>
                  <td style={{whiteSpace:'nowrap'}}>
                    <small style={{color: telephoneValide(a.telephone) ? undefined : 'var(--nd-text-dim)'}}>
                      {telephoneValide(a.telephone) ? a.telephone : 'Aucun numéro valide'}
                    </small>
                    {gere(a) && <button className="nd-btn-icon" title="Modifier le téléphone" aria-label={`Téléphone de ${a.name||a.email}`}
                      onClick={()=>changerTelephone(a)}>✏️</button>}
                  </td>
                  <td><RoleBadge role={a.role}/></td>
                  <td><small className="nd-cell-sub">{fmtDate(a.dateInscription||a.createdAt)}</small></td>
                  <td style={{whiteSpace:'nowrap'}}>
                    {a.email !== Auth.user()?.email && gere(a) && (
                      <button className="nd-btn-icon" title="Déconnecter (ferme ses sessions)" aria-label={`Déconnecter ${a.name||a.email}`}
                        onClick={()=>deconnecterCompte(a.name||a.email, toast, a.id)}>🚪</button>
                    )}
                    {a.id !== Auth.user()?.id && (
                      <button className="nd-btn-icon danger" onClick={()=>del(a.id)}>🗑</button>
                    )}
                  </td>
                </tr>
              ))
            }
          </tbody>
        </table>
      </div></div></div>

      <Modal open={modal} title="Nouvel Administrateur" onClose={()=>setModal(false)}
        footer={<><button className="nd-btn nd-btn-outline" onClick={()=>setModal(false)}>Annuler</button>
          <button className="nd-btn nd-btn-primary" onClick={submit} disabled={submitting}>{submitting?<><div className="nd-spinner-sm"/>...</>:'Créer'}</button></>}>
        {inp('name',{placeholder:'Nom complet *'})}
        {inp('email',{type:'email',placeholder:'Email *'})}
        {inp('password',{type:'password',placeholder:'Mot de passe *'})}
        {inp('telephone',{inputMode:'numeric',placeholder:'Téléphone (reçoit le code SMS de connexion)'})}
        <select className="nd-input nd-select" value={form.role} onChange={e=>setForm(f=>({...f,role:e.target.value}))}>
          {['ADMIN','ADMIN1','ADMIN2','MODERATEUR','FINANCE','SUPPORT','MARKETING','AUDITEUR','SUPER_ADMIN'].map(r=><option key={r} value={r}>{ROLE_MAP[r]?.label || r}</option>)}
        </select>
        {err && <div className="nd-alert nd-alert-danger">⚠ {err}</div>}
      </Modal>
    </div>
  );
}

// ─── JOURNAL D'AUDIT ────────────────────────────────────────────────
// Gardé sur le serveur (table journal_admin) : lecture seule, rien ne peut être effacé depuis l'admin.
// Trois sources : modifications notées automatiquement par le serveur, actions notées par l'admin web,
// connexions (réussies, ratées, bloquées) avec la date, l'appareil et l'adresse IP.
const SOURCES_JOURNAL = [
  ['', 'Tout'],
  ['AUTO', 'Modifications'],
  ['ADMIN', 'Actions'],
  ['CONNEXION', 'Connexions'],
];
const ACTIONS_JOURNAL = {
  CONNEXION: ['Connexion', 'var(--nd-green)'],
  CONNEXION_ECHOUEE: ['Connexion ratée', 'var(--nd-amber)'],
  CONNEXION_BLOQUEE: ['Connexion bloquée', 'var(--nd-primary)'],
  CONNEXION_REFUSEE: ['Connexion refusée', 'var(--nd-primary)'],
  CREATION: ['Création', 'var(--nd-blue)'],
  MODIFICATION: ['Modification', 'var(--nd-amber)'],
  SUPPRESSION: ['Suppression', 'var(--nd-primary)'],
  CODE_ENVOYE: ['Code SMS envoyé', 'var(--nd-teal)'],
  CODE_REFUSE: ['Code SMS refusé', 'var(--nd-amber)'],
  CODE_NON_ENVOYE: ['Code SMS non envoyé', 'var(--nd-primary)'],
  CONNEXION_SANS_CODE: ['Connexion sans code SMS', 'var(--nd-amber)'],
  SESSION_PROLONGEE: ['Session prolongée', 'var(--nd-green)'],
  SESSION_FERMEE: ['Compte déconnecté', 'var(--nd-primary)'],
  SESSIONS_FERMEES: ['Sessions fermées (tout un profil)', 'var(--nd-primary)'],
};
const libelleAction = a => ACTIONS_JOURNAL[a]?.[0] || (a || '—').replace(/_/g, ' ').toLowerCase().replace(/^./, c => c.toUpperCase());
const couleurAction = a => ACTIONS_JOURNAL[a]?.[1] || 'var(--nd-teal)';

/** « Chrome sur Windows », « Safari sur iPhone »… à partir de l'en-tête User-Agent */
export function appareilLisible(ua) {
  if (!ua) return '—';
  const nav = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /curl|python|okhttp|Dart/i.test(ua) ? 'Programme' : 'Navigateur';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${nav} sur ${os}` : nav;
}

const DATES_JOURNAL = [['QUAND', 'Date', l => l.quand]];
const CSV_JOURNAL = {
  nom: 'journal-audit',
  colonnes: [
    ['Date', l => fmtDT(l.quand)], ['Admin', l => l.adminNom || ''], ['Email', l => l.adminEmail || ''],
    ['Rôle', l => l.role || ''], ['Type', l => l.source], ['Action', l => libelleAction(l.action)],
    ['Détails', l => l.details || ''], ['Résultat', l => l.statut ?? ''], ['Adresse IP', l => l.ip || ''],
    ['Appareil', l => appareilLisible(l.appareil)],
  ],
};

export function AuditLog() {
  const [logs, setLogs] = useState([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState('');
  const [jours, setJours] = useState(30);
  const [source, setSource] = useState('');
  const [search, setSearch] = useState('');
  const [resultat, setResultat] = useState('');

  const load = async () => {
    setChargement(true); setErreur('');
    try { setLogs(await apiJournal.liste(jours) || []); }
    catch (e) { setErreur(e.message); }
    finally { setChargement(false); }
  };
  useEffect(() => { load(); }, [jours]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter(l => {
      if (source && l.source !== source) return false;
      if (resultat === 'OK' && !(l.statut == null || l.statut < 400)) return false;
      if (resultat === 'ECHEC' && !(l.statut >= 400)) return false;
      if (!q) return true;
      return [l.adminNom, l.adminEmail, l.action, libelleAction(l.action), l.details, l.ip, l.role]
        .some(v => (v || '').toString().toLowerCase().includes(q));
    });
  }, [logs, source, search, resultat]);
  const { lignes: tries, barre: barreTri } = useTriPeriode(filtered, { cle: 'journal', dates: DATES_JOURNAL, csv: CSV_JOURNAL });
  const { visibles, barre: barrePages } = usePagination(tries);

  const compte = s => logs.filter(l => l.source === s).length;
  const ratees = logs.filter(l => l.action === 'CONNEXION_ECHOUEE' || l.action === 'CONNEXION_BLOQUEE').length;

  return (
    <div className="fade-in">
      <div className="nd-page-header">
        <div className="nd-page-header-left">
          <h1>Journal d'audit</h1>
          <p>Qui a fait quoi, quand et depuis quel appareil — gardé sur le serveur, impossible à effacer</p>
        </div>
        <div className="nd-page-header-actions">
          <select className="nd-input nd-select" style={{ width: 170 }} value={jours} aria-label="Durée chargée"
            onChange={e => setJours(Number(e.target.value))}>
            <option value={7}>7 derniers jours</option>
            <option value={30}>30 derniers jours</option>
            <option value={90}>3 derniers mois</option>
            <option value={365}>12 derniers mois</option>
            <option value={3650}>Tout</option>
          </select>
          <button className="nd-btn nd-btn-outline" onClick={load}>↺ Actualiser</button>
        </div>
      </div>

      <div className="nd-mini-stats nd-mini-stats-5" style={{ marginBottom: 22 }}>
        <MiniCard color="var(--nd-amber)" value={compte('AUTO')} label="Modifications" />
        <MiniCard color="var(--nd-teal)" value={compte('ADMIN')} label="Actions notées" />
        <MiniCard color="var(--nd-green)" value={compte('CONNEXION')} label="Connexions" />
        <MiniCard color="var(--nd-primary)" value={ratees} label="Connexions ratées ou bloquées" />
      </div>

      <div className="nd-card">
        <div className="nd-card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {SOURCES_JOURNAL.map(([v, l]) => (
              <button key={v} className={`nd-btn nd-btn-sm ${source === v ? 'nd-btn-primary' : 'nd-btn-outline'}`} onClick={() => setSource(v)}>{l}</button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, flex: 1, minWidth: 240, justifyContent: 'flex-end' }}>
            <div className="nd-search-box" style={{ flex: 1, maxWidth: 360 }}>
              <span>🔍</span>
              <input placeholder="Admin, action, détails, adresse IP…" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <select className="nd-input nd-select" style={{ width: 150 }} value={resultat} aria-label="Résultat"
              onChange={e => setResultat(e.target.value)}>
              <option value="">Tous résultats</option>
              <option value="OK">Réussis</option>
              <option value="ECHEC">Refusés / erreurs</option>
            </select>
          </div>
        </div>
        {barreTri}

        {erreur && <div className="nd-alert nd-alert-danger" style={{ margin: 16 }}>⚠ {erreur}</div>}
        <div className="nd-table-wrap">
          <table className="nd-table">
            <thead>
              <tr><th>Date / heure</th><th>Admin</th><th>Action</th><th>Détails</th><th>Appareil</th><th>Adresse IP</th><th>Résultat</th></tr>
            </thead>
            <tbody>
              {chargement ? <LoadingRow cols={7} /> : !visibles.length ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: 30, color: 'var(--nd-text-dim)' }}>
                  {logs.length === 0 ? 'Aucune entrée sur cette durée.' : 'Aucun résultat pour ces filtres.'}
                </td></tr>
              ) : visibles.map(l => (
                <tr key={l.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <div style={{ fontSize: 12, fontWeight: 500 }}>{fmtDate(l.quand)}</div>
                    <div style={{ fontSize: 11, color: 'var(--nd-text-dim)' }}>{l.quand ? new Date(l.quand).toLocaleTimeString('fr-FR') : '—'}</div>
                  </td>
                  <td>
                    <div style={{ fontSize: 13, fontWeight: 500 }}>{l.adminNom || l.adminEmail || '—'}</div>
                    <div style={{ fontSize: 11, color: 'var(--nd-text-dim)' }}>
                      {l.adminNom ? l.adminEmail : (l.adminEmail ? 'compte inconnu ou non admin' : '')}{l.role ? ` · ${ROLE_MAP[l.role]?.label || l.role}` : ''}
                    </div>
                  </td>
                  <td><span style={{ color: couleurAction(l.action), fontWeight: 600, fontSize: 12 }}>{libelleAction(l.action)}</span></td>
                  <td style={{ maxWidth: 360 }}><small style={{ color: 'var(--nd-text-muted)', wordBreak: 'break-word' }}>{l.details || '—'}</small></td>
                  <td><small title={l.appareil || ''}>{appareilLisible(l.appareil)}</small></td>
                  <td><small style={{ fontFamily: 'monospace' }}>{l.ip || '—'}</small></td>
                  <td>
                    {l.statut == null || l.statut < 400
                      ? <span style={{ color: 'var(--nd-green)', fontWeight: 600, fontSize: 12 }}>✓ {l.statut || 'OK'}</span>
                      : <span style={{ color: 'var(--nd-primary)', fontWeight: 600, fontSize: 12 }}>✕ {l.statut}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {barrePages}
      </div>
    </div>
  );
}

// ─── RAPPORTS & ANALYSES ──────────────────────────────────────────────────
// Calqué fidèlement sur rapport.png
const MOIS = ['Jan','Fév','Mar','Avr','Mai','Jun','Jul','Aoû','Sep','Oct','Nov','Déc'];

export function Rapports() {
  const [activeTab, setActiveTab] = useState('cotisations');
  const [annee, setAnnee] = useState('2026');

  // Données mock — à remplacer par appels API
  const stats = { cotisations:82, pensions:0, adherents:82, demissions:0 };
  const mensuel = [0,0,82,0,0,0,0,0,0,0,0,0];
  const montants = [0,0,1720000,0,0,0,0,0,0,0,0,0];
  const maxMensuel = Math.max(...mensuel, 1);

  const TABS = [
    { id:'cotisations', label:'Cotisations' },
    { id:'pensions',    label:'Pensions' },
    { id:'adhesions',   label:'Adhésions' },
    { id:'analyses',    label:'Analyses & Ratios' },
    { id:'annuel',      label:'Rapport Annuel' },
    { id:'adhoc',       label:'Rapport Ad Hoc' },
  ];

  return (
    <div className="fade-in">
      {/* Header — exactement comme rapport.png */}
      <div style={{display:'flex',alignItems:'flex-start',justifyContent:'space-between',marginBottom:20,flexWrap:'wrap',gap:12}}>
        <div style={{display:'flex',alignItems:'center',gap:12}}>
          <div style={{width:42,height:42,borderRadius:10,background:'rgba(34,197,94,.12)',display:'flex',alignItems:'center',justifyContent:'center',fontSize:22}}>📊</div>
          <div>
            <h2 style={{fontFamily:'var(--nd-font-display)',fontWeight:700,fontSize:18}}>Rapports &amp; Analyses</h2>
            <p style={{fontSize:12,color:'var(--nd-text-muted)',marginTop:2}}>Rapports standard, analyses et rapports personnalisés</p>
          </div>
        </div>
        <div style={{display:'flex',alignItems:'center',gap:10}}>
          <span style={{fontSize:13,color:'var(--nd-text-muted)'}}>Annee :</span>
          <select className="nd-input nd-select" style={{width:90}} value={annee} onChange={e=>setAnnee(e.target.value)}>
            <option>2026</option><option>2025</option><option>2024</option>
          </select>
          <button className="nd-btn nd-btn-outline">↺ Rafraîchir</button>
        </div>
      </div>

      {/* Onglets — style de rapport.png (ligne verte soulignée) */}
      <div style={{display:'flex',borderBottom:'1px solid var(--nd-border)',marginBottom:22,gap:0}}>
        {TABS.map(t => (
          <button key={t.id} onClick={()=>setActiveTab(t.id)} style={{
            padding:'10px 18px', border:'none', background:'none',
            color: activeTab===t.id ? 'var(--nd-teal)' : 'var(--nd-text-muted)',
            fontWeight: activeTab===t.id ? 600 : 400,
            fontSize:13, cursor:'pointer',
            borderBottom: activeTab===t.id ? '2px solid var(--nd-teal)' : '2px solid transparent',
            fontFamily:'var(--nd-font)', transition:'.15s', whiteSpace:'nowrap'
          }}>{t.label}</button>
        ))}
      </div>

      {/* Résumé rapide — "Cotisations: 82 · Pensions: 0 · Adherents: 82 · Demissions: 0" */}
      <div style={{fontSize:13,color:'var(--nd-text-muted)',marginBottom:20,display:'flex',gap:16,flexWrap:'wrap'}}>
        <span>Cotisations: <strong style={{color:'var(--nd-text)'}}>{stats.cotisations}</strong></span>
        <span style={{color:'var(--nd-border)'}}>•</span>
        <span>Pensions: <strong style={{color:'var(--nd-text)'}}>{stats.pensions}</strong></span>
        <span style={{color:'var(--nd-border)'}}>•</span>
        <span>Adherents: <strong style={{color:'var(--nd-text)'}}>{stats.adherents}</strong></span>
        <span style={{color:'var(--nd-border)'}}>•</span>
        <span>Demissions: <strong style={{color:'var(--nd-text)'}}>{stats.demissions}</strong></span>
      </div>

      {/* ── COTISATIONS ── */}
      {activeTab === 'cotisations' && (
        <>
          {/* Titre + boutons Imprimer/Exporter — rapport.png */}
          <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:18,flexWrap:'wrap',gap:10}}>
            <h3 style={{fontFamily:'var(--nd-font-display)',fontWeight:700,fontSize:15}}>
              Rapport mensuel des cotisations - {annee}
            </h3>
            <div style={{display:'flex',gap:10}}>
              <button className="nd-btn nd-btn-outline">🖨 Imprimer</button>
              <button className="nd-btn nd-btn-primary" style={{background:'var(--nd-teal)',borderColor:'var(--nd-teal)'}}>⬇ Exporter</button>
            </div>
          </div>

          {/* 4 stat cards — rapport.png */}
          <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:16,marginBottom:24}}>
            {[
              { icon:'$', val:'1 720 000 F CFA', label:'Total des cotisations', color:'var(--nd-teal)' },
              { icon:'💳', val:'82', label:'Nombre de cotisations', color:'var(--nd-blue)' },
              { icon:'📈', val:'100.0%', label:'Taux de collecte', color:'var(--nd-amber)' },
              { icon:'👥', val:'0', label:'En attente de paiement', color:'var(--nd-text-muted)' },
            ].map((s,i) => (
              <div key={i} style={{
                background:'var(--nd-surface)',border:'1px solid var(--nd-border)',
                borderRadius:12,padding:'20px 22px'
              }}>
                <div style={{fontSize:22,marginBottom:10,color:s.color}}>{s.icon}</div>
                <div style={{fontSize:24,fontWeight:800,fontFamily:'var(--nd-font-display)',marginBottom:4}}>{s.val}</div>
                <div style={{fontSize:12,color:'var(--nd-text-muted)'}}>{s.label}</div>
              </div>
            ))}
          </div>

          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:20}}>
            {/* Evolution mensuelle — rapport.png */}
            <div className="nd-card">
              <div className="nd-card-header"><span className="nd-card-title">Evolution mensuelle</span></div>
              <div className="nd-card-body">
                {MOIS.map((m,i) => (
                  <div key={m} style={{display:'flex',alignItems:'center',gap:10,marginBottom:10}}>
                    <span style={{fontSize:12,color:'var(--nd-text-muted)',width:28,flexShrink:0}}>{m}</span>
                    <div style={{flex:1,height:10,background:'var(--nd-surface2)',borderRadius:5,overflow:'hidden',position:'relative'}}>
                      <div style={{
                        width:`${(mensuel[i]/maxMensuel)*100}%`,
                        height:'100%',background:'var(--nd-teal)',
                        borderRadius:5,transition:'width 1s ease',
                        display:'flex',alignItems:'center',paddingLeft:6
                      }}>
                        {mensuel[i]>0 && (
                          <span style={{fontSize:10,color:'#fff',fontWeight:600,whiteSpace:'nowrap'}}>
                            {(montants[i]/1000).toFixed(0)}k F CFA
                          </span>
                        )}
                      </div>
                    </div>
                    <span style={{fontSize:12,color:'var(--nd-text-muted)',width:20,textAlign:'right'}}>{mensuel[i]}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Répartition par catégorie — rapport.png */}
            <div className="nd-card">
              <div className="nd-card-header"><span className="nd-card-title">Repartition par categorie</span></div>
              <div className="nd-card-body">
                {[
                  { nom:'Non défini', pct:100, montant:'1 720 000 F CFA', count:82, color:'var(--nd-teal)' },
                  { nom:'VOITURE_COURSE', pct:0, montant:'0 F CFA', count:0, color:'var(--nd-blue)' },
                  { nom:'MOTO_2_ROUES',   pct:0, montant:'0 F CFA', count:0, color:'var(--nd-amber)' },
                  { nom:'CAMION',         pct:0, montant:'0 F CFA', count:0, color:'var(--nd-purple)' },
                ].map((c,i) => (
                  <div key={i} style={{marginBottom:16}}>
                    <div style={{display:'flex',justifyContent:'space-between',marginBottom:5}}>
                      <span style={{fontSize:13,fontWeight:500}}>{c.nom}</span>
                      <span style={{fontSize:13,fontWeight:700,color:c.color}}>{c.pct.toFixed(1)}%</span>
                    </div>
                    <div style={{height:6,background:'var(--nd-surface2)',borderRadius:3,overflow:'hidden',marginBottom:4}}>
                      <div style={{width:`${c.pct}%`,height:'100%',background:c.color,borderRadius:3}}/>
                    </div>
                    <div style={{fontSize:11,color:'var(--nd-text-dim)'}}>{c.montant} – {c.count} cotisations</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {/* ── PENSIONS ── */}
      {activeTab === 'pensions' && (
        <div className="nd-card"><div className="nd-card-body" style={{textAlign:'center',padding:'50px 20px',color:'var(--nd-text-dim)'}}>
          📭 Aucune pension active pour cette période
        </div></div>
      )}

      {/* ── ADHÉSIONS ── */}
      {activeTab === 'adhesions' && (
        <>
          <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:16,marginBottom:20}}>
            {[
              {val:'82',label:'Total adhérents',color:'var(--nd-blue)'},
              {val:'82',label:'Actifs',color:'var(--nd-green)'},
              {val:'0', label:'Retraités',color:'var(--nd-amber)'},
              {val:'100%',label:"Taux d'activité",color:'var(--nd-teal)'},
            ].map((s,i)=>(
              <div key={i} style={{background:'var(--nd-surface)',border:'1px solid var(--nd-border)',borderRadius:12,padding:'18px 20px',borderTop:`3px solid ${s.color}`}}>
                <div style={{fontSize:22,fontWeight:800,fontFamily:'var(--nd-font-display)',color:s.color,marginBottom:4}}>{s.val}</div>
                <div style={{fontSize:12,color:'var(--nd-text-muted)'}}>{s.label}</div>
              </div>
            ))}
          </div>
          <div className="nd-card"><div className="nd-card-body" style={{padding:'40px 20px',textAlign:'center',color:'var(--nd-text-dim)'}}>
            82 adhérents enregistrés en mars {annee}
          </div></div>
        </>
      )}

      {/* ── ANALYSES & RATIOS ── */}
      {activeTab === 'analyses' && (
        <div className="nd-card"><div className="nd-card-body">
          <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:14,marginBottom:20}}>
            {[
              {label:'Ratio Actifs/Retraités',val:'0.00',color:'var(--nd-primary)'},
              {label:'Ratio Cotisations/Pensions',val:'0.00',color:'var(--nd-amber)'},
              {label:'Âge moyen départ',val:'—',color:'var(--nd-cyan)'},
              {label:'Taux de couverture',val:'0.0%',color:'var(--nd-green)'},
            ].map((s,i)=>(
              <div key={i} style={{background:'var(--nd-surface2)',borderRadius:10,padding:'14px 16px',textAlign:'center'}}>
                <div style={{fontSize:22,fontWeight:800,fontFamily:'var(--nd-font-display)',color:s.color}}>{s.val}</div>
                <div style={{fontSize:11,color:'var(--nd-text-muted)',marginTop:4}}>{s.label}</div>
              </div>
            ))}
          </div>
          <p style={{fontSize:13,color:'var(--nd-text-muted)',lineHeight:1.7}}>
            Les indicateurs actuariels seront disponibles dès l'enregistrement de premiers retraités dans le système.
          </p>
        </div></div>
      )}

      {/* ── RAPPORT ANNUEL ── */}
      {activeTab === 'annuel' && (
        <>
          <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:16,marginBottom:20}}>
            {[
              {val:'1 720 000 F',label:`Total cotisations ${annee}`,color:'var(--nd-teal)'},
              {val:'0 F',label:`Total pensions ${annee}`,color:'var(--nd-purple)'},
              {val:'82',label:`Adhérents ${annee}`,color:'var(--nd-blue)'},
              {val:'+82',label:'Nouvelles adhésions',color:'var(--nd-green)'},
            ].map((s,i)=>(
              <div key={i} style={{background:'var(--nd-surface)',border:'1px solid var(--nd-border)',borderRadius:12,padding:'18px 20px',borderTop:`3px solid ${s.color}`}}>
                <div style={{fontSize:20,fontWeight:800,fontFamily:'var(--nd-font-display)',color:s.color,marginBottom:4}}>{s.val}</div>
                <div style={{fontSize:12,color:'var(--nd-text-muted)'}}>{s.label}</div>
              </div>
            ))}
          </div>
          <div className="nd-card">
            <div className="nd-card-header">
              <span className="nd-card-title">Rapport Annuel {annee}</span>
              <button className="nd-btn nd-btn-primary nd-btn-sm" style={{background:'var(--nd-teal)',borderColor:'var(--nd-teal)'}}>⬇ Télécharger PDF</button>
            </div>
            <div className="nd-card-body" style={{color:'var(--nd-text-muted)',fontSize:13,lineHeight:1.8}}>
              Ce rapport consolidé présente l'ensemble des activités du système pour l'année {annee}.
              Les données sont mises à jour en temps réel à partir des modules Cotisations, Pensions et Adhésions.
            </div>
          </div>
        </>
      )}

      {/* ── AD HOC ── */}
      {activeTab === 'adhoc' && (
        <div className="nd-card"><div className="nd-card-body" style={{textAlign:'center',padding:'50px 20px',color:'var(--nd-text-dim)'}}>
          🔧 Rapport personnalisé — Fonctionnalité à venir
        </div></div>
      )}
    </div>
  );
}

// ─── AIDE & SUPPORT ──────────────────────────────────────────────────
// Calqué fidèlement sur aide.png
const FAQ_ITEMS = [
  { q:'Comment modifier mon mot de passe ?', a:"Paramètres > Sécurité > Changer le mot de passe. Au moins 8 caractères, une majuscule, un chiffre et un caractère spécial." },
  { q:'Comment ajouter un nouveau chauffeur ?', a:"Section Chauffeurs > + Nouveau Chauffeur. Remplissez le formulaire (prénom, nom, téléphone, type de service, numéro de permis)." },
  { q:'Comment exporter les données ?', a:"Bouton \"Exporter\" en haut à droite de la page Rapports. Les données peuvent être exportées en CSV ou PDF." },
  { q:'Comment gérer les notifications ?', a:"Onglet Notifications > saisir l'ID utilisateur et le type (Client/Chauffeur/Admin) > Charger." },
  { q:'Quels sont les rôles disponibles ?', a:"9 rôles : SUPER_ADMIN, ADMIN, ADMIN1, ADMIN2, MODERATEUR, et ceux du modèle économique : FINANCE (recharges, ajustements, litiges ; ne change pas les règles), SUPPORT (clients, chauffeurs, réclamations ; ne supprime rien), MARKETING (publicités, notifications, rapports ; ne supprime rien) et AUDITEUR (tout en lecture seule)." },
  { q:"Comment configurer l'URL du backend ?", a:"Paramètres > Connexion Backend > entrer l'URL Spring Boot (ex: http://localhost:8080) > Sauvegarder." },
];

function FaqAccordion({ q, a }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{border:'1px solid var(--nd-border)',borderRadius:10,marginBottom:8,overflow:'hidden'}}>
      <div onClick={()=>setOpen(!open)} style={{
        display:'flex',alignItems:'center',justifyContent:'space-between',
        padding:'12px 16px',cursor:'pointer',fontWeight:500,fontSize:13,
        background:open?'var(--nd-surface2)':'transparent',transition:'.15s'
      }}>
        <span>{q}</span>
        <span style={{color:'var(--nd-text-dim)',fontSize:11,transform:open?'rotate(180deg)':'rotate(0deg)',transition:'transform .3s'}}>▼</span>
      </div>
      {open && <div style={{padding:'0 16px 14px',fontSize:13,color:'var(--nd-text-muted)',lineHeight:1.7}}>{a}</div>}
    </div>
  );
}

export function Aide() {
  const [activeTab, setActiveTab] = useState('recherche');
  const [searchQuery, setSearchQuery] = useState('');

  return (
    <div className="fade-in">
      {/* Header — comme aide.png */}
      <div style={{display:'flex',alignItems:'center',gap:12,marginBottom:22}}>
        <div style={{width:42,height:42,borderRadius:10,background:'rgba(42,157,143,.15)',display:'flex',alignItems:'center',justifyContent:'center',fontSize:22}}>❓</div>
        <div>
          <h2 style={{fontFamily:'var(--nd-font-display)',fontWeight:700,fontSize:18}}>Centre d'aide et Support</h2>
          <p style={{fontSize:12,color:'var(--nd-text-muted)',marginTop:2}}>Documents, FAQ, guides et assistance</p>
        </div>
      </div>

      {/* Tabs — style aide.png */}
      <div style={{display:'flex',borderBottom:'1px solid var(--nd-border)',marginBottom:22}}>
        {[
          {id:'recherche',label:'🔍 Recherche'},
          {id:'faq',label:'💬 FAQ'},
          {id:'guide',label:'📖 Guide d\'utilisation'},
        ].map(t=>(
          <button key={t.id} onClick={()=>setActiveTab(t.id)} style={{
            padding:'10px 18px',border:'none',background:'none',
            color:activeTab===t.id?'var(--nd-teal)':'var(--nd-text-muted)',
            fontWeight:activeTab===t.id?600:400,fontSize:13,cursor:'pointer',
            borderBottom:activeTab===t.id?'2px solid var(--nd-teal)':'2px solid transparent',
            fontFamily:'var(--nd-font)',transition:'.15s'
          }}>{t.label}</button>
        ))}
      </div>

      {/* ── RECHERCHE ── */}
      {activeTab === 'recherche' && (
        <>
          {/* Bannière verte — aide.png */}
          <div style={{
            background:'var(--nd-teal)',borderRadius:12,
            padding:'30px 32px',marginBottom:22,
            position:'relative',overflow:'hidden'
          }}>
            <div style={{position:'absolute',right:20,top:'50%',transform:'translateY(-50%)',fontSize:80,opacity:.08}}>❓</div>
            <h3 style={{color:'#fff',fontSize:18,fontWeight:700,marginBottom:6}}>Rechercher dans le Centre d'Aide</h3>
            <p style={{color:'rgba(255,255,255,.8)',fontSize:13,marginBottom:16}}>
              Trouvez rapidement des réponses dans les FAQ, documents et questions de la communauté.
            </p>
            <div style={{
              display:'flex',alignItems:'center',gap:10,
              background:'rgba(255,255,255,.2)',borderRadius:8,
              padding:'10px 14px',border:'1px solid rgba(255,255,255,.3)'
            }}>
              <span style={{color:'rgba(255,255,255,.7)',fontSize:16}}>🔍</span>
              <input
                style={{background:'none',border:'none',outline:'none',color:'#fff',fontSize:13,flex:1,fontFamily:'var(--nd-font)'}}
                placeholder="Tapez votre recherche (min. 2 caractères)..."
                value={searchQuery} onChange={e=>setSearchQuery(e.target.value)}
              />
            </div>
          </div>

          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:20}}>
            {/* Recherches populaires — aide.png */}
            <div className="nd-card">
              <div className="nd-card-header"><span className="nd-card-title" style={{color:'var(--nd-teal)'}}>⏱ Recherches populaires</span></div>
              <div className="nd-card-body">
                <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
                  {['pension','cotisation','retraite','avance','mot de passe','simulation','beneficiaire','assurance','paiement','compte'].map(t=>(
                    <span key={t} onClick={()=>setSearchQuery(t)} style={{
                      background:'var(--nd-surface2)',border:'1px solid var(--nd-border)',
                      borderRadius:20,padding:'5px 12px',fontSize:12,
                      color:'var(--nd-text-muted)',cursor:'pointer',transition:'.15s'
                    }}
                    onMouseEnter={e=>e.currentTarget.style.color='var(--nd-teal)'}
                    onMouseLeave={e=>e.currentTarget.style.color='var(--nd-text-muted)'}
                    >{t}</span>
                  ))}
                </div>
              </div>
            </div>

            {/* Par catégorie — aide.png (grille 2 col colorée) */}
            <div className="nd-card">
              <div className="nd-card-header"><span className="nd-card-title" style={{color:'var(--nd-teal)'}}>🏷 Par catégorie</span></div>
              <div className="nd-card-body" style={{padding:'8px 12px'}}>
                <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:6}}>
                  {[
                    {label:'Cotisations',   color:'var(--nd-teal)',   bg:'rgba(42,157,143,.1)'},
                    {label:'Pensions',       color:'var(--nd-blue)',   bg:'rgba(59,130,246,.1)'},
                    {label:'Adhesions',      color:'var(--nd-amber)',  bg:'rgba(245,158,11,.1)'},
                    {label:'Portail',        color:'var(--nd-teal)',   bg:'rgba(42,157,143,.1)'},
                    {label:'Investissements',color:'var(--nd-green)',  bg:'rgba(34,197,94,.1)'},
                    {label:'Assurances',     color:'var(--nd-primary)',bg:'rgba(230,57,70,.1)'},
                    {label:'Reglementation', color:'var(--nd-teal)',   bg:'transparent'},
                    {label:'General',        color:'var(--nd-text-muted)',bg:'transparent'},
                  ].map(c=>(
                    <div key={c.label} style={{
                      padding:'10px 14px',borderRadius:8,cursor:'pointer',
                      background:c.bg,transition:'.15s'
                    }}>
                      <span style={{fontSize:13,fontWeight:600,color:c.color}}>{c.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Contact support */}
          <div className="nd-card" style={{marginTop:18}}>
            <div className="nd-card-header"><span className="nd-card-title">Contacter le Support</span></div>
            <div className="nd-card-body">
              <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:14}}>
                {[
                  {icon:'📧',titre:'Email Support',val:'contact@nudemm.sn',sub:'Réponse sous 24h'},
                  {icon:'📱',titre:'Téléphone',val:'+221 33 800 00 00',sub:'Lun-Ven 8h-18h'},
                  {icon:'💬',titre:'Chat en Direct',val:'Disponible',sub:'Temps de réponse: 5 min'},
                ].map(c=>(
                  <div key={c.titre} style={{background:'var(--nd-surface2)',borderRadius:10,padding:'16px',textAlign:'center',border:'1px solid var(--nd-border)'}}>
                    <div style={{fontSize:26,marginBottom:8}}>{c.icon}</div>
                    <div style={{fontWeight:600,fontSize:13}}>{c.titre}</div>
                    <div style={{fontSize:12,color:'var(--nd-teal)',margin:'4px 0'}}>{c.val}</div>
                    <div style={{fontSize:11,color:'var(--nd-text-dim)'}}>{c.sub}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {/* ── FAQ ── */}
      {activeTab === 'faq' && (
        <>
          <div className="nd-search-box" style={{marginBottom:18}}>
            <span>🔍</span><input placeholder="Rechercher dans les FAQ..."/>
          </div>
          {FAQ_ITEMS.map((item,i)=><FaqAccordion key={i} q={item.q} a={item.a}/>)}
        </>
      )}

      {/* ── GUIDE ── */}
      {activeTab === 'guide' && (
        <div className="nd-card">
          <div className="nd-card-header"><span className="nd-card-title">Guide d'utilisation Nu-Demm Admin v3</span></div>
          <div className="nd-card-body">
            {[
              {icon:'🏠',titre:'Tableau de bord',desc:"Vue d'ensemble avec statistiques en temps réel, dernières commandes, activité récente et indicateurs clés."},
              {icon:'🏍',titre:'Gestion des Chauffeurs',desc:"Créer, modifier et supprimer des chauffeurs. Gérer leurs types de services, permis et coordonnées."},
              {icon:'👤',titre:'Gestion des Clients',desc:"Administrer la base clients avec leurs coordonnées et historique de commandes."},
              {icon:'🛒',titre:'Gestion des Commandes',desc:"Suivre toutes les commandes avec mise à jour des statuts en temps réel via l'API."},
              {icon:'🚚',titre:'Livraisons',desc:"Suivi des livraisons avec détails des colis, adresses de départ/destination et statuts."},
              {icon:'📊',titre:'Rapports & Analyses',desc:"Générer des rapports mensuels, analyser les tendances et exporter les données en CSV/PDF."},
              {icon:'📋',titre:"Journal d'Audit",desc:"Traçabilité complète de toutes les actions admin: CREATE, UPDATE, DELETE, LOGIN."},
              {icon:'⚙',titre:'Paramètres',desc:"Configurer les paramètres système (Général/Sécurité) et l'URL de connexion backend."},
            ].map((g,i)=>(
              <div key={i} style={{display:'flex',gap:14,padding:'12px 0',borderBottom:i<7?'1px solid var(--nd-border)':'none'}}>
                <span style={{fontSize:22,flexShrink:0}}>{g.icon}</span>
                <div>
                  <div style={{fontWeight:600,marginBottom:2,fontSize:13}}>{g.titre}</div>
                  <div style={{fontSize:12,color:'var(--nd-text-muted)'}}>{g.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// Paramètres : voir pages/Parametres.jsx (réglages réels du serveur)
