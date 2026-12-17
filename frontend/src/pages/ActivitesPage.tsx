import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CalendarDays,
  Clock3,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import './ActivitesPage.css';

type Activity = {
  idActivite: number;
  titre: string;
  typeActivite: string;
  description: string;
  dateDebut: string;
  dateFin: string;
  heureDebut: string;
  heureFin: string;
  lieu: string;
  mode: string;
  capacite: number;
  statut: string;
};

type ActivityForm = Omit<Activity, 'idActivite'>;

const API_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
//
// En attendant l'authentification, l'API utilise l'utilisateur administrateur de test (id = 1).
// Il faudra remplacer cette valeur par l'id de l'utilisateur connecté lorsque l'authentification sera ajoutée.
const DEFAULT_USER_ID = 1;

const emptyForm = (): ActivityForm => ({
  titre: '',
  typeActivite: 'ATELIER',
  description: '',
  dateDebut: new Date().toISOString().slice(0, 10),
  dateFin: new Date().toISOString().slice(0, 10),
  heureDebut: '08:30',
  heureFin: '16:00',
  lieu: '',
  mode: 'PRESENTIEL',
  capacite: 25,
  statut: 'PLANIFIEE',
});

const pick = (item: Record<string, unknown>, ...keys: string[]): unknown => {
  for (const key of keys) {
    if (item[key] !== undefined && item[key] !== null) return item[key];
  }
  return '';
};

function normalizeActivity(value: unknown): Activity {
  const item = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return {
    idActivite: Number(pick(item, 'idActivite', 'id_activite', 'id')),
    titre: String(pick(item, 'titre', 'title', 'nom')),
    typeActivite: String(pick(item, 'typeActivite', 'type_activite', 'typeActivité', 'type')),
    description: String(pick(item, 'description')),
    dateDebut: String(pick(item, 'dateDebut', 'date_debut')).slice(0, 10),
    dateFin: String(pick(item, 'dateFin', 'date_fin')).slice(0, 10),
    heureDebut: String(pick(item, 'heureDebut', 'heure_debut')).slice(0, 5),
    heureFin: String(pick(item, 'heureFin', 'heure_fin')).slice(0, 5),
    lieu: String(pick(item, 'lieu', 'location')),
    mode: String(pick(item, 'mode')),
    capacite: Number(pick(item, 'capacite', 'capacity')) || 0,
    statut: String(pick(item, 'statut', 'status')),
  };
}

function extractRows(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    if (Array.isArray(record.data)) return record.data;
    if (Array.isArray(record.items)) return record.items;
    if (Array.isArray(record.activites)) return record.activites;
  }
  return [];
}

function makePayload(form: ActivityForm, snakeCase: boolean) {
  if (snakeCase) {
    return {
      titre: form.titre,
      type_activite: form.typeActivite,
      description: form.description,
      date_debut: form.dateDebut,
      date_fin: form.dateFin,
      heure_debut: form.heureDebut,
      heure_fin: form.heureFin,
      lieu: form.lieu,
      mode: form.mode,
      capacite: form.capacite,
      statut: form.statut,
      id_utilisateur: DEFAULT_USER_ID,
    };
  }
  return {
    titre: form.titre,
    typeActivite: form.typeActivite,
    description: form.description,
    dateDebut: form.dateDebut,
    dateFin: form.dateFin,
    heureDebut: form.heureDebut,
    heureFin: form.heureFin,
    lieu: form.lieu,
    mode: form.mode,
    capacite: form.capacite,
    statut: form.statut,
    idUtilisateur: DEFAULT_USER_ID,
  };
}

async function readResponse(response: Response) {
  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  if (!response.ok) {
    const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
    const message = record?.message ?? record?.error ?? body;
    throw new Error(Array.isArray(message) ? message.join(', ') : String(message || `Erreur HTTP ${response.status}`));
  }
  return body;
}

function displayDate(value: string) {
  if (!value) return '—';
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('fr-FR').format(date);
}

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    PLANIFIEE: 'Planifiée',
    EN_COURS: 'En cours',
    TERMINEE: 'Terminée',
    ANNULEE: 'Annulée',
  };
  return labels[status] ?? status.replaceAll('_', ' ');
}

