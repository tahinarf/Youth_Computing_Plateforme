import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  Clock3,
  Edit3,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import './SessionsPage.css';

type ApiRecord = Record<string, unknown>;
type FieldStyle = 'camel' | 'snake';

interface ActivityOption {
  id: number;
  title: string;
}

interface SessionRow {
  id: number;
  activityId: number;
  label: string;
  date: string;
  startTime: string;
  endTime: string;
  location: string;
}

interface SessionForm {
  activityId: string;
  label: string;
  date: string;
  startTime: string;
  endTime: string;
  location: string;
}

const emptyForm: SessionForm = {
  activityId: '',
  label: '',
  date: '',
  startTime: '08:30',
  endTime: '12:00',
  location: '',
};

const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

function firstValue(record: ApiRecord, keys: string[]): unknown {
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && value !== null) return value;
  }
  return undefined;
}

function asRecord(value: unknown): ApiRecord {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as ApiRecord)
    : {};
}

function asNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function asText(value: unknown): string {
  return value === undefined || value === null ? '' : String(value);
}

function extractRows(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const record = asRecord(value);
  for (const key of ['data', 'items', 'results', 'rows']) {
    if (Array.isArray(record[key])) return record[key] as unknown[];
  }
  return [];
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });

  const raw = await response.text();
  let body: unknown = null;
  if (raw) {
    try {
      body = JSON.parse(raw) as unknown;
    } catch {
      body = raw;
    }
  }

  if (!response.ok) {
    const record = asRecord(body);
    const message = asText(firstValue(record, ['message', 'error', 'detail'])) ||
      (typeof body === 'string' ? body : `Erreur HTTP ${response.status}`);
    throw new Error(message);
  }

  return body as T;
}

function normalizeActivities(items: unknown[]): ActivityOption[] {
  return items.map((item) => {
    const row = asRecord(item);
    const id = asNumber(firstValue(row, ['idActivite', 'id_activite', 'id']));
    const title = asText(firstValue(row, ['titre', 'titreActivite', 'titre_activite', 'title', 'nom'])) || `Activité #${id}`;
    return { id, title };
  }).filter((item) => item.id > 0);
}

function normalizeSessions(items: unknown[]): SessionRow[] {
  return items.map((item) => {
    const row = asRecord(item);
    return {
      id: asNumber(firstValue(row, ['idSession', 'id_session', 'id'])),
      activityId: asNumber(firstValue(row, ['idActivite', 'id_activite', 'activityId', 'activity_id'])),
      label: asText(firstValue(row, ['libelle', 'label', 'titre', 'nom'])),
      date: asText(firstValue(row, ['dateSession', 'date_session', 'date'])).slice(0, 10),
      startTime: asText(firstValue(row, ['heureDebut', 'heure_debut', 'startTime', 'start_time'])).slice(0, 5),
      endTime: asText(firstValue(row, ['heureFin', 'heure_fin', 'endTime', 'end_time'])).slice(0, 5),
      location: asText(firstValue(row, ['lieu', 'lieuSession', 'lieu_session', 'location'])),
    };
  }).filter((item) => item.id > 0);
}

function displayDate(value: string): string {
  if (!value) return 'Date non précisée';
  const parsed = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(parsed.getTime())
    ? value.slice(0, 10)
    : new Intl.DateTimeFormat('fr-FR').format(parsed);
}

function detectFieldStyle(rawSessions: unknown[]): FieldStyle {
  const first = asRecord(rawSessions[0]);
  const keys = Object.keys(first);
  if (keys.some((key) => key === 'date_session' || key === 'id_activite' || key === 'heure_debut')) {
    return 'snake';
  }
  return 'camel';
}

