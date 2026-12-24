import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mail, Lock, Eye, EyeOff, ShieldCheck, Zap, Activity, MapPinned, Bell, Smartphone } from 'lucide-react';
import { apiAuth, setBaseUrl, getBaseUrl } from '../services/api';
import { useAuth, useToast } from '../context/AppContext';

/** Éclair en zigzag (mêmes formes que dans les apps mobiles) */
const ECLAIR_1 = 'M330 -10 L318 38 L338 44 L300 112 L322 118 L276 196 L292 150 L272 146 L300 92 L280 86 Z';
const ECLAIR_2 = 'M392 30 L384 62 L396 66 L372 112 L384 82 L374 78 Z';

/** Panneau décoratif : dégradé violet, halo, éclairs qui flashent, route et voiture jaune */
/** Message laissé par la session précédente (voir Auth.logout) : lu une seule fois */
const FINS_SESSION = {
  expiree: 'Votre session a expiré. Reconnectez-vous pour continuer.',
  fermee: 'Votre session a été fermée par un administrateur. Reconnectez-vous.',
};
const lireFinSession = () => FINS_SESSION[sessionStorage.getItem('nd2_fin_session')] || '';

function PanneauOrage() {
  return (
    <div className="lg-orage" aria-hidden="true">
      <div className="lg-flash" />
      <svg className="lg-eclairs" viewBox="0 0 400 300" preserveAspectRatio="xMaxYMin meet">
        <defs>
          <filter id="lg-lueur" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="4" result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        <path d={ECLAIR_1} className="lg-eclair" filter="url(#lg-lueur)" />
        <path d={ECLAIR_2} className="lg-eclair lg-eclair-petit" filter="url(#lg-lueur)" />
      </svg>
      <svg className="lg-route" viewBox="0 0 400 60" preserveAspectRatio="none">
        <path id="lg-chemin" d="M-20 50 C 120 10, 250 70, 420 18" className="lg-chaussee" />
        <path d="M-20 50 C 120 10, 250 70, 420 18" className="lg-pointilles" />
      </svg>
      <div className="lg-voiture"><span /></div>
    </div>
  );
}

