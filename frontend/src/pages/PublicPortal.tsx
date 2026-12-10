import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Code2,
  Lightbulb,
  Target,
  Sparkles,
  MapPin,
  Search,
  Users,
} from 'lucide-react';
import './public.css';

type Activity = {
  id_activite: number;
  titre: string;
  type_activite: string;
  description?: string | null;
  date_debut: string;
  date_fin: string;
  heure_debut?: string | null;
  heure_fin?: string | null;
  lieu?: string | null;
  mode?: string | null;
  capacite: number;
  inscrits: number;
  places_restantes: number | null;
  statut: string;
};

type PublicRegistrationForm = {
  id_activite: string;
  nom: string;
  prenom: string;
  email: string;
  telephone: string;
  sexe: string;
  date_naissance: string;
  niveau_etude: string;
  profession: string;
  ville: string;
  region: string;
};

const EMPTY_FORM: PublicRegistrationForm = {
  id_activite: '', nom: '', prenom: '', email: '', telephone: '', sexe: '',
  date_naissance: '', niveau_etude: '', profession: '', ville: '', region: '',
};

function formatDate(value?: string | null): string {
  if (!value) return 'Date à confirmer';
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit', month: 'long', year: 'numeric',
  }).format(date);
}

function formatTime(value?: string | null): string {
  return value ? value.slice(0, 5) : '';
}

function formatPeriod(activity: Activity): string {
  if (activity.date_debut === activity.date_fin) return formatDate(activity.date_debut);
  return `${formatDate(activity.date_debut)} – ${formatDate(activity.date_fin)}`;
}

