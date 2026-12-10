import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Briefcase,
  Building2,
  Edit3,
  Link2,
  Mail,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Unlink,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import './IntervenantsPage.css';

type ApiRecord = Record<string, unknown>;

interface IntervenantRow {
  id: number;
  nom: string;
  prenom: string;
  fonction: string;
  organisme: string;
  email: string;
  telephone: string;
}

interface ActivityOption {
  id: number;
  titre: string;
}

interface ActivityLink {
  activityId: number;
  intervenantId: number;
}

interface IntervenantForm {
  nom: string;
  prenom: string;
  fonction: string;
  organisme: string;
  email: string;
  telephone: string;
}

const emptyForm: IntervenantForm = {
  nom: '',
  prenom: '',
  fonction: '',
  organisme: '',
  email: '',
  telephone: '',
};

const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

function asRecord(value: unknown): ApiRecord {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as ApiRecord)
    : {};
}

function firstValue(record: ApiRecord, keys: string[]): unknown {
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null) return record[key];
  }
  return undefined;
}

function asText(value: unknown): string {
  return value === undefined || value === null ? '' : String(value);
}

function asNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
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

function normalizeIntervenants(items: unknown[]): IntervenantRow[] {
  return items.map((item) => {
    const row = asRecord(item);
    return {
      id: asNumber(firstValue(row, ['idIntervenant', 'id_intervenant', 'id'])),
      nom: asText(firstValue(row, ['nom', 'name'])),
      prenom: asText(firstValue(row, ['prenom', 'prénom', 'firstName', 'first_name'])),
      fonction: asText(firstValue(row, ['fonction', 'poste', 'role'])),
      organisme: asText(firstValue(row, ['organisme', 'organisation', 'organization'])),
      email: asText(firstValue(row, ['email', 'mail'])),
      telephone: asText(firstValue(row, ['telephone', 'téléphone', 'phone'])),
    };
  }).filter((item) => item.id > 0);
}

function normalizeActivities(items: unknown[]): ActivityOption[] {
  return items.map((item) => {
    const row = asRecord(item);
    return {
      id: asNumber(firstValue(row, ['idActivite', 'id_activite', 'id'])),
      titre: asText(firstValue(row, ['titre', 'titreActivite', 'titre_activite', 'title', 'nom'])),
    };
  }).filter((item) => item.id > 0);
}

function normalizeLinks(items: unknown[]): ActivityLink[] {
  return items.map((item) => {
    const row = asRecord(item);
    return {
      activityId: asNumber(firstValue(row, ['idActivite', 'id_activite', 'activityId', 'activity_id'])),
      intervenantId: asNumber(firstValue(row, ['idIntervenant', 'id_intervenant', 'intervenantId', 'intervenant_id'])),
    };
  }).filter((item) => item.activityId > 0 && item.intervenantId > 0);
}