export default function LoginPage() {
  const [form, setForm] = useState({ email: '', password: '' });
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [finSession] = useState(lireFinSession);
  useEffect(() => { sessionStorage.removeItem('nd2_fin_session'); }, []);
  const [voir, setVoir] = useState(false);
  const [showBase, setShowBase] = useState(false);
  const [baseUrl, setBaseUrlState] = useState(getBaseUrl());
  const { login } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  // Double vérification : { jeton, telephone, delai } après le bon mot de passe
  const [etapeCode, setEtapeCode] = useState(null);
  const [code, setCode] = useState('');
  const [attente, setAttente] = useState(0);
  useEffect(() => {
    if (attente <= 0) return undefined;
    const id = setTimeout(() => setAttente(a => a - 1), 1000);
    return () => clearTimeout(id);
  }, [attente]);

  const entrer = res => {
    const token = res.token || res.accessToken || res.jwt;
    const user = res.user || res.admin || { email: form.email, role: res.role || 'ADMIN', name: res.name || form.email,
      // Entreprise de transport (SaaS) : son nom s'affiche dans l'en-tête
      ...(res.flotteId ? { flotteId: res.flotteId, flotteNom: res.flotteNom } : {}) };
    if (!token) throw new Error('Token non reçu du serveur');
    login(token, user);
    toast('Connexion réussie ! Bienvenue 👋', 'success');
    nav(user.role === 'GESTIONNAIRE_FLOTTE' ? '/mon-entreprise' : '/');
  };

  const submit = async e => {
    e.preventDefault();
    setErr(''); setLoading(true);
    try {
      const res = await apiAuth.login(form);
      if (!res) throw new Error('Pas de réponse du serveur. Réessayez (le serveur Render peut mettre ~1 min à démarrer).');
      if (res.etape === 'CODE') {
        setEtapeCode({ jeton: res.jeton, telephone: res.telephone });
        setCode(''); setAttente(res.delaiSecondes || 60);
        return;
      }
      entrer(res);
    } catch (e) {
      setErr(e.message);
      toast(e.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const validerCode = async e => {
    e.preventDefault();
    setErr(''); setLoading(true);
    try {
      const res = await apiAuth.code({ jeton: etapeCode.jeton, code });
      if (!res) throw new Error('Pas de réponse du serveur.');
      entrer(res);
    } catch (e) {
      setErr(e.message);
      if (/reconnectez-vous/i.test(e.message)) { setEtapeCode(null); setForm(f => ({ ...f, password: '' })); }
    } finally {
      setLoading(false);
    }
  };

  const renvoyer = async () => {
    setErr('');
    try {
      const res = await apiAuth.renvoyer(etapeCode.jeton);
      if (res?.jeton) setEtapeCode({ jeton: res.jeton, telephone: res.telephone });
      setAttente(res?.delaiSecondes || 60);
      toast('Nouveau code envoyé', 'success');
    } catch (e) {
      setErr(e.message);
    }
  };

  const saveBase = () => {
    setBaseUrl(baseUrl);
    toast('URL backend sauvegardée', 'success');
  };

  return (
    <div className="lg-ecran">
      {/* En-tête / panneau gauche */}
      <section className="lg-entete">
        <PanneauOrage />
        <div className="lg-entete-contenu">
          <div className="lg-marque">
            <div className="lg-logo"><img src="/logo.png" alt="Ñu Demm" /></div>
            <div className="lg-marque-nom">Ñu Demm <small>Admin</small></div>
          </div>
          <h1 className="lg-bienvenue">Bienvenue</h1>
          <p className="lg-slogan">Pilotez courses, livraisons et chauffeurs partout au Sénégal.</p>
        </div>
      </section>

      {/* Carte blanche */}
      <section className="lg-carte">
        <svg className="lg-carte-eclairs" viewBox="0 0 400 600" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <path d="M352 -10 L338 60 L360 66 L318 150 L342 156 L290 258" />
          <path d="M28 220 L44 280 L24 286 L62 360 L40 364 L96 446" />
          <path d="M388 360 L372 420 L392 426 L356 500 L376 506 L334 590" />
        </svg>

        <div className="lg-carte-contenu">
          <div className="lg-badge">
            <span className="lg-badge-icone"><ShieldCheck size={15} /></span>
            ESPACE ADMIN
            <Zap size={16} className="lg-badge-eclair" />
          </div>
          <h2 className="lg-titre">{etapeCode ? 'Code de vérification' : 'Connectez-vous'}</h2>
          <div className="lg-trait" />
          <p className="lg-texte">
            {etapeCode ? `Un code à 6 chiffres a été envoyé par SMS au ${etapeCode.telephone}.`
              : 'Entrez votre email et votre mot de passe administrateur'}
          </p>

          {etapeCode ? (
            <form onSubmit={validerCode} className="lg-form">
              <label className="lg-champ">
                <span className="lg-champ-label">Code reçu par SMS</span>
                <span className="lg-champ-boite">
                  <Smartphone size={18} />
                  <input inputMode="numeric" autoComplete="one-time-code" required autoFocus maxLength={6}
                    placeholder="••••••" aria-label="Code reçu par SMS" style={{ letterSpacing: 6, fontSize: 18 }}
                    value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
                </span>
              </label>
              {err && (
                <div className="nd-alert nd-alert-danger">
                  <span>⚠</span> {err}
                </div>
              )}
              <button type="submit" className="lg-bouton" disabled={loading || code.length !== 6}>
                {loading ? <><div className="nd-spinner-sm" /> Vérification...</> : 'Valider'}
              </button>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 13 }}>
                <button type="button" className="lg-backend-lien" onClick={() => { setEtapeCode(null); setErr(''); setForm(f => ({ ...f, password: '' })); }}>
                  ← Retour
                </button>
                <button type="button" className="lg-backend-lien" disabled={attente > 0} onClick={renvoyer}>
                  {attente > 0 ? `Renvoyer le code (${attente} s)` : 'Renvoyer le code'}
                </button>
              </div>
            </form>
          ) : (
          <form onSubmit={submit} className="lg-form">
            <label className="lg-champ">
              <span className="lg-champ-label">Email administrateur</span>
              <span className="lg-champ-boite">
                <Mail size={18} />
                <input type="email" required placeholder="admin@nudemm.com" autoComplete="username"
                  value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />
              </span>
            </label>
            <label className="lg-champ">
              <span className="lg-champ-label">Mot de passe</span>
              <span className="lg-champ-boite">
                <Lock size={18} />
                <input type={voir ? 'text' : 'password'} required placeholder="••••••••" autoComplete="current-password"
                  value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} />
                <button type="button" className="lg-oeil" onClick={() => setVoir(v => !v)}
                  aria-label={voir ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}>
                  {voir ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </span>
            </label>

            {finSession && !err && (
              <div className="nd-alert nd-alert-warn" role="status">
                <span>🔒</span> {finSession}
              </div>
            )}
            {err && (
              <div className="nd-alert nd-alert-danger">
                <span>⚠</span> {err}
              </div>
            )}

            <button type="submit" className="lg-bouton" disabled={loading}>
              {loading ? <><div className="nd-spinner-sm" /> Connexion...</> : 'Se connecter'}
            </button>
          </form>
          )}

          <div className="lg-atouts">
            <div><span><Activity size={18} /></span>Supervision en direct</div>
            <div><span><MapPinned size={18} /></span>14 régions</div>
            <div><span><Bell size={18} /></span>Notifications</div>
          </div>

          {/* Backend config */}
          <div className="lg-backend">
            <button type="button" onClick={() => setShowBase(v => !v)} className="lg-backend-lien">
              ⚙ {showBase ? 'Masquer' : 'Configurer'} l'URL du backend
            </button>
            {showBase && (
              <div className="lg-backend-boite">
                <input type="text" className="nd-input" placeholder="http://localhost:8080"
                  value={baseUrl} onChange={e => setBaseUrlState(e.target.value)} style={{ flex: 1 }} />
                <button className="nd-btn nd-btn-outline nd-btn-sm" onClick={saveBase}>Sauver</button>
              </div>
            )}
          </div>

          <div className="lg-pied">100% Sénégalais - Ñu Demm by PndTech</div>
        </div>
      </section>
    </div>
  );
}