async function readJson(response: Response): Promise<unknown> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Réponse invalide du serveur (HTTP ${response.status}).`);
  }
  if (!response.ok) {
    const body = payload as { detail?: unknown; message?: unknown };
    const message = typeof body?.detail === 'string'
      ? body.detail
      : typeof body?.message === 'string'
        ? body.message
        : `Erreur HTTP ${response.status}.`;
    throw new Error(message);
  }
  return payload;
}

function extractActivities(payload: unknown): Activity[] {
  if (Array.isArray(payload)) return payload as Activity[];
  if (typeof payload === 'object' && payload !== null) {
    const body = payload as Record<string, unknown>;
    const rows = body.activites ?? body.activities ?? body.data ?? body.items;
    if (Array.isArray(rows)) return rows as Activity[];
  }
  throw new Error('Le serveur a renvoyé une liste d’activités invalide.');
}

function usePublicActivities() {
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      try {
        const response = await fetch('/public-api/activites', {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        const payload = await readJson(response);
        setActivities(extractActivities(payload));
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Impossible de charger les activités.');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  return { activities, loading, error };
}

function PublicHeader({ current }: { current: 'activities' | 'registration' }) {
  return (
    <header className="public-header">
      <a className="public-brand" href="/" aria-label="Youth Computing, accueil">
        <span className="public-brand-mark"><img src="/youth-computing-logo.png" alt="Logo Youth Computing" /></span>
        <span><strong>YOUTH COMPUTING</strong><small>Apprendre · Créer · Innover</small></span>
      </a>
      <nav className="public-nav" aria-label="Navigation principale">
        <a href="/">Accueil</a>
        <a className={current === 'activities' ? 'active' : ''} href="/public/activites">Activités</a>
        <a className={current === 'registration' ? 'active' : ''} href="/public/inscription">Inscription</a>
        <a href="/admin">Administration</a>
      </nav>
    </header>
  );
}

function ActivityCard({ activity }: { activity: Activity }) {
  const full = activity.places_restantes !== null && activity.places_restantes <= 0;
  return (
    <article className="public-activity-card">
      <div className="activity-card-topline">
        <span className="activity-type">{activity.type_activite || 'Activité'}</span>
        <span className={`activity-status ${full ? 'full' : ''}`}>
          {full ? 'Complet' : activity.statut === 'EN_COURS' ? 'En cours' : 'Inscriptions ouvertes'}
        </span>
      </div>
      <h3>{activity.titre}</h3>
      <p className="activity-description">
        {activity.description?.trim() || 'Retrouvez les informations pratiques de cette activité et inscrivez-vous en ligne.'}
      </p>
      <div className="activity-details">
        <span><CalendarDays size={16} />{formatPeriod(activity)}</span>
        {(activity.heure_debut || activity.heure_fin) && (
          <span><Clock3 size={16} />{[formatTime(activity.heure_debut), formatTime(activity.heure_fin)].filter(Boolean).join(' – ')}</span>
        )}
        {activity.lieu && <span><MapPin size={16} />{activity.lieu}</span>}
        <span><Users size={16} />{activity.places_restantes === null
          ? `${activity.inscrits} inscrit(s)`
          : `${activity.places_restantes} place(s) disponible(s)`}</span>
      </div>
      <a
        className={`public-primary-button ${full ? 'disabled' : ''}`}
        href={full ? undefined : `/public/inscription?activite=${activity.id_activite}`}
        aria-disabled={full}
        onClick={full ? (event) => event.preventDefault() : undefined}
      >
        {full ? 'Liste complète' : 'S’inscrire à cette activité'}
        {!full && <ArrowRight size={17} />}
      </a>
    </article>
  );
}

function HomePage() {
  const { activities, loading, error } = usePublicActivities();
  const recentActivities = activities.slice(0, 3);

  return (
    <>
      <PublicHeader current="activities" />
      <main className="yc-home">
        <section className="yc-home-hero">
          <div className="yc-home-hero-glow" aria-hidden="true" />
          <div className="yc-home-hero-copy">
            <span className="public-eyebrow">JEUNESSE · NUMÉRIQUE · INNOVATION</span>
            <h1>Le numérique ouvre<br /><em>de nouvelles possibilités.</em></h1>
            <p>Youth Computing encourage les jeunes à apprendre, à développer leurs compétences numériques et à transformer leurs idées en projets concrets.</p>
            <div className="yc-home-actions">
              <a className="public-primary-button" href="/public/activites">Découvrir les activités <ArrowRight size={17} /></a>
              <a className="yc-home-secondary" href="#presentation">Découvrir Youth Computing</a>
            </div>
            <div className="yc-home-proof"><span><Sparkles size={16} /> Apprendre</span><span><Code2 size={16} /> Créer</span><span><Lightbulb size={16} /> Innover</span></div>
          </div>
          <div className="yc-home-visual" aria-hidden="true">
            <div className="yc-home-ring ring-a" /><div className="yc-home-ring ring-b" />
            <div className="yc-home-logo-card"><img src="/youth-computing-logo.png" alt="" /></div>
            <span className="yc-float-tag tag-code">&lt;/&gt; Code</span><span className="yc-float-tag tag-idea">✦ Idées</span>
          </div>
        </section>

        <section className="yc-home-intro" id="presentation">
          <div className="yc-home-section-label">QUI SOMMES-NOUS ?</div>
          <h2>La jeunesse au cœur de la transformation numérique</h2>
          <p>Youth Computing est une initiative tournée vers la découverte, l’apprentissage et la pratique du numérique. La plateforme présente les activités, facilite les inscriptions et permet de suivre les actions menées.</p>
        </section>

        <section className="yc-home-pillars">
          <article className="yc-pillar-card"><span className="yc-pillar-icon"><Target size={23} /></span><span className="yc-home-section-label">NOTRE MISSION</span><h3>Rendre le numérique accessible</h3><p>Favoriser l’accès aux connaissances et aux compétences numériques à travers des activités d’apprentissage et de partage.</p></article>
          <article className="yc-pillar-card"><span className="yc-pillar-icon"><Lightbulb size={23} /></span><span className="yc-home-section-label">NOTRE VISION</span><h3>Une jeunesse créative et innovante</h3><p>Encourager les jeunes à devenir des acteurs capables d’imaginer et de réaliser des solutions utiles.</p></article>
          <article className="yc-pillar-card"><span className="yc-pillar-icon"><Code2 size={23} /></span><span className="yc-home-section-label">NOS OBJECTIFS</span><h3>Apprendre par la pratique</h3><p>Développer les compétences, stimuler la créativité et valoriser les initiatives autour des technologies.</p></article>
        </section>

        <section className="yc-home-areas">
          <div><span className="public-eyebrow">PASSER DE L’IDÉE À L’ACTION</span><h2>Explorer, expérimenter, progresser.</h2><p>Les activités Youth Computing sont l’occasion de découvrir des outils, de pratiquer et de partager des expériences.</p></div>
          <div className="yc-area-list"><div><Code2 size={20} /><span><strong>Initiation au numérique</strong><small>Découvrir les outils et les usages numériques</small></span></div><div><Lightbulb size={20} /><span><strong>Créativité et innovation</strong><small>Imaginer des idées et concevoir des projets</small></span></div><div><Users size={20} /><span><strong>Ateliers et partage</strong><small>Apprendre ensemble et échanger des connaissances</small></span></div></div>
        </section>

        <section className="yc-home-latest" id="activites-recentes">
          <div className="public-section-heading"><div><span className="public-eyebrow">À LA UNE</span><h2>Nos activités récentes</h2><p>Consultez les activités publiées et rejoignez celles qui vous intéressent.</p></div><a className="yc-text-link" href="/public/activites">Toutes les activités <ArrowRight size={16} /></a></div>
          {loading && <div className="public-message">Chargement des activités…</div>}
          {error && <div className="public-message">Les activités seront affichées dès que le service sera disponible. <a href="/public/activites">Consulter la page des activités</a></div>}
          {!loading && !error && recentActivities.length === 0 && <div className="public-empty"><CalendarDays size={28} /><h3>Les prochaines activités arrivent bientôt</h3><p>Revenez consulter cette page pour découvrir les nouvelles publications.</p></div>}
          {!loading && !error && recentActivities.length > 0 && <div className="public-activities-grid">{recentActivities.map((activity) => <ActivityCard key={activity.id_activite} activity={activity} />)}</div>}
        </section>
        <section className="yc-home-cta"><div><span className="public-eyebrow">REJOIGNEZ LE MOUVEMENT</span><h2>Votre prochaine idée peut commencer ici.</h2><p>Parcourez les activités et inscrivez-vous en quelques étapes.</p></div><a className="public-primary-button" href="/public/activites">Voir les activités <ArrowRight size={17} /></a></section>
      </main>
      <PublicFooter />
    </>
  );
}

function ActivitiesPage() {
  const { activities, loading, error } = usePublicActivities();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('TOUS');

  const types = useMemo(
    () => [...new Set(activities.map((activity) => activity.type_activite).filter(Boolean))].sort(),
    [activities],
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('fr');
    return activities.filter((activity) => {
      const matchesType = typeFilter === 'TOUS' || activity.type_activite === typeFilter;
      const haystack = `${activity.titre} ${activity.description ?? ''} ${activity.lieu ?? ''}`.toLocaleLowerCase('fr');
      return matchesType && (!query || haystack.includes(query));
    });
  }, [activities, search, typeFilter]);

  return (
    <>
      <PublicHeader current="activities" />
      <main>
        <section className="public-hero">
          <div className="public-hero-content">
            <span className="public-eyebrow">PLATEFORME YOUTH COMPUTING</span>
            <h1>Découvrez nos activités.<br /><em>Participez à l’innovation.</em></h1>
            <p>Explorez les ateliers, formations et événements proposés par Youth Computing, puis inscrivez-vous directement en ligne.</p>
            <a className="public-primary-button hero-button" href="#liste-activites">Voir les activités <ArrowRight size={17} /></a>
          </div>
          <div className="public-hero-orbit" aria-hidden="true">
            <div className="orbit orbit-one" /><div className="orbit orbit-two" />
            <div className="orbit-center">
              <img
                src="/youth-computing-logo.png"
                alt="Logo Youth Computing"
                className="orbit-logo"
              />
            </div>
            <span className="orbit-dot dot-one" /><span className="orbit-dot dot-two" /><span className="orbit-dot dot-three" />
          </div>
        </section>

        <section className="public-content-section" id="liste-activites">
          <div className="public-section-heading">
            <div><span className="public-eyebrow">PROGRAMME</span><h2>Activités ouvertes au public</h2>
              <p>Choisissez une activité pour consulter ses informations et accéder au formulaire correspondant.</p></div>
            <div className="public-activity-count"><strong>{activities.length}</strong><span>activité(s)<br />disponible(s)</span></div>
          </div>

          <div className="public-filters">
            <label className="public-search"><Search size={18} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher une activité, un lieu…" /></label>
            <select aria-label="Filtrer par type d’activité" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
              <option value="TOUS">Tous les types</option>
              {types.map((type) => <option key={type} value={type}>{type.replaceAll('_', ' ')}</option>)}
            </select>
          </div>

          {loading && <div className="public-message">Chargement des activités…</div>}
          {error && <div className="public-message public-error"><strong>Impossible d’afficher les activités.</strong><span>{error}</span><small>Vérifiez que le service FastAPI est démarré et que la route /public/activites est branchée.</small></div>}
          {!loading && !error && filtered.length === 0 && (
            <div className="public-empty"><CalendarDays size={30} /><h3>Aucune activité trouvée</h3><p>Modifiez votre recherche ou revenez consulter les prochaines publications.</p></div>
          )}
          {!loading && !error && filtered.length > 0 && (
            <div className="public-activities-grid">{filtered.map((activity) => <ActivityCard key={activity.id_activite} activity={activity} />)}</div>
          )}
        </section>
      </main>
      <PublicFooter />
    </>
  );
}

function PublicFooter() {
  return <footer className="public-footer"><a className="public-brand" href="/public/activites"><span className="public-brand-mark"><img src="/youth-computing-logo.png" alt="Logo Youth Computing" /></span><span><strong>YOUTH COMPUTING</strong><small>Plateforme de gestion et d’activités</small></span></a><span>© {new Date().getFullYear()} Youth Computing</span></footer>;
}

function RegistrationPage() {
  const { activities, loading: activitiesLoading, error: activitiesError } = usePublicActivities();
  const queryActivityId = new URLSearchParams(window.location.search).get('activite') ?? '';
  const [form, setForm] = useState<PublicRegistrationForm>({ ...EMPTY_FORM, id_activite: queryActivityId });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState<{ id?: number; message: string } | null>(null);

  useEffect(() => {
    if (queryActivityId && activities.some((activity) => String(activity.id_activite) === queryActivityId)) {
      setForm((current) => ({ ...current, id_activite: queryActivityId }));
    }
  }, [activities, queryActivityId]);

  const selectedActivity = activities.find((activity) => String(activity.id_activite) === form.id_activite);
  const setField = (field: keyof PublicRegistrationForm, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSuccess(null);
    if (!form.id_activite) {
      setError('Sélectionnez une activité avant de continuer.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        id_activite: Number(form.id_activite),
        nom: form.nom.trim(),
        prenom: form.prenom.trim(),
        email: form.email.trim().toLowerCase(),
        telephone: form.telephone.trim() || null,
        sexe: form.sexe || null,
        date_naissance: form.date_naissance || null,
        niveau_etude: form.niveau_etude.trim() || null,
        profession: form.profession.trim() || null,
        ville: form.ville.trim() || null,
        region: form.region.trim() || null,
      };
      const response = await fetch('/public-api/inscriptions', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await readJson(response) as { id_inscription?: number; message?: string };
      setSuccess({
        id: result.id_inscription,
        message: result.message || 'Votre demande d’inscription a bien été enregistrée.',
      });
      setForm({ ...EMPTY_FORM, id_activite: form.id_activite });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Une erreur est survenue pendant l’inscription.');
    } finally {
      setSaving(false);
    }
  }

  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <PublicHeader current="registration" />
      <main className="registration-page">
        <div className="registration-intro">
          <a className="public-back-link" href="/public/activites"><ArrowLeft size={16} /> Retour aux activités</a>
          <span className="public-eyebrow">INSCRIPTION EN LIGNE</span>
          <h1>Réservez votre place.</h1>
          <p>Complétez les informations ci-dessous. Votre demande sera enregistrée avec le statut « En attente ».</p>
        </div>

        {success ? (
          <section className="registration-success" role="status">
            <span className="success-icon"><CheckCircle2 size={36} /></span>
            <h2>Inscription enregistrée !</h2>
            <p>{success.message}</p>
            {success.id && <span className="registration-reference">Référence : YC-{String(success.id).padStart(5, '0')}</span>}
            <p className="success-next-step">L’équipe Youth Computing pourra vérifier votre demande et vous contacter si nécessaire.</p>
            <a className="public-primary-button" href="/public/activites">Découvrir les autres activités <ArrowRight size={17} /></a>
          </section>
        ) : (
          <form className="public-registration-form" onSubmit={handleSubmit}>
            <div className="form-step-title"><span>01</span><div><h2>Activité choisie</h2><p>Le formulaire est lié à l’activité sélectionnée.</p></div></div>
            {activitiesError && <div className="public-form-error">{activitiesError}</div>}
            <label className="public-field full-width"><span>Activité <b>*</b></span>
              <select required value={form.id_activite} onChange={(event) => setField('id_activite', event.target.value)} disabled={activitiesLoading}>
                <option value="">{activitiesLoading ? 'Chargement…' : 'Sélectionnez une activité'}</option>
                {activities.map((activity) => <option key={activity.id_activite} value={activity.id_activite}>{activity.titre} — {formatDate(activity.date_debut)}</option>)}
              </select>
            </label>
            {selectedActivity && <div className="selected-activity-summary"><strong>{selectedActivity.titre}</strong><span><CalendarDays size={15} />{formatPeriod(selectedActivity)}</span>{selectedActivity.lieu && <span><MapPin size={15} />{selectedActivity.lieu}</span>}</div>}

            <div className="form-step-title"><span>02</span><div><h2>Vos informations</h2><p>Les champs marqués d’un astérisque sont obligatoires.</p></div></div>
            <div className="public-form-grid">
              <label className="public-field"><span>Nom <b>*</b></span><input required maxLength={100} value={form.nom} onChange={(event) => setField('nom', event.target.value)} autoComplete="family-name" /></label>
              <label className="public-field"><span>Prénom <b>*</b></span><input required maxLength={100} value={form.prenom} onChange={(event) => setField('prenom', event.target.value)} autoComplete="given-name" /></label>
              <label className="public-field"><span>Adresse e-mail <b>*</b></span><input required type="email" maxLength={150} value={form.email} onChange={(event) => setField('email', event.target.value)} autoComplete="email" /></label>
              <label className="public-field"><span>Téléphone</span><input type="tel" maxLength={20} value={form.telephone} onChange={(event) => setField('telephone', event.target.value)} autoComplete="tel" /></label>
              <label className="public-field"><span>Sexe</span><select value={form.sexe} onChange={(event) => setField('sexe', event.target.value)}><option value="">Non précisé</option><option value="F">Féminin</option><option value="M">Masculin</option><option value="AUTRE">Autre</option></select></label>
              <label className="public-field"><span>Date de naissance</span><input type="date" max={today} value={form.date_naissance} onChange={(event) => setField('date_naissance', event.target.value)} /></label>
              <label className="public-field"><span>Niveau d’étude</span><input maxLength={100} value={form.niveau_etude} onChange={(event) => setField('niveau_etude', event.target.value)} placeholder="Ex. : Licence, Master…" /></label>
              <label className="public-field"><span>Profession</span><input maxLength={100} value={form.profession} onChange={(event) => setField('profession', event.target.value)} /></label>
              <label className="public-field"><span>Ville</span><input maxLength={100} value={form.ville} onChange={(event) => setField('ville', event.target.value)} autoComplete="address-level2" /></label>
              <label className="public-field"><span>Région</span><input maxLength={100} value={form.region} onChange={(event) => setField('region', event.target.value)} autoComplete="address-level1" /></label>
            </div>

            <p className="public-privacy-note">Vos informations sont utilisées par Youth Computing pour traiter cette inscription et assurer le suivi de l’activité.</p>
            {error && <div className="public-form-error" role="alert">{error}</div>}
            <button className="public-primary-button submit-button" type="submit" disabled={saving || activitiesLoading || activities.length === 0 || !selectedActivity}>
              {saving ? 'Enregistrement…' : 'Envoyer mon inscription'} <ArrowRight size={17} />
            </button>
          </form>
        )}
      </main>
      <PublicFooter />
    </>
  );
}

export default function PublicPortal() {
  const path = window.location.pathname.replace(/\/$/, '') || '/';
  const isRegistration = path.endsWith('/inscription');
  const isActivities = path.endsWith('/activites');
  return <div className="public-portal">{isRegistration ? <RegistrationPage /> : isActivities ? <ActivitiesPage /> : <HomePage />}</div>;
}