export default function IntervenantsPage() {
  const [intervenants, setIntervenants] = useState<IntervenantRow[]>([]);
  const [activities, setActivities] = useState<ActivityOption[]>([]);
  const [links, setLinks] = useState<ActivityLink[]>([]);
  const [form, setForm] = useState<IntervenantForm>(emptyForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [organismeFilter, setOrganismeFilter] = useState('TOUS');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [linkingId, setLinkingId] = useState<number | null>(null);
  const [selectedActivity, setSelectedActivity] = useState('');
  const [linkSaving, setLinkSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [intervenantData, activityData, linkData] = await Promise.all([
        apiRequest<unknown>('/intervenants'),
        apiRequest<unknown>('/activites'),
        apiRequest<unknown>('/activite-intervenants'),
      ]);
      setIntervenants(normalizeIntervenants(extractRows(intervenantData)));
      setActivities(normalizeActivities(extractRows(activityData)));
      setLinks(normalizeLinks(extractRows(linkData)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les intervenants.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activityNames = useMemo(
    () => new Map(activities.map((activity) => [activity.id, activity.titre || `Activité #${activity.id}`])),
    [activities],
  );

  const organisations = useMemo(
    () => Array.from(new Set(intervenants.map((item) => item.organisme).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'fr')),
    [intervenants],
  );

  const filteredIntervenants = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('fr');
    return intervenants.filter((item) => {
      const fullName = `${item.prenom} ${item.nom}`.toLocaleLowerCase('fr');
      const matchesSearch = !query || [
        fullName,
        item.nom,
        item.prenom,
        item.fonction,
        item.organisme,
        item.email,
        item.telephone,
      ].some((value) => value.toLocaleLowerCase('fr').includes(query));
      const matchesOrganisation = organismeFilter === 'TOUS' || item.organisme === organismeFilter;
      return matchesSearch && matchesOrganisation;
    });
  }, [intervenants, search, organismeFilter]);

  const linksForIntervenant = (id: number) => links.filter((link) => link.intervenantId === id);

  const resetForm = () => {
    setForm(emptyForm);
    setEditingId(null);
    setShowForm(false);
  };

  const openCreate = () => {
    setError('');
    setSuccess('');
    setEditingId(null);
    setForm(emptyForm);
    setShowForm(true);
  };

  const openEdit = (item: IntervenantRow) => {
    setError('');
    setSuccess('');
    setEditingId(item.id);
    setForm({
      nom: item.nom,
      prenom: item.prenom,
      fonction: item.fonction,
      organisme: item.organisme,
      email: item.email,
      telephone: item.telephone,
    });
    setShowForm(true);
  };

  const handleSave = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.nom.trim() || !form.prenom.trim()) {
      setError('Le nom et le prénom sont obligatoires.');
      return;
    }

    setSaving(true);
    setError('');
    setSuccess('');
    const payload = {
      nom: form.nom.trim(),
      prenom: form.prenom.trim(),
      fonction: form.fonction.trim() || null,
      organisme: form.organisme.trim() || null,
      email: form.email.trim() || null,
      telephone: form.telephone.trim() || null,
    };

    try {
      if (editingId !== null) {
        await apiRequest(`/intervenants/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setSuccess('Intervenant modifié avec succès.');
      } else {
        await apiRequest('/intervenants', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setSuccess('Intervenant ajouté avec succès.');
      }
      resetForm();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’enregistrer cet intervenant.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: IntervenantRow) => {
    const confirmed = window.confirm(`Supprimer ${item.prenom} ${item.nom} ? Les associations avec les activités peuvent empêcher cette suppression.`);
    if (!confirmed) return;

    setError('');
    setSuccess('');
    try {
      await apiRequest(`/intervenants/${item.id}`, { method: 'DELETE' });
      setSuccess('Intervenant supprimé avec succès.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de supprimer cet intervenant.');
    }
  };

  const openLinks = (item: IntervenantRow) => {
    setError('');
    setSuccess('');
    setLinkingId(item.id);
    setSelectedActivity('');
  };

  const handleAddLink = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (linkingId === null || !selectedActivity) {
      setError('Sélectionne une activité avant de créer l’association.');
      return;
    }

    const activityId = Number(selectedActivity);
    const alreadyLinked = links.some(
      (link) => link.activityId === activityId && link.intervenantId === linkingId,
    );
    if (alreadyLinked) {
      setError('Cet intervenant est déjà associé à cette activité.');
      return;
    }

    setLinkSaving(true);
    setError('');
    setSuccess('');
    try {
      // Le contrôleur ActiviteIntervenantsController attend ces deux identifiants en camelCase.
      await apiRequest('/activite-intervenants', {
        method: 'POST',
        body: JSON.stringify({
          idActivite: activityId,
          idIntervenant: linkingId,
        }),
      });
      setSuccess('Association ajoutée avec succès.');
      setSelectedActivity('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de créer cette association.');
    } finally {
      setLinkSaving(false);
    }
  };

  const handleRemoveLink = async (activityId: number, intervenantId: number) => {
    const activityName = activityNames.get(activityId) ?? `Activité #${activityId}`;
    if (!window.confirm(`Retirer l’association avec « ${activityName} » ?`)) return;

    setError('');
    setSuccess('');
    try {
      await apiRequest(`/activite-intervenants/${activityId}/${intervenantId}`, {
        method: 'DELETE',
      });
      setSuccess('Association supprimée avec succès.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de supprimer cette association.');
    }
  };

  const linkedActivityIds = linkingId === null
    ? []
    : linksForIntervenant(linkingId).map((link) => link.activityId);
  const availableActivities = activities.filter((activity) => !linkedActivityIds.includes(activity.id));
  const activeIntervenant = intervenants.find((item) => item.id === linkingId);

  return (
    <div className="intervenants-page">
      <div className="intervenants-page-heading">
        <div>
          <span className="intervenants-eyebrow">GESTION DES RESSOURCES HUMAINES</span>
          <h2>Gestion des intervenants</h2>
          <p>Gérez les formateurs, partenaires et intervenants associés aux activités.</p>
        </div>
        <div className="intervenants-heading-actions">
          <button className="intervenants-secondary-button" type="button" onClick={() => void loadData()} disabled={loading}>
            <RefreshCw size={16} className={loading ? 'intervenants-spin' : ''} /> Actualiser
          </button>
          <button className="intervenants-primary-button" type="button" onClick={openCreate}>
            <Plus size={17} /> Nouvel intervenant
          </button>
        </div>
      </div>

      {error && (
        <div className="intervenants-alert intervenants-alert-error">
          <AlertCircle size={18} /> <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="intervenants-alert intervenants-alert-success">
          <Users size={18} /> <span>{success}</span>
        </div>
      )}

      <section className="intervenants-stats-grid">
        <article className="intervenants-stat-card">
          <span className="intervenants-stat-icon blue"><Users size={20} /></span>
          <div><strong>{intervenants.length}</strong><span>Intervenants enregistrés</span></div>
        </article>
        <article className="intervenants-stat-card">
          <span className="intervenants-stat-icon green"><Briefcase size={20} /></span>
          <div><strong>{links.length}</strong><span>Associations aux activités</span></div>
        </article>
        <article className="intervenants-stat-card">
          <span className="intervenants-stat-icon violet"><Building2 size={20} /></span>
          <div><strong>{organisations.length}</strong><span>Organismes représentés</span></div>
        </article>
      </section>

      <section className="intervenants-table-card">
        <div className="intervenants-toolbar">
          <label className="intervenants-search-box">
            <Search size={17} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Rechercher un intervenant, un organisme, un e-mail..."
            />
          </label>
          <select value={organismeFilter} onChange={(event) => setOrganismeFilter(event.target.value)} aria-label="Filtrer par organisme">
            <option value="TOUS">Tous les organismes</option>
            {organisations.map((organisation) => <option key={organisation} value={organisation}>{organisation}</option>)}
          </select>
        </div>

        <div className="intervenants-table-wrap">
          <table className="intervenants-table">
            <thead>
              <tr>
                <th>Intervenant</th>
                <th>Fonction / organisme</th>
                <th>Coordonnées</th>
                <th>Activités associées</th>
                <th className="intervenants-actions-head">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={5} className="intervenants-empty-cell">Chargement des intervenants...</td></tr>
              ) : filteredIntervenants.length === 0 ? (
                <tr><td colSpan={5} className="intervenants-empty-cell">Aucun intervenant trouvé.</td></tr>
              ) : filteredIntervenants.map((item) => {
                const itemLinks = linksForIntervenant(item.id);
                return (
                  <tr key={item.id}>
                    <td>
                      <div className="intervenants-person-cell">
                        <span className="intervenants-avatar"><UserRound size={18} /></span>
                        <div><strong>{item.prenom} {item.nom}</strong><small>ID : {item.id}</small></div>
                      </div>
                    </td>
                    <td>
                      <div className="intervenants-role-cell">
                        <strong>{item.fonction || 'Fonction non précisée'}</strong>
                        <small>{item.organisme || 'Organisme non précisé'}</small>
                      </div>
                    </td>
                    <td>
                      <div className="intervenants-contact-cell">
                        {item.email && <span><Mail size={13} /> {item.email}</span>}
                        {item.telephone && <span><Phone size={13} /> {item.telephone}</span>}
                        {!item.email && !item.telephone && <small>Coordonnées non renseignées</small>}
                      </div>
                    </td>
                    <td>
                      <div className="intervenants-badges">
                        {itemLinks.length === 0 ? <span className="intervenants-no-link">Aucune activité</span> : itemLinks.slice(0, 2).map((link) => (
                          <span className="intervenants-activity-badge" key={`${link.activityId}-${link.intervenantId}`}>
                            {activityNames.get(link.activityId) ?? `Activité #${link.activityId}`}
                          </span>
                        ))}
                        {itemLinks.length > 2 && <span className="intervenants-more-badge">+{itemLinks.length - 2}</span>}
                      </div>
                    </td>
                    <td>
                      <div className="intervenants-row-actions">
                        <button type="button" className="intervenants-action-link" title="Gérer les activités" aria-label={`Gérer les activités de ${item.prenom} ${item.nom}`} onClick={() => openLinks(item)}><Link2 size={15} /></button>
                        <button type="button" className="intervenants-action-edit" title="Modifier" aria-label={`Modifier ${item.prenom} ${item.nom}`} onClick={() => openEdit(item)}><Edit3 size={15} /></button>
                        <button type="button" className="intervenants-action-delete" title="Supprimer" aria-label={`Supprimer ${item.prenom} ${item.nom}`} onClick={() => void handleDelete(item)}><Trash2 size={15} /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="intervenants-table-footer">{filteredIntervenants.length} intervenant(s) affiché(s)</div>
      </section>

      {showForm && (
        <div className="intervenants-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) resetForm(); }}>
          <section className="intervenants-modal" role="dialog" aria-modal="true" aria-labelledby="intervenants-form-title">
            <div className="intervenants-modal-header">
              <div><span className="intervenants-eyebrow">FICHE INTERVENANT</span><h3 id="intervenants-form-title">{editingId !== null ? 'Modifier un intervenant' : 'Nouvel intervenant'}</h3></div>
              <button type="button" className="intervenants-icon-button" onClick={resetForm} aria-label="Fermer"><X size={18} /></button>
            </div>
            <form onSubmit={handleSave}>
              <div className="intervenants-form-grid">
                <label className="intervenants-form-field"><span>Nom *</span><input required value={form.nom} onChange={(event) => setForm({ ...form, nom: event.target.value })} placeholder="Nom" /></label>
                <label className="intervenants-form-field"><span>Prénom *</span><input required value={form.prenom} onChange={(event) => setForm({ ...form, prenom: event.target.value })} placeholder="Prénom" /></label>
                <label className="intervenants-form-field"><span>Fonction</span><input value={form.fonction} onChange={(event) => setForm({ ...form, fonction: event.target.value })} placeholder="Ex. Formateur" /></label>
                <label className="intervenants-form-field"><span>Organisme</span><input value={form.organisme} onChange={(event) => setForm({ ...form, organisme: event.target.value })} placeholder="Ex. Youth Computing" /></label>
                <label className="intervenants-form-field"><span>E-mail</span><input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="nom@exemple.com" /></label>
                <label className="intervenants-form-field"><span>Téléphone</span><input type="tel" value={form.telephone} onChange={(event) => setForm({ ...form, telephone: event.target.value })} placeholder="034 XX XXX XX" /></label>
              </div>
              <p className="intervenants-form-note">Les champs marqués d'un astérisque sont obligatoires.</p>
              <div className="intervenants-modal-actions">
                <button type="button" className="intervenants-secondary-button" onClick={resetForm}>Annuler</button>
                <button type="submit" className="intervenants-primary-button" disabled={saving}>{saving ? 'Enregistrement...' : editingId !== null ? 'Enregistrer les modifications' : 'Ajouter l’intervenant'}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {linkingId !== null && activeIntervenant && (
        <div className="intervenants-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setLinkingId(null); }}>
          <section className="intervenants-modal intervenants-links-modal" role="dialog" aria-modal="true" aria-labelledby="intervenants-links-title">
            <div className="intervenants-modal-header">
              <div><span className="intervenants-eyebrow">AFFECTATION AUX ACTIVITÉS</span><h3 id="intervenants-links-title">{activeIntervenant.prenom} {activeIntervenant.nom}</h3><p>Associez cet intervenant aux activités qu'il encadre.</p></div>
              <button type="button" className="intervenants-icon-button" onClick={() => setLinkingId(null)} aria-label="Fermer"><X size={18} /></button>
            </div>
            <form className="intervenants-link-form" onSubmit={handleAddLink}>
              <label className="intervenants-form-field"><span>Choisir une activité</span>
                <select value={selectedActivity} onChange={(event) => setSelectedActivity(event.target.value)} disabled={availableActivities.length === 0}>
                  <option value="">{availableActivities.length ? 'Sélectionner une activité' : 'Toutes les activités sont déjà associées'}</option>
                  {availableActivities.map((activity) => <option key={activity.id} value={String(activity.id)}>{activity.titre || `Activité #${activity.id}`}</option>)}
                </select>
              </label>
              <button type="submit" className="intervenants-primary-button" disabled={linkSaving || !selectedActivity}><Plus size={16} /> {linkSaving ? 'Association...' : 'Associer'}</button>
            </form>
            <div className="intervenants-linked-list">
              <h4>Activités associées</h4>
              {linksForIntervenant(linkingId).length === 0 ? (
                <p className="intervenants-form-note">Aucune activité n'est encore associée à cet intervenant.</p>
              ) : linksForIntervenant(linkingId).map((link) => (
                <div className="intervenants-linked-item" key={`${link.activityId}-${link.intervenantId}`}>
                  <span><Briefcase size={15} /> {activityNames.get(link.activityId) ?? `Activité #${link.activityId}`}</span>
                  <button type="button" className="intervenants-unlink-button" onClick={() => void handleRemoveLink(link.activityId, link.intervenantId)} title="Retirer l’association"><Unlink size={15} /> Retirer</button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