export default function SessionsPage() {
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [activities, setActivities] = useState<ActivityOption[]>([]);
  const [fieldStyle, setFieldStyle] = useState<FieldStyle>('camel');
  const [form, setForm] = useState<SessionForm>(emptyForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [activityFilter, setActivityFilter] = useState('TOUTES');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [sessionData, activityData] = await Promise.all([
        apiRequest<unknown>('/sessions'),
        apiRequest<unknown>('/activites'),
      ]);
      const rawSessions = extractRows(sessionData);
      setFieldStyle(detectFieldStyle(rawSessions));
      setSessions(normalizeSessions(rawSessions));
      setActivities(normalizeActivities(extractRows(activityData)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les sessions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activityNames = useMemo(
    () => new Map(activities.map((activity) => [activity.id, activity.title])),
    [activities],
  );

  const filteredSessions = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('fr');
    return sessions.filter((session) => {
      const activityName = activityNames.get(session.activityId) ?? '';
      const matchesSearch = !query ||
        activityName.toLocaleLowerCase('fr').includes(query) ||
        session.label.toLocaleLowerCase('fr').includes(query) ||
        session.location.toLocaleLowerCase('fr').includes(query) ||
        displayDate(session.date).toLocaleLowerCase('fr').includes(query) ||
        String(session.id).includes(query);
      const matchesActivity = activityFilter === 'TOUTES' || session.activityId === Number(activityFilter);
      return matchesSearch && matchesActivity;
    });
  }, [sessions, activityNames, search, activityFilter]);

  const resetForm = () => {
    setForm(emptyForm);
    setEditingId(null);
    setShowForm(false);
  };

  const openCreate = () => {
    setError('');
    setSuccess('');
    setEditingId(null);
    setForm({ ...emptyForm, activityId: activities[0] ? String(activities[0].id) : '' });
    setShowForm(true);
  };

  const openEdit = (session: SessionRow) => {
    setError('');
    setSuccess('');
    setEditingId(session.id);
    setForm({
      activityId: String(session.activityId || ''),
      label: session.label,
      date: session.date,
      startTime: session.startTime || '',
      endTime: session.endTime || '',
      location: session.location,
    });
    setShowForm(true);
  };

  const makePayload = () => {
    const keys = fieldStyle === 'snake'
      ? {
          activity: 'id_activite',
          date: 'date_session',
          start: 'heure_debut',
          end: 'heure_fin',
          location: 'lieu',
        }
      : {
          activity: 'idActivite',
          date: 'dateSession',
          start: 'heureDebut',
          end: 'heureFin',
          location: 'lieu',
        };

    return {
      [keys.activity]: Number(form.activityId),
      libelle: form.label.trim(),
      [keys.date]: form.date,
      [keys.start]: form.startTime,
      [keys.end]: form.endTime,
      [keys.location]: form.location.trim(),
    };
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setSuccess('');

    if (!form.activityId || !form.label.trim() || !form.date || !form.startTime || !form.endTime || !form.location.trim()) {
      setError('Le libellé, l’activité, la date, les horaires et le lieu sont obligatoires.');
      return;
    }
    if (form.endTime <= form.startTime) {
      setError("L'heure de fin doit être postérieure à l'heure de début.");
      return;
    }
    if (!activities.some((activity) => activity.id === Number(form.activityId))) {
      setError('Veuillez sélectionner une activité existante.');
      return;
    }

    setSaving(true);
    try {
      const payload = makePayload();
      if (editingId !== null) {
        await apiRequest(`/sessions/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setSuccess('Session modifiée avec succès.');
      } else {
        await apiRequest('/sessions', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setSuccess('Session créée avec succès.');
      }
      resetForm();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur lors de l'enregistrement de la session.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (session: SessionRow) => {
    const activityName = activityNames.get(session.activityId) ?? `Activité #${session.activityId}`;
    const confirmed = window.confirm(
      `Supprimer la session du ${displayDate(session.date)} liée à « ${activityName} » ?`,
    );
    if (!confirmed) return;

    setError('');
    setSuccess('');
    try {
      await apiRequest(`/sessions/${session.id}`, { method: 'DELETE' });
      setSuccess('Session supprimée avec succès.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de supprimer cette session.');
    }
  };

  return (
    <div className="sessions-page">
      <div className="sessions-page-heading">
        <div>
          <span className="sessions-eyebrow">ORGANISATION DES ACTIVITÉS</span>
          <h2>Gestion des sessions</h2>
          <p>Définissez le libellé, la date, les horaires et le lieu de chaque session.</p>
        </div>
        <button className="sessions-primary-button" type="button" onClick={openCreate} disabled={activities.length === 0}>
          <Plus size={17} /> Nouvelle session
        </button>
      </div>

      {error && (
        <div className="sessions-alert sessions-alert-error" role="alert">
          <AlertCircle size={18} /> <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="sessions-alert sessions-alert-success" role="status">
          <CalendarDays size={18} /> <span>{success}</span>
        </div>
      )}
      {!loading && activities.length === 0 && (
        <div className="sessions-alert sessions-alert-info">
          <AlertCircle size={18} />
          <span>Crée d'abord une activité avant de programmer une session.</span>
        </div>
      )}

      <div className="sessions-stats-grid">
        <article className="sessions-stat-card">
          <span className="sessions-stat-icon blue"><CalendarDays size={20} /></span>
          <div><strong>{sessions.length}</strong><span>Sessions enregistrées</span></div>
        </article>
        <article className="sessions-stat-card">
          <span className="sessions-stat-icon green"><Clock3 size={20} /></span>
          <div><strong>{new Set(sessions.map((session) => session.activityId)).size}</strong><span>Activités programmées</span></div>
        </article>
        <article className="sessions-stat-card">
          <span className="sessions-stat-icon violet"><MapPin size={20} /></span>
          <div><strong>{new Set(sessions.map((session) => session.location.trim()).filter(Boolean)).size}</strong><span>Lieux utilisés</span></div>
        </article>
      </div>

      <section className="sessions-table-card">
        <div className="sessions-toolbar">
          <div className="sessions-search-box">
            <Search size={17} />
            <input
              type="search"
              placeholder="Rechercher un libellé, une activité, un lieu, une date..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <select value={activityFilter} onChange={(event) => setActivityFilter(event.target.value)} aria-label="Filtrer par activité">
            <option value="TOUTES">Toutes les activités</option>
            {activities.map((activity) => (
              <option key={activity.id} value={String(activity.id)}>{activity.title}</option>
            ))}
          </select>
          <button className="sessions-icon-button" type="button" onClick={() => void loadData()} title="Actualiser" aria-label="Actualiser">
            <RefreshCw size={17} />
          </button>
        </div>

        <div className="sessions-table-wrap">
          <table className="sessions-table">
            <thead>
              <tr>
                <th>Libellé</th>
                <th>Activité</th>
                <th>Date</th>
                <th>Horaires</th>
                <th>Lieu</th>
                <th className="sessions-actions-head">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} className="sessions-empty-cell"><RefreshCw className="sessions-spin" size={19} /> Chargement des sessions...</td></tr>
              ) : filteredSessions.length === 0 ? (
                <tr><td colSpan={6} className="sessions-empty-cell">Aucune session trouvée.</td></tr>
              ) : filteredSessions.map((session) => (
                <tr key={session.id}>
                  <td><strong>{session.label || `Session #${session.id}`}</strong></td>
                  <td>
                    <div className="sessions-activity-cell">
                      <span className="sessions-row-icon"><CalendarDays size={17} /></span>
                      <div><strong>{activityNames.get(session.activityId) ?? `Activité #${session.activityId}`}</strong><small>Session #{session.id}</small></div>
                    </div>
                  </td>
                  <td>{displayDate(session.date)}</td>
                  <td><span className="sessions-time-pill">{session.startTime || '--:--'} – {session.endTime || '--:--'}</span></td>
                  <td><span className="sessions-location"><MapPin size={14} />{session.location || 'Non précisé'}</span></td>
                  <td>
                    <div className="sessions-row-actions">
                      <button type="button" className="sessions-action-edit" onClick={() => openEdit(session)} title="Modifier" aria-label="Modifier la session"><Edit3 size={16} /></button>
                      <button type="button" className="sessions-action-delete" onClick={() => void handleDelete(session)} title="Supprimer" aria-label="Supprimer la session"><Trash2 size={16} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="sessions-table-footer">
          <span>{filteredSessions.length} session(s) affichée(s) sur {sessions.length}</span>
        </div>
      </section>

      {showForm && (
        <div className="sessions-modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !saving) resetForm();
        }}>
          <section className="sessions-modal" role="dialog" aria-modal="true" aria-labelledby="sessions-form-title">
            <div className="sessions-modal-header">
              <div>
                <span className="sessions-eyebrow">PLANIFICATION</span>
                <h3 id="sessions-form-title">{editingId !== null ? 'Modifier la session' : 'Nouvelle session'}</h3>
              </div>
              <button type="button" className="sessions-icon-button" onClick={resetForm} disabled={saving} aria-label="Fermer"><X size={19} /></button>
            </div>
            <form onSubmit={(event) => void handleSubmit(event)}>
              <label className="sessions-form-field sessions-field-full">
                <span>Libellé de la session *</span>
                <input
                  type="text"
                  value={form.label}
                  onChange={(event) => setForm((current) => ({ ...current, label: event.target.value }))}
                  placeholder="Ex. Introduction à Python"
                  maxLength={150}
                  required
                />
              </label>
              <label className="sessions-form-field sessions-field-full">
                <span>Activité associée *</span>
                <select value={form.activityId} onChange={(event) => setForm((current) => ({ ...current, activityId: event.target.value }))} required>
                  <option value="">Sélectionner une activité</option>
                  {activities.map((activity) => <option key={activity.id} value={String(activity.id)}>{activity.title}</option>)}
                </select>
              </label>
              <div className="sessions-form-grid">
                <label className="sessions-form-field">
                  <span>Date de la session *</span>
                  <input type="date" value={form.date} onChange={(event) => setForm((current) => ({ ...current, date: event.target.value }))} required />
                </label>
                <label className="sessions-form-field">
                  <span>Lieu *</span>
                  <input type="text" value={form.location} onChange={(event) => setForm((current) => ({ ...current, location: event.target.value }))} placeholder="Ex. Salle informatique A" required />
                </label>
                <label className="sessions-form-field">
                  <span>Heure de début *</span>
                  <input type="time" value={form.startTime} onChange={(event) => setForm((current) => ({ ...current, startTime: event.target.value }))} required />
                </label>
                <label className="sessions-form-field">
                  <span>Heure de fin *</span>
                  <input type="time" value={form.endTime} onChange={(event) => setForm((current) => ({ ...current, endTime: event.target.value }))} required />
                </label>
              </div>
              <p className="sessions-form-note">Les dates et heures seront converties par l'API avant leur enregistrement dans PostgreSQL.</p>
              <div className="sessions-modal-actions">
                <button type="button" className="sessions-secondary-button" onClick={resetForm} disabled={saving}>Annuler</button>
                <button type="submit" className="sessions-primary-button" disabled={saving}>
                  {saving ? <RefreshCw size={16} className="sessions-spin" /> : <Plus size={16} />}
                  {saving ? 'Enregistrement...' : editingId !== null ? 'Enregistrer les modifications' : 'Créer la session'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
