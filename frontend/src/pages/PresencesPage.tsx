import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserRound,
  X,
  XCircle,
} from 'lucide-react';
import './PresencesPage.css';

type ApiRecord = Record<string, unknown>;
type PresenceStatus = 'PRESENT' | 'ABSENT';

interface ParticipantOption {
  id: number;
  label: string;
}

interface ActivityOption {
  id: number;
  label: string;
}

interface SessionOption {
  id: number;
  activityId: number | null;
  date: string;
  startTime: string;
  endTime: string;
  location: string;
}

interface PresenceRow {
  id: number;
  participantId: number;
  sessionId: number;
  status: PresenceStatus;
  observation: string;
}

interface PresenceForm {
  participantId: string;
  sessionId: string;
  status: PresenceStatus;
  observation: string;
}

const emptyForm: PresenceForm = {
  participantId: '',
  sessionId: '',
  status: 'PRESENT',
  observation: '',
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
  const result = Number(value);
  return Number.isFinite(result) ? result : 0;
}

function asText(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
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

function normalizeParticipants(items: unknown[]): ParticipantOption[] {
  return items.map((item) => {
    const row = asRecord(item);
    const id = asNumber(firstValue(row, ['idParticipant', 'id_participant', 'id']));
    const lastName = asText(firstValue(row, ['nom', 'name', 'lastName', 'last_name']));
    const firstName = asText(firstValue(row, ['prenom', 'prénom', 'firstName', 'first_name']));
    const label = [firstName, lastName].filter(Boolean).join(' ').trim() || `Participant #${id}`;
    return { id, label };
  }).filter((item) => item.id > 0);
}

function normalizeActivities(items: unknown[]): ActivityOption[] {
  return items.map((item) => {
    const row = asRecord(item);
    const id = asNumber(firstValue(row, ['idActivite', 'id_activite', 'id']));
    const label = asText(firstValue(row, ['titre', 'titreActivite', 'titre_activite', 'title', 'nom'])) || `Activité #${id}`;
    return { id, label };
  }).filter((item) => item.id > 0);
}

function normalizeSessions(items: unknown[]): SessionOption[] {
  return items.map((item) => {
    const row = asRecord(item);
    return {
      id: asNumber(firstValue(row, ['idSession', 'id_session', 'id'])),
      activityId: asNumber(firstValue(row, ['idActivite', 'id_activite'])) || null,
      date: asText(firstValue(row, ['dateSession', 'date_session', 'date'])),
      startTime: asText(firstValue(row, ['heureDebut', 'heure_debut', 'startTime', 'start_time'])),
      endTime: asText(firstValue(row, ['heureFin', 'heure_fin', 'endTime', 'end_time'])),
      location: asText(firstValue(row, ['lieu', 'lieuSession', 'lieu_session', 'location'])),
    };
  }).filter((item) => item.id > 0);
}

function normalizePresences(items: unknown[]): PresenceRow[] {
  return items.map((item): PresenceRow => {
    const row = asRecord(item);
    const rawStatus = asText(firstValue(row, ['statutPresence', 'statut_presence', 'status'])).toUpperCase();
    const status: PresenceStatus = rawStatus === 'ABSENT' ? 'ABSENT' : 'PRESENT';

    return {
      id: asNumber(firstValue(row, ['idPresence', 'id_presence', 'id'])),
      participantId: asNumber(firstValue(row, ['idParticipant', 'id_participant'])),
      sessionId: asNumber(firstValue(row, ['idSession', 'id_session'])),
      status,
      observation: asText(firstValue(row, ['observation', 'observations', 'commentaire'])),
    };
  }).filter((item) => item.id > 0);
}

function displayDate(value: string): string {
  if (!value) return 'Date non précisée';
  const datePart = value.slice(0, 10);
  const parsed = new Date(`${datePart}T00:00:00`);
  return Number.isNaN(parsed.getTime())
    ? datePart
    : new Intl.DateTimeFormat('fr-FR').format(parsed);
}

function displayTime(value: string): string {
  return value ? value.slice(0, 5) : '';
}

export default function PresencesPage() {
  const [presences, setPresences] = useState<PresenceRow[]>([]);
  const [participants, setParticipants] = useState<ParticipantOption[]>([]);
  const [sessions, setSessions] = useState<SessionOption[]>([]);
  const [activities, setActivities] = useState<ActivityOption[]>([]);
  const [form, setForm] = useState<PresenceForm>(emptyForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('TOUS');
  const [sessionFilter, setSessionFilter] = useState('TOUTES');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [presenceData, participantData, sessionData, activityData] = await Promise.all([
        apiRequest<unknown>('/presences'),
        apiRequest<unknown>('/participants'),
        apiRequest<unknown>('/sessions'),
        apiRequest<unknown>('/activites'),
      ]);
      setPresences(normalizePresences(extractRows(presenceData)));
      setParticipants(normalizeParticipants(extractRows(participantData)));
      setSessions(normalizeSessions(extractRows(sessionData)));
      setActivities(normalizeActivities(extractRows(activityData)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les données.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const participantNames = useMemo(
    () => new Map(participants.map((participant) => [participant.id, participant.label])),
    [participants],
  );
  const activityNames = useMemo(
    () => new Map(activities.map((activity) => [activity.id, activity.label])),
    [activities],
  );
  const sessionById = useMemo(
    () => new Map(sessions.map((session) => [session.id, session])),
    [sessions],
  );

  const sessionLabel = useCallback((sessionId: number) => {
    const session = sessionById.get(sessionId);
    if (!session) return `Session #${sessionId}`;
    const activity = session.activityId ? activityNames.get(session.activityId) : '';
    const date = displayDate(session.date);
    const time = [displayTime(session.startTime), displayTime(session.endTime)].filter(Boolean).join('–');
    return [activity, date, time, session.location].filter(Boolean).join(' · ') || `Session #${sessionId}`;
  }, [activityNames, sessionById]);

  const filteredPresences = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('fr');
    return presences.filter((presence) => {
      const participantName = participantNames.get(presence.participantId) ?? '';
      const sessionText = sessionLabel(presence.sessionId);
      const matchesSearch = !query ||
        participantName.toLocaleLowerCase('fr').includes(query) ||
        sessionText.toLocaleLowerCase('fr').includes(query) ||
        presence.observation.toLocaleLowerCase('fr').includes(query) ||
        String(presence.id).includes(query);
      const matchesStatus = statusFilter === 'TOUS' || presence.status === statusFilter;
      const matchesSession = sessionFilter === 'TOUTES' || presence.sessionId === Number(sessionFilter);
      return matchesSearch && matchesStatus && matchesSession;
    });
  }, [presences, participantNames, sessionLabel, search, statusFilter, sessionFilter]);

  const totalPresent = presences.filter((item) => item.status === 'PRESENT').length;
  const totalAbsent = presences.filter((item) => item.status === 'ABSENT').length;

  function openCreateForm() {
    setEditingId(null);
    setForm(emptyForm);
    setError('');
    setSuccess('');
    setShowForm(true);
  }

  function openEditForm(presence: PresenceRow) {
    setEditingId(presence.id);
    setForm({
      participantId: String(presence.participantId),
      sessionId: String(presence.sessionId),
      status: presence.status,
      observation: presence.observation,
    });
    setError('');
    setSuccess('');
    setShowForm(true);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSuccess('');

    const participantId = Number(form.participantId);
    const sessionId = Number(form.sessionId);
    if (!Number.isInteger(participantId) || participantId <= 0) {
      setError('Veuillez sélectionner un participant.');
      return;
    }
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      setError('Veuillez sélectionner une session.');
      return;
    }

    const payload = {
      idParticipant: participantId,
      idSession: sessionId,
      statutPresence: form.status,
      observation: form.observation.trim() || null,
    };

    setSaving(true);
    try {
      if (editingId !== null) {
        await apiRequest(`/presences/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setSuccess('Présence modifiée avec succès.');
      } else {
        await apiRequest('/presences', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setSuccess('Présence enregistrée avec succès.');
      }
      setShowForm(false);
      setForm(emptyForm);
      setEditingId(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(presence: PresenceRow) {
    const participant = participantNames.get(presence.participantId) ?? `Participant #${presence.participantId}`;
    if (!window.confirm(`Supprimer la présence de ${participant} pour cette session ?`)) return;
    setError('');
    setSuccess('');
    try {
      await apiRequest(`/presences/${presence.id}`, { method: 'DELETE' });
      setSuccess('Enregistrement supprimé avec succès.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suppression impossible.');
    }
  }

  return (
    <section className="presences-page">

      <div className="participants-heading">
        <div>
          <div className="participants-eyebrow">GESTION DES DONNÉES</div>
          <h1>Gestion des présences</h1>
          <p>Enregistrez et consultez la participation aux sessions de formation.</p>
        </div>
        <div className="presences-header-actions">
          <button className="participants-button participants-button-secondary" type="button" onClick={() => void loadData()} disabled={loading}>
            <RefreshCw size={17} className={loading ? 'participants-spin' : ''} /> Actualiser
          </button>
          <button className="presence-button participants-button-primary" type="button" onClick={openCreateForm}>
            <Plus size={18} /> Enregistrer une présence
          </button>
        </div>
      </div>

      {error && <div className="presence-alert error"><AlertCircle size={18} /> <span>{error}</span></div>}
      {success && <div className="presence-alert success"><CheckCircle2 size={18} /> <span>{success}</span></div>}

      <section className="presence-metrics">
        <article className="presence-metric-card">
          <div className="presence-metric-icon total"><ClipboardCheck size={21} /></div>
          <div><span>Total enregistré</span><strong>{presences.length}</strong></div>
        </article>
        <article className="presence-metric-card">
          <div className="presence-metric-icon present"><CheckCircle2 size={21} /></div>
          <div><span>Présents</span><strong>{totalPresent}</strong></div>
        </article>
        <article className="presence-metric-card">
          <div className="presence-metric-icon absent"><XCircle size={21} /></div>
          <div><span>Absents</span><strong>{totalAbsent}</strong></div>
        </article>
        <article className="presence-metric-card">
          <div className="presence-metric-icon sessions"><CalendarDays size={21} /></div>
          <div><span>Sessions disponibles</span><strong>{sessions.length}</strong></div>
        </article>
      </section>

      {showForm && (
        <section className="presence-form-card">
          <div className="presence-form-heading">
            <div>
              <span className="presences-eyebrow">{editingId === null ? 'NOUVEL ENREGISTREMENT' : 'MODIFICATION'}</span>
              <h2>{editingId === null ? 'Enregistrer une présence' : 'Modifier la présence'}</h2>
            </div>
            <button className="presence-icon-button" type="button" onClick={() => setShowForm(false)} aria-label="Fermer le formulaire"><X size={20} /></button>
          </div>
          <form onSubmit={handleSubmit} className="presence-form">
            <label>
              Participant <span>*</span>
              <select value={form.participantId} onChange={(event) => setForm({ ...form, participantId: event.target.value })} required>
                <option value="">Sélectionner un participant</option>
                {participants.map((participant) => <option key={participant.id} value={participant.id}>{participant.label}</option>)}
              </select>
            </label>
            <label>
              Session <span>*</span>
              <select value={form.sessionId} onChange={(event) => setForm({ ...form, sessionId: event.target.value })} required>
                <option value="">Sélectionner une session</option>
                {sessions.map((session) => <option key={session.id} value={session.id}>{sessionLabel(session.id)}</option>)}
              </select>
            </label>
            <label>
              Statut <span>*</span>
              <select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as PresenceStatus })}>
                <option value="PRESENT">Présent</option>
                <option value="ABSENT">Absent</option>
              </select>
            </label>
            <label className="presence-observation-field">
              Observation
              <textarea rows={3} maxLength={500} value={form.observation} onChange={(event) => setForm({ ...form, observation: event.target.value })} placeholder="Ajouter une remarque (facultatif)" />
            </label>
            <div className="presence-form-actions">
              <button className="presence-button secondary" type="button" onClick={() => { setShowForm(false); setForm(emptyForm); }}>Annuler</button>
              <button className="presence-button primary" type="submit" disabled={saving || participants.length === 0 || sessions.length === 0}>
                {saving ? <RefreshCw size={16} className="presence-spin" /> : <CheckCircle2 size={16} />}
                {saving ? 'Enregistrement...' : editingId === null ? 'Enregistrer' : 'Sauvegarder les modifications'}
              </button>
            </div>
            {(participants.length === 0 || sessions.length === 0) && (
              <p className="presence-form-hint">Pour enregistrer une présence, il faut au moins un participant et une session déjà créés.</p>
            )}
          </form>
        </section>
      )}

      <section className="presence-table-card">
        <div className="presence-table-heading">
          <div><h2>Historique des présences</h2><p>Liste des présences et absences enregistrées.</p></div>
          <span className="presence-count">{filteredPresences.length} résultat(s)</span>
        </div>
        <div className="presence-filters">
          <div className="presence-search"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher un participant, une session..." /></div>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filtrer par statut">
            <option value="TOUS">Tous les statuts</option>
            <option value="PRESENT">Présents</option>
            <option value="ABSENT">Absents</option>
          </select>
          <select value={sessionFilter} onChange={(event) => setSessionFilter(event.target.value)} aria-label="Filtrer par session">
            <option value="TOUTES">Toutes les sessions</option>
            {sessions.map((session) => <option key={session.id} value={session.id}>{sessionLabel(session.id)}</option>)}
          </select>
        </div>

        {loading ? (
          <div className="presence-empty"><RefreshCw size={22} className="presence-spin" /> Chargement des présences...</div>
        ) : filteredPresences.length === 0 ? (
          <div className="presence-empty"><ClipboardCheck size={30} /><strong>Aucune présence trouvée</strong><span>Enregistrez une présence ou modifiez les filtres de recherche.</span></div>
        ) : (
          <div className="presence-table-scroll">
            <table className="presence-table">
              <thead><tr><th>Participant</th><th>Session</th><th>Statut</th><th>Observation</th><th className="presence-actions-column">Actions</th></tr></thead>
              <tbody>
                {filteredPresences.map((presence) => (
                  <tr key={presence.id}>
                    <td><div className="presence-person"><span className="presence-person-avatar"><UserRound size={17} /></span><strong>{participantNames.get(presence.participantId) ?? `Participant #${presence.participantId}`}</strong></div></td>
                    <td><span className="presence-session-label">{sessionLabel(presence.sessionId)}</span></td>
                    <td><span className={`presence-status ${presence.status === 'PRESENT' ? 'is-present' : 'is-absent'}`}>{presence.status === 'PRESENT' ? <CheckCircle2 size={14} /> : <XCircle size={14} />}{presence.status === 'PRESENT' ? 'Présent' : 'Absent'}</span></td>
                    <td className="presence-observation-cell">{presence.observation || '—'}</td>
                    <td><div className="presence-row-actions">
                      <button className="presence-icon-button edit" type="button" onClick={() => openEditForm(presence)} aria-label="Modifier"><Edit3 size={16} /></button>
                      <button className="presence-icon-button delete" type="button" onClick={() => void handleDelete(presence)} aria-label="Supprimer"><Trash2 size={16} /></button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <footer className="presence-footer">Youth Computing · Gestion et suivi des présences</footer>
    </section>
  );
}
