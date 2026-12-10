import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
  CalendarDays,
  X,
  XCircle,
} from 'lucide-react';
import './InscriptionsPage.css';

type ParticipantOption = {
  id: number;
  nomComplet: string;
  email: string;
};

type ActiviteOption = {
  id: number;
  titre: string;
  dateDebut: string;
};

type Inscription = {
  id: number;
  idParticipant: number;
  idActivite: number;
  dateInscription: string;
  statut: string;
  participantNom: string;
  activiteTitre: string;
};

type InscriptionForm = {
  idParticipant: string;
  idActivite: string;
  statut: string;
};

const API_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
const STATUSES = ['EN_ATTENTE', 'CONFIRMEE', 'ANNULEE'] as const;

const emptyForm = (): InscriptionForm => ({
  idParticipant: '',
  idActivite: '',
  statut: 'EN_ATTENTE',
});

function pick(item: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    if (item[key] !== undefined && item[key] !== null) return item[key];
  }
  return '';
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object'
    ? value as Record<string, unknown>
    : {};
}

function extractRows(payload: unknown, collectionName?: string): unknown[] {
  if (Array.isArray(payload)) return payload;
  const record = asRecord(payload);
  if (Array.isArray(record.data)) return record.data;
  if (Array.isArray(record.items)) return record.items;
  if (collectionName && Array.isArray(record[collectionName])) {
    return record[collectionName] as unknown[];
  }
  return [];
}

async function readResponse(response: Response): Promise<unknown> {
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
    const record = body && typeof body === 'object'
      ? body as Record<string, unknown>
      : null;
    const message = record?.message ?? record?.error ?? body;
    throw new Error(
      Array.isArray(message)
        ? message.join(', ')
        : String(message || `Erreur HTTP ${response.status}`),
    );
  }

  return body;
}

function normalizeParticipant(value: unknown): ParticipantOption {
  const item = asRecord(value);
  const id = Number(pick(item, 'idParticipant', 'id_participant', 'id'));
  const prenom = String(pick(item, 'prenom', 'prénom', 'firstName', 'first_name'));
  const nom = String(pick(item, 'nom', 'lastName', 'last_name'));
  return {
    id,
    nomComplet: `${prenom} ${nom}`.trim() || `Participant #${id}`,
    email: String(pick(item, 'email', 'courriel')),
  };
}

function normalizeActivite(value: unknown): ActiviteOption {
  const item = asRecord(value);
  const id = Number(pick(item, 'idActivite', 'id_activite', 'id'));
  return {
    id,
    titre: String(pick(item, 'titre', 'title', 'nom')) || `Activité #${id}`,
    dateDebut: String(pick(item, 'dateDebut', 'date_debut')).slice(0, 10),
  };
}

function normalizeInscription(value: unknown): Inscription {
  const item = asRecord(value);
  const participant = asRecord(pick(item, 'participant', 'Participant'));
  const activite = asRecord(pick(item, 'activite', 'Activite', 'activity'));
  const idParticipant = Number(pick(item, 'idParticipant', 'id_participant'));
  const idActivite = Number(pick(item, 'idActivite', 'id_activite'));
  const id = Number(pick(item, 'idInscription', 'id_inscription', 'id'));

  const participantPrenom = String(pick(participant, 'prenom', 'firstName', 'first_name'));
  const participantNom = String(pick(participant, 'nom', 'lastName', 'last_name'));
  const participantLabel = `${participantPrenom} ${participantNom}`.trim();

  return {
    id,
    idParticipant,
    idActivite,
    dateInscription: String(pick(item, 'dateInscription', 'date_inscription', 'createdAt', 'created_at')),
    statut: String(pick(item, 'statutInscription', 'statut_inscription', 'statut', 'status')) || 'EN_ATTENTE',
    participantNom: participantLabel,
    activiteTitre: String(pick(activite, 'titre', 'title', 'nom')),
  };
}

function displayDate(value: string): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' }).format(date);
}

function statusLabel(status: string): string {
  const labels: Record<string, string> = {
    EN_ATTENTE: 'En attente',
    CONFIRMEE: 'Confirmée',
    CONFIRMÉE: 'Confirmée',
    ANNULEE: 'Annulée',
    ANNULÉE: 'Annulée',
  };
  return labels[status.toUpperCase()] ?? status.replaceAll('_', ' ');
}