function toForm(activity: Activity): ActivityForm {
  return {
    titre: activity.titre,
    typeActivite: activity.typeActivite,
    description: activity.description,
    dateDebut: activity.dateDebut,
    dateFin: activity.dateFin,
    heureDebut: activity.heureDebut,
    heureFin: activity.heureFin,
    lieu: activity.lieu,
    mode: activity.mode,
    capacite: activity.capacite,
    statut: activity.statut,
  };
}

export default function ActivitesPage() {
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('TOUS');
  const [typeFilter, setTypeFilter] = useState('TOUS');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<ActivityForm>(emptyForm);
  const [snakeCase, setSnakeCase] = useState(false);

  const loadActivities = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`${API_URL}/activites`, {
        headers: { Accept: 'application/json' },
      });
      const payload = await readResponse(response);
      const rows = extractRows(payload);
      if (rows.length > 0 && rows[0] && typeof rows[0] === 'object') {
        const first = rows[0] as Record<string, unknown>;
        setSnakeCase(Object.keys(first).some((key) => key.includes('_')));
      }
      setActivities(rows.map(normalizeActivity).filter((activity) => Number.isFinite(activity.idActivite)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les activités.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadActivities();
  }, [loadActivities]);

  const filteredActivities = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('fr');
    return activities.filter((activity) => {
      const matchesSearch = !query || [activity.titre, activity.lieu, activity.description]
        .some((value) => value.toLocaleLowerCase('fr').includes(query));
      const matchesStatus = statusFilter === 'TOUS' || activity.statut === statusFilter;
      const matchesType = typeFilter === 'TOUS' || activity.typeActivite === typeFilter;
      return matchesSearch && matchesStatus && matchesType;
    });
  }, [activities, search, statusFilter, typeFilter]);

  const plannedCount = activities.filter((activity) => activity.statut === 'PLANIFIEE').length;
  const totalCapacity = activities.reduce((total, activity) => total + activity.capacite, 0);
  const typeOptions = Array.from(new Set(activities.map((activity) => activity.typeActivite).filter(Boolean)));

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm());
    setError('');
    setNotice('');
    setModalOpen(true);
  };

  const openEdit = (activity: Activity) => {
    setEditingId(activity.idActivite);
    setForm(toForm(activity));
    setError('');
    setNotice('');
    setModalOpen(true);
  };

  const closeModal = () => {
    if (!saving) setModalOpen(false);
  };

  const updateField = <K extends keyof ActivityForm>(field: K, value: ActivityForm[K]) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setNotice('');

    if (form.dateFin < form.dateDebut) {
      setError('La date de fin doit être égale ou postérieure à la date de début.');
      return;
    }
    if (form.dateFin === form.dateDebut && form.heureFin <= form.heureDebut) {
      setError("L'heure de fin doit être postérieure à l'heure de début.");
      return;
    }
    if (!Number.isInteger(Number(form.capacite)) || Number(form.capacite) < 1) {
      setError('La capacité doit être un nombre entier supérieur à zéro.');
      return;
    }

    setSaving(true);
    try {
      const isEditing = editingId !== null;
      const response = await fetch(`${API_URL}/activites${isEditing ? `/${editingId}` : ''}`, {
        method: isEditing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(makePayload({ ...form, capacite: Number(form.capacite) }, snakeCase)),
      });
      await readResponse(response);
      setModalOpen(false);
      setNotice(isEditing ? 'Activité modifiée avec succès.' : 'Activité créée avec succès.');
      await loadActivities();
    } catch (err) {
      setError(err instanceof Error ? err.message : "L'enregistrement a échoué.");
    } finally {
      setSaving(false);
    }
  };

  const deleteActivity = async (activity: Activity) => {
    const confirmed = window.confirm(`Supprimer l'activité « ${activity.titre} » ? Cette action est irréversible.`);
    if (!confirmed) return;
    setError('');
    setNotice('');
    try {
      const response = await fetch(`${API_URL}/activites/${activity.idActivite}`, { method: 'DELETE' });
      await readResponse(response);
      setNotice('Activité supprimée avec succès.');
      await loadActivities();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'La suppression a échoué.');
    }
  };

  return (
    <section className="activities-page">
      <div className="activities-heading">
        <div>
          <div className="activities-eyebrow">GESTION DES DONNÉES</div>
          <h1>Gestion des activités</h1>
          <p>Crée, consulte et mets à jour les activités de Youth Computing.</p>
        </div>
        <div className="activities-heading-actions">
          <button className="activities-button activities-button-secondary" type="button" onClick={() => void loadActivities()} disabled={loading}>
            <RefreshCw size={17} className={loading ? 'activities-spin' : ''} /> Actualiser
          </button>
          <button className="activities-button activities-button-primary" type="button" onClick={openCreate}>
            <Plus size={18} /> Nouvelle activité
          </button>
        </div>
      </div>

      {error && !modalOpen && <div className="activities-alert activities-alert-error"><AlertCircle size={18} />{error}</div>}
      {notice && <div className="activities-alert activities-alert-success">{notice}</div>}

      <div className="activities-stats">
        <article className="activities-stat-card">
          <span className="activities-stat-icon blue"><CalendarDays size={20} /></span>
          <div><strong>{activities.length}</strong><span>Activités enregistrées</span></div>
        </article>
        <article className="activities-stat-card">
          <span className="activities-stat-icon green"><Clock3 size={20} /></span>
          <div><strong>{plannedCount}</strong><span>Activités planifiées</span></div>
        </article>
        <article className="activities-stat-card">
          <span className="activities-stat-icon violet"><Users size={20} /></span>
          <div><strong>{totalCapacity.toLocaleString('fr-FR')}</strong><span>Places disponibles (capacité)</span></div>
        </article>
      </div>

      <div className="activities-panel">
        <div className="activities-panel-top">
          <div>
            <h2>Liste des activités</h2>
            <p>{filteredActivities.length} résultat(s)</p>
          </div>
          <div className="activities-filters">
            <label className="activities-search">
              <Search size={17} />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher une activité..." />
            </label>
            <select aria-label="Filtrer par statut" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="TOUS">Tous les statuts</option>
              <option value="PLANIFIEE">Planifiée</option>
              <option value="EN_COURS">En cours</option>
              <option value="TERMINEE">Terminée</option>
              <option value="ANNULEE">Annulée</option>
            </select>
            <select aria-label="Filtrer par type" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
              <option value="TOUS">Tous les types</option>
              {typeOptions.map((type) => <option value={type} key={type}>{type.replaceAll('_', ' ')}</option>)}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="activities-empty"><RefreshCw size={22} className="activities-spin" /><span>Chargement des activités...</span></div>
        ) : filteredActivities.length === 0 ? (
          <div className="activities-empty">
            <CalendarDays size={28} />
            <strong>{activities.length === 0 ? 'Aucune activité enregistrée' : 'Aucun résultat'}</strong>
            <span>{activities.length === 0 ? 'Crée ta première activité pour commencer.' : 'Modifie les filtres ou le texte de recherche.'}</span>
            {activities.length === 0 && <button className="activities-button activities-button-primary" type="button" onClick={openCreate}><Plus size={17} /> Créer une activité</button>}
          </div>
        ) : (
          <div className="activities-table-wrap">
            <table className="activities-table">
              <thead>
                <tr>
                  <th>Activité</th>
                  <th>Type</th>
                  <th>Date et horaire</th>
                  <th>Lieu / Mode</th>
                  <th>Capacité</th>
                  <th>Statut</th>
                  <th className="activities-actions-col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredActivities.map((activity) => (
                  <tr key={activity.idActivite}>
                    <td><div className="activities-name">{activity.titre || 'Sans titre'}</div><div className="activities-description">{activity.description || 'Aucune description'}</div></td>
                    <td><span className="activities-type">{activity.typeActivite || '—'}</span></td>
                    <td><div className="activities-date">{displayDate(activity.dateDebut)}{activity.dateFin && activity.dateFin !== activity.dateDebut ? ` – ${displayDate(activity.dateFin)}` : ''}</div><div className="activities-muted">{activity.heureDebut || '—'} – {activity.heureFin || '—'}</div></td>
                    <td><div className="activities-place"><MapPin size={14} />{activity.lieu || '—'}</div><div className="activities-muted">{activity.mode || '—'}</div></td>
                    <td>{activity.capacite}</td>
                    <td><span className={`activities-status status-${activity.statut.toLowerCase()}`}>{statusLabel(activity.statut)}</span></td>
                    <td><div className="activities-row-actions">
                      <button type="button" className="activities-icon-button" aria-label={`Modifier ${activity.titre}`} title="Modifier" onClick={() => openEdit(activity)}><Pencil size={16} /></button>
                      <button type="button" className="activities-icon-button danger" aria-label={`Supprimer ${activity.titre}`} title="Supprimer" onClick={() => void deleteActivity(activity)}><Trash2 size={16} /></button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="activities-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeModal(); }}>
          <div className="activities-modal" role="dialog" aria-modal="true" aria-labelledby="activities-modal-title">
            <div className="activities-modal-header">
              <div><h2 id="activities-modal-title">{editingId === null ? 'Nouvelle activité' : "Modifier l'activité"}</h2><p>Renseigne les informations de l'activité.</p></div>
              <button type="button" className="activities-icon-button" onClick={closeModal} aria-label="Fermer" disabled={saving}><X size={19} /></button>
            </div>
            <form onSubmit={handleSubmit} className="activities-form">
              {error && <div className="activities-alert activities-alert-error"><AlertCircle size={18} />{error}</div>}
              <div className="activities-form-grid">
                <label className="activities-field full"><span>Titre de l'activité *</span><input required maxLength={150} value={form.titre} onChange={(event) => updateField('titre', event.target.value)} placeholder="Ex. : Atelier Youth Computing" /></label>
                <label className="activities-field"><span>Type d'activité *</span><select required value={form.typeActivite} onChange={(event) => updateField('typeActivite', event.target.value)}><option value="ATELIER">Atelier</option><option value="FORMATION">Formation</option><option value="CONFERENCE">Conférence</option><option value="CONCOURS">Concours</option><option value="AUTRE">Autre</option></select></label>
                <label className="activities-field"><span>Statut *</span><select required value={form.statut} onChange={(event) => updateField('statut', event.target.value)}><option value="PLANIFIEE">Planifiée</option><option value="EN_COURS">En cours</option><option value="TERMINEE">Terminée</option><option value="ANNULEE">Annulée</option></select></label>
                <label className="activities-field"><span>Date de début *</span><input type="date" required value={form.dateDebut} onChange={(event) => updateField('dateDebut', event.target.value)} /></label>
                <label className="activities-field"><span>Date de fin *</span><input type="date" required min={form.dateDebut} value={form.dateFin} onChange={(event) => updateField('dateFin', event.target.value)} /></label>
                <label className="activities-field"><span>Heure de début *</span><input type="time" required value={form.heureDebut} onChange={(event) => updateField('heureDebut', event.target.value)} /></label>
                <label className="activities-field"><span>Heure de fin *</span><input type="time" required value={form.heureFin} onChange={(event) => updateField('heureFin', event.target.value)} /></label>
                <label className="activities-field"><span>Lieu *</span><input required maxLength={150} value={form.lieu} onChange={(event) => updateField('lieu', event.target.value)} placeholder="Ex. : Fianarantsoa" /></label>
                <label className="activities-field"><span>Mode *</span><select required value={form.mode} onChange={(event) => updateField('mode', event.target.value)}><option value="PRESENTIEL">Présentiel</option><option value="DISTANCIEL">Distanciel</option><option value="HYBRIDE">Hybride</option></select></label>
                <label className="activities-field"><span>Capacité d'accueil *</span><input type="number" min={1} step={1} required value={form.capacite} onChange={(event) => updateField('capacite', Number(event.target.value))} /></label>
                <label className="activities-field full"><span>Description</span><textarea rows={3} maxLength={1500} value={form.description} onChange={(event) => updateField('description', event.target.value)} placeholder="Présente brièvement l'activité..." /></label>
              </div>
              <div className="activities-modal-footer">
                <button type="button" className="activities-button activities-button-secondary" onClick={closeModal} disabled={saving}>Annuler</button>
                <button type="submit" className="activities-button activities-button-primary" disabled={saving}>{saving ? 'Enregistrement...' : editingId === null ? 'Créer l’activité' : 'Enregistrer les modifications'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