function statusClass(status: string): string {
  const normalized = status.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (normalized === 'CONFIRMEE') return 'inscriptions-status-confirmed';
  if (normalized === 'ANNULEE') return 'inscriptions-status-cancelled';
  return 'inscriptions-status-pending';
}

function isPendingStatus(status: string): boolean {
  return status.trim().toUpperCase() === 'EN_ATTENTE';
}

function toForm(item: Inscription): InscriptionForm {
  return {
    idParticipant: String(item.idParticipant || ''),
    idActivite: String(item.idActivite || ''),
    statut: item.statut || 'EN_ATTENTE',
  };
}

export default function InscriptionsPage() {
  const [inscriptions, setInscriptions] = useState<Inscription[]>([]);
  const [participants, setParticipants] = useState<ParticipantOption[]>([]);
  const [activites, setActivites] = useState<ActiviteOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('TOUS');
  const [activityFilter, setActivityFilter] = useState('TOUTES');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<InscriptionForm>(emptyForm);
  const [statusField, setStatusField] = useState('statutInscription');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [inscriptionsResponse, participantsResponse, activitesResponse] = await Promise.all([
        fetch(`${API_URL}/inscriptions`, { headers: { Accept: 'application/json' } }),
        fetch(`${API_URL}/participants`, { headers: { Accept: 'application/json' } }),
        fetch(`${API_URL}/activites`, { headers: { Accept: 'application/json' } }),
      ]);

      const [inscriptionsPayload, participantsPayload, activitesPayload] = await Promise.all([
        readResponse(inscriptionsResponse),
        readResponse(participantsResponse),
        readResponse(activitesResponse),
      ]);

      const inscriptionRows = extractRows(inscriptionsPayload, 'inscriptions');
      const participantRows = extractRows(participantsPayload, 'participants');
      const activiteRows = extractRows(activitesPayload, 'activites');

      // Le contrôleur NestJS des inscriptions attend les identifiants
      // au format snake_case dans le corps des requêtes.
      // Le statut est détecté à partir des inscriptions déjà enregistrées.
      const firstInscription = asRecord(inscriptionRows[0]);
      const detectedStatusKey = [
        'statut_inscription',
        'statutInscription',
        'statut',
        'status',
      ].find((key) => Object.prototype.hasOwnProperty.call(firstInscription, key));
      setStatusField(detectedStatusKey ?? 'statut_inscription');

      const normalizedParticipants = participantRows
        .map(normalizeParticipant)
        .filter((item) => Number.isFinite(item.id) && item.id > 0);
      const normalizedActivites = activiteRows
        .map(normalizeActivite)
        .filter((item) => Number.isFinite(item.id) && item.id > 0);

      setParticipants(normalizedParticipants);
      setActivites(normalizedActivites);

      const participantMap = new Map(normalizedParticipants.map((item) => [item.id, item.nomComplet]));
      const activityMap = new Map(normalizedActivites.map((item) => [item.id, item.titre]));

      setInscriptions(inscriptionRows
        .map(normalizeInscription)
        .filter((item) => Number.isFinite(item.id) && item.id > 0)
        .map((item) => ({
          ...item,
          participantNom: item.participantNom || participantMap.get(item.idParticipant) || `Participant #${item.idParticipant}`,
          activiteTitre: item.activiteTitre || activityMap.get(item.idActivite) || `Activité #${item.idActivite}`,
        })));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les inscriptions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredInscriptions = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('fr');
    return inscriptions.filter((item) => {
      const matchesSearch = !query || [
        item.participantNom,
        item.activiteTitre,
        String(item.id),
        String(item.idParticipant),
      ].some((value) => value.toLocaleLowerCase('fr').includes(query));
      const matchesStatus = statusFilter === 'TOUS' || item.statut.toUpperCase() === statusFilter;
      const matchesActivity = activityFilter === 'TOUTES' || String(item.idActivite) === activityFilter;
      return matchesSearch && matchesStatus && matchesActivity;
    });
  }, [inscriptions, search, statusFilter, activityFilter]);

  const pendingCount = inscriptions.filter((item) => item.statut.toUpperCase() === 'EN_ATTENTE').length;
  const confirmedCount = inscriptions.filter((item) => ['CONFIRMEE', 'CONFIRMÉE'].includes(item.statut.toUpperCase())).length;

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm());
    setError('');
    setNotice('');
    setModalOpen(true);
  };

  const openEdit = (item: Inscription) => {
    setEditingId(item.id);
    setForm(toForm(item));
    setError('');
    setNotice('');
    setModalOpen(true);
  };

  const closeModal = () => {
    if (!saving) setModalOpen(false);
  };

  const updateField = (field: keyof InscriptionForm, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const makePayload = () => {
    // Important : le contrôleur NestJS lit les identifiants en snake_case.
    // Ne pas déduire le format à partir de la liste des inscriptions :
    // cette liste peut être vide lors de la première création.
    const payload: Record<string, unknown> = {
      id_participant: Number(form.idParticipant),
      id_activite: Number(form.idActivite),
    };

    // À la création, le backend initialise normalement le statut EN_ATTENTE.
    // On omet ce champ par défaut pour rester compatible avec le POST déjà testé.
    // Lorsqu'un autre statut est choisi, ou pendant une modification, on l'envoie.
    if (editingId !== null || form.statut !== 'EN_ATTENTE') {
      payload[statusField] = form.statut;
    }
    return payload;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setNotice('');

    if (!form.idParticipant || !form.idActivite) {
      setError('Sélectionne un participant et une activité.');
      return;
    }
    if (!participants.some((item) => item.id === Number(form.idParticipant))) {
      setError('Le participant sélectionné n’existe plus. Actualise la page.');
      return;
    }
    if (!activites.some((item) => item.id === Number(form.idActivite))) {
      setError('L’activité sélectionnée n’existe plus. Actualise la page.');
      return;
    }

    setSaving(true);
    try {
      const payload = makePayload();
      const url = editingId === null
        ? `${API_URL}/inscriptions`
        : `${API_URL}/inscriptions/${editingId}`;
      const response = await fetch(url, {
        method: editingId === null ? 'POST' : 'PUT',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      await readResponse(response);
      setModalOpen(false);
      setNotice(editingId === null ? 'Inscription créée avec succès.' : 'Inscription modifiée avec succès.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Une erreur est survenue lors de l’enregistrement.');
    } finally {
      setSaving(false);
    }
  };

  const handleReview = async (item: Inscription, nextStatus: 'CONFIRMEE' | 'ANNULEE') => {
    if (!isPendingStatus(item.statut)) return;

    const actionLabel = nextStatus === 'CONFIRMEE' ? 'confirmer' : 'refuser';
    const question = nextStatus === 'CONFIRMEE'
      ? `Confirmer l'inscription de ${item.participantNom} à « ${item.activiteTitre} » ?`
      : `Refuser l'inscription de ${item.participantNom} à « ${item.activiteTitre} » ?`;

    if (!window.confirm(question)) return;

    setError('');
    setNotice('');
    setUpdatingId(item.id);

    try {
      // Le backend existant utilise PUT /inscriptions/:id pour modifier
      // une inscription. On conserve les deux clés étrangères et on ne
      // change que le statut de validation.
      const payload: Record<string, unknown> = {
        id_participant: item.idParticipant,
        id_activite: item.idActivite,
        [statusField]: nextStatus,
      };

      const response = await fetch(`${API_URL}/inscriptions/${item.id}`, {
        method: 'PUT',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      await readResponse(response);

      setNotice(nextStatus === 'CONFIRMEE'
        ? `Inscription de ${item.participantNom} confirmée.`
        : `Inscription de ${item.participantNom} refusée.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Impossible de ${actionLabel} cette inscription.`);
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDelete = async (item: Inscription) => {
    const confirmed = window.confirm(
      `Supprimer l’inscription de ${item.participantNom} à « ${item.activiteTitre} » ?`,
    );
    if (!confirmed) return;

    setError('');
    setNotice('');
    try {
      const response = await fetch(`${API_URL}/inscriptions/${item.id}`, {
        method: 'DELETE',
        headers: { Accept: 'application/json' },
      });
      await readResponse(response);
      setNotice('Inscription supprimée avec succès.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de supprimer cette inscription.');
    }
  };

  return (
    <section className="inscriptions-page">
      <div className="inscriptions-heading">
        <div>
          <div className="inscriptions-eyebrow">GESTION OPÉRATIONNELLE</div>
          <h1>Gestion des inscriptions</h1>
          <p>Examinez les demandes des visiteurs, puis confirmez ou refusez chaque inscription.</p>
        </div>
        <div className="inscriptions-heading-actions">
          <button className="inscriptions-button inscriptions-button-secondary" type="button" onClick={() => void loadData()} disabled={loading}>
            <RefreshCw size={16} className={loading ? 'inscriptions-spin' : ''} />
            Actualiser
          </button>
          <button className="inscriptions-button inscriptions-button-primary" type="button" onClick={openCreate} disabled={participants.length === 0 || activites.length === 0}>
            <Plus size={17} /> Nouvelle inscription
          </button>
        </div>
      </div>

      {error && (
        <div className="inscriptions-alert inscriptions-alert-error" role="alert">
          <AlertCircle size={18} /> <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="inscriptions-alert inscriptions-alert-success" role="status">
          <CheckCircle2 size={18} /> <span>{notice}</span>
        </div>
      )}

      <div className="inscriptions-stats">
        <article className="inscriptions-stat-card">
          <div className="inscriptions-stat-icon total"><ClipboardList size={21} /></div>
          <div><span>Total des inscriptions</span><strong>{inscriptions.length}</strong></div>
        </article>
        <article className="inscriptions-stat-card">
          <div className="inscriptions-stat-icon pending"><CalendarDays size={21} /></div>
          <div><span>En attente</span><strong>{pendingCount}</strong></div>
        </article>
        <article className="inscriptions-stat-card">
          <div className="inscriptions-stat-icon confirmed"><CheckCircle2 size={21} /></div>
          <div><span>Confirmées</span><strong>{confirmedCount}</strong></div>
        </article>
      </div>

      {pendingCount > 0 && (
        <div className="inscriptions-alert inscriptions-alert-info" role="status">
          <CalendarDays size={18} />
          <span>
            {pendingCount} demande(s) en attente de validation. Utilisez les boutons ✓ pour confirmer ou ✕ pour refuser.
          </span>
        </div>
      )}

      {(participants.length === 0 || activites.length === 0) && !loading && (
        <div className="inscriptions-alert inscriptions-alert-info">
          <AlertCircle size={18} />
          <span>
            Pour créer une inscription, il faut au moins un participant et une activité enregistrés.
            {participants.length === 0 ? ' Aucun participant disponible.' : ''}
            {activites.length === 0 ? ' Aucune activité disponible.' : ''}
          </span>
        </div>
      )}

      <div className="inscriptions-panel">
        <div className="inscriptions-panel-top">
          <div>
            <h2>Liste des inscriptions</h2>
            <p>{filteredInscriptions.length} résultat(s) sur {inscriptions.length} inscription(s)</p>
          </div>
          <div className="inscriptions-filters">
            <label className="inscriptions-search">
              <Search size={16} />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Participant, activité, ID..." />
            </label>
            <select aria-label="Filtrer par statut" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="TOUS">Tous les statuts</option>
              {STATUSES.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}
            </select>
            <select aria-label="Filtrer par activité" value={activityFilter} onChange={(event) => setActivityFilter(event.target.value)}>
              <option value="TOUTES">Toutes les activités</option>
              {activites.map((activity) => <option key={activity.id} value={String(activity.id)}>{activity.titre}</option>)}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="inscriptions-empty"><RefreshCw size={22} className="inscriptions-spin" /><strong>Chargement des inscriptions...</strong></div>
        ) : filteredInscriptions.length === 0 ? (
          <div className="inscriptions-empty">
            <ClipboardList size={30} />
            <strong>{inscriptions.length === 0 ? 'Aucune inscription enregistrée' : 'Aucun résultat'}</strong>
            <span>{inscriptions.length === 0 ? 'Crée la première inscription avec le bouton « Nouvelle inscription ».' : 'Modifie les critères de recherche ou les filtres.'}</span>
          </div>
        ) : (
          <div className="inscriptions-table-wrap">
            <table className="inscriptions-table">
              <thead>
                <tr>
                  <th>Référence</th>
                  <th>Participant</th>
                  <th>Activité</th>
                  <th>Date d’inscription</th>
                  <th>Statut</th>
                  <th className="inscriptions-actions-col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredInscriptions.map((item) => (
                  <tr key={item.id}>
                    <td><span className="inscriptions-reference">INS-{String(item.id).padStart(4, '0')}</span></td>
                    <td><div className="inscriptions-person"><span className="inscriptions-avatar"><Users size={15} /></span><div><strong>{item.participantNom}</strong><small>ID participant : {item.idParticipant || '—'}</small></div></div></td>
                    <td><strong className="inscriptions-activity">{item.activiteTitre}</strong><small className="inscriptions-muted">ID activité : {item.idActivite || '—'}</small></td>
                    <td>{displayDate(item.dateInscription)}</td>
                    <td><span className={`inscriptions-status ${statusClass(item.statut)}`}>{statusLabel(item.statut)}</span></td>
                    <td className="inscriptions-actions-col"><div className="inscriptions-row-actions">
                      {isPendingStatus(item.statut) && (
                        <>
                          <button
                            className="inscriptions-icon-button success"
                            type="button"
                            aria-label={`Confirmer l'inscription ${item.id}`}
                            title="Confirmer la demande"
                            onClick={() => void handleReview(item, 'CONFIRMEE')}
                            disabled={updatingId !== null}
                          >
                            {updatingId === item.id ? <RefreshCw size={16} className="inscriptions-spin" /> : <CheckCircle2 size={16} />}
                          </button>
                          <button
                            className="inscriptions-icon-button danger"
                            type="button"
                            aria-label={`Refuser l'inscription ${item.id}`}
                            title="Refuser la demande"
                            onClick={() => void handleReview(item, 'ANNULEE')}
                            disabled={updatingId !== null}
                          >
                            <XCircle size={16} />
                          </button>
                        </>
                      )}
                      <button className="inscriptions-icon-button" type="button" aria-label={`Modifier l'inscription ${item.id}`} title="Modifier" onClick={() => openEdit(item)} disabled={updatingId !== null}><Pencil size={16} /></button>
                      <button className="inscriptions-icon-button danger" type="button" aria-label={`Supprimer l'inscription ${item.id}`} title="Supprimer" onClick={() => void handleDelete(item)} disabled={updatingId !== null}><Trash2 size={16} /></button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="inscriptions-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeModal(); }}>
          <section className="inscriptions-modal" role="dialog" aria-modal="true" aria-labelledby="inscriptions-modal-title">
            <header className="inscriptions-modal-header">
              <div><h2 id="inscriptions-modal-title">{editingId === null ? 'Nouvelle inscription' : 'Modifier l’inscription'}</h2><p>Renseigne le participant, l’activité et le statut.</p></div>
              <button className="inscriptions-icon-button" type="button" aria-label="Fermer" onClick={closeModal} disabled={saving}><X size={18} /></button>
            </header>
            <form className="inscriptions-form" onSubmit={(event) => void handleSubmit(event)}>
              <div className="inscriptions-form-grid">
                <label className="inscriptions-field full"><span>Participant *</span>
                  <select required value={form.idParticipant} onChange={(event) => updateField('idParticipant', event.target.value)}>
                    <option value="">Sélectionner un participant</option>
                    {participants.map((participant) => <option key={participant.id} value={String(participant.id)}>{participant.nomComplet}{participant.email ? ` — ${participant.email}` : ''}</option>)}
                  </select>
                </label>
                <label className="inscriptions-field full"><span>Activité *</span>
                  <select required value={form.idActivite} onChange={(event) => updateField('idActivite', event.target.value)}>
                    <option value="">Sélectionner une activité</option>
                    {activites.map((activity) => <option key={activity.id} value={String(activity.id)}>{activity.titre}{activity.dateDebut ? ` — ${displayDate(activity.dateDebut)}` : ''}</option>)}
                  </select>
                </label>
                <label className="inscriptions-field full"><span>Statut de l’inscription *</span>
                  <select required value={form.statut} onChange={(event) => updateField('statut', event.target.value)}>
                    {STATUSES.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}
                  </select>
                </label>
              </div>
              <p className="inscriptions-form-note">La date d’inscription est enregistrée automatiquement par le backend lors de la création.</p>
              <div className="inscriptions-modal-footer">
                <button className="inscriptions-button inscriptions-button-secondary" type="button" onClick={closeModal} disabled={saving}>Annuler</button>
                <button className="inscriptions-button inscriptions-button-primary" type="submit" disabled={saving}>
                  {saving ? <RefreshCw size={16} className="inscriptions-spin" /> : <Plus size={16} />}
                  {saving ? 'Enregistrement...' : editingId === null ? 'Créer l’inscription' : 'Enregistrer les modifications'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
