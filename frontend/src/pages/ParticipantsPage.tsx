import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
  GraduationCap,
  Map,
  X,
  Mail,
  Phone,
} from 'lucide-react';
import './ParticipantsPage.css';

type Participant = {
  idParticipant: number;
  nom: string;
  prenom: string;
  sexe: string;
  dateNaissance: string;
  telephone: string;
  email: string;
  niveauEtude: string;
  profession: string;
  ville: string;
  region: string;
};

type ParticipantForm = Omit<Participant, 'idParticipant'>;

const API_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

const emptyForm = (): ParticipantForm => ({
  nom: '',
  prenom: '',
  sexe: '',
  dateNaissance: '',
  telephone: '',
  email: '',
  niveauEtude: '',
  profession: '',
  ville: '',
  region: '',
});

const pick = (item: Record<string, unknown>, ...keys: string[]): unknown => {
  for (const key of keys) {
    if (item[key] !== undefined && item[key] !== null) return item[key];
  }
  return '';
};

function normalizeParticipant(value: unknown): Participant {
  const item = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return {
    idParticipant: Number(pick(item, 'idParticipant', 'id_participant', 'id')),
    nom: String(pick(item, 'nom', 'lastName', 'last_name')),
    prenom: String(pick(item, 'prenom', 'prénom', 'firstName', 'first_name')),
    sexe: String(pick(item, 'sexe', 'gender')),
    dateNaissance: String(pick(item, 'dateNaissance', 'date_naissance', 'dateOfBirth')).slice(0, 10),
    telephone: String(pick(item, 'telephone', 'téléphone', 'phone')),
    email: String(pick(item, 'email', 'courriel')),
    niveauEtude: String(pick(item, 'niveauEtude', 'niveau_etude', 'educationLevel', 'education_level')),
    profession: String(pick(item, 'profession', 'emploi')),
    ville: String(pick(item, 'ville', 'city')),
    region: String(pick(item, 'region', 'région')),
  };
}

function extractRows(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    if (Array.isArray(record.data)) return record.data;
    if (Array.isArray(record.items)) return record.items;
    if (Array.isArray(record.participants)) return record.participants;
  }
  return [];
}

function makePayload(form: ParticipantForm, snakeCase: boolean) {
  const payload: Record<string, string> = {
    nom: form.nom.trim(),
    prenom: form.prenom.trim(),
    sexe: form.sexe.trim(),
    telephone: form.telephone.trim(),
    email: form.email.trim(),
    profession: form.profession.trim(),
    ville: form.ville.trim(),
    region: form.region.trim(),
  };

  if (snakeCase) {
    payload.niveau_etude = form.niveauEtude.trim();
    if (form.dateNaissance) payload.date_naissance = form.dateNaissance;
  } else {
    payload.niveauEtude = form.niveauEtude.trim();
    if (form.dateNaissance) payload.dateNaissance = form.dateNaissance;
  }

  return payload;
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
    throw new Error(
      Array.isArray(message)
        ? message.join(', ')
        : String(message || `Erreur HTTP ${response.status}`),
    );
  }
  return body;
}

/*function displayDate(value: string) {
  if (!value) return '—';
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('fr-FR').format(date);
}*/

function calculateAge(value: string): string {
  if (!value) return '—';
  const birth = new Date(`${value}T00:00:00`);
  if (Number.isNaN(birth.getTime())) return '—';
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const beforeBirthday = today.getMonth() < birth.getMonth() ||
    (today.getMonth() === birth.getMonth() && today.getDate() < birth.getDate());
  if (beforeBirthday) age -= 1;
  return age >= 0 ? `${age} ans` : '—';
}

function toForm(participant: Participant): ParticipantForm {
  return {
    nom: participant.nom,
    prenom: participant.prenom,
    sexe: participant.sexe,
    dateNaissance: participant.dateNaissance,
    telephone: participant.telephone,
    email: participant.email,
    niveauEtude: participant.niveauEtude,
    profession: participant.profession,
    ville: participant.ville,
    region: participant.region,
  };
}

export default function ParticipantsPage() {
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [sexFilter, setSexFilter] = useState('TOUS');
  const [regionFilter, setRegionFilter] = useState('TOUTES');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<ParticipantForm>(emptyForm);
  const [snakeCase, setSnakeCase] = useState(false);

  const loadParticipants = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`${API_URL}/participants`, {
        headers: { Accept: 'application/json' },
      });
      const payload = await readResponse(response);
      const rows = extractRows(payload);
      if (rows.length > 0 && rows[0] && typeof rows[0] === 'object') {
        const first = rows[0] as Record<string, unknown>;
        setSnakeCase(Object.keys(first).some((key) => key.includes('_')));
      }
      setParticipants(
        rows.map(normalizeParticipant).filter((participant) => Number.isFinite(participant.idParticipant)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les participants.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadParticipants();
  }, [loadParticipants]);

  const filteredParticipants = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('fr');
    return participants.filter((participant) => {
      const fullName = `${participant.prenom} ${participant.nom}`;
      const matchesSearch = !query || [
        fullName,
        participant.nom,
        participant.prenom,
        participant.email,
        participant.telephone,
        participant.ville,
        participant.region,
      ].some((value) => value.toLocaleLowerCase('fr').includes(query));
      const matchesSex = sexFilter === 'TOUS' || participant.sexe.toLocaleLowerCase('fr') === sexFilter.toLocaleLowerCase('fr');
      const matchesRegion = regionFilter === 'TOUTES' || participant.region === regionFilter;
      return matchesSearch && matchesSex && matchesRegion;
    });
  }, [participants, search, sexFilter, regionFilter]);

  const regions = Array.from(new Set(participants.map((p) => p.region).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'fr'));
  const femaleCount = participants.filter((p) => ['f', 'femme', 'féminin', 'feminin'].includes(p.sexe.trim().toLocaleLowerCase('fr'))).length;
  const regionCount = regions.length;

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm());
    setError('');
    setNotice('');
    setModalOpen(true);
  };

  const openEdit = (participant: Participant) => {
    setEditingId(participant.idParticipant);
    setForm(toForm(participant));
    setError('');
    setNotice('');
    setModalOpen(true);
  };

  const closeModal = () => {
    if (!saving) setModalOpen(false);
  };

  const updateField = <K extends keyof ParticipantForm>(field: K, value: ParticipantForm[K]) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setNotice('');

    if (!form.nom.trim() || !form.prenom.trim()) {
      setError('Le nom et le prénom sont obligatoires.');
      return;
    }
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
      setError('Veuillez saisir une adresse e-mail valide.');
      return;
    }
    if (form.dateNaissance && form.dateNaissance > new Date().toISOString().slice(0, 10)) {
      setError('La date de naissance ne peut pas être dans le futur.');
      return;
    }

    setSaving(true);
    try {
      const isEditing = editingId !== null;
      const response = await fetch(`${API_URL}/participants${isEditing ? `/${editingId}` : ''}`, {
        method: isEditing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(makePayload(form, snakeCase)),
      });
      await readResponse(response);
      setModalOpen(false);
      setNotice(isEditing ? 'Participant modifié avec succès.' : 'Participant ajouté avec succès.');
      await loadParticipants();
    } catch (err) {
      setError(err instanceof Error ? err.message : "L'enregistrement a échoué.");
    } finally {
      setSaving(false);
    }
  };

  const deleteParticipant = async (participant: Participant) => {
    const confirmed = window.confirm(
      `Supprimer le participant « ${participant.prenom} ${participant.nom} » ?\n\nAttention : la suppression peut être refusée s'il possède des inscriptions ou des présences liées.`,
    );
    if (!confirmed) return;
    setError('');
    setNotice('');
    try {
      const response = await fetch(`${API_URL}/participants/${participant.idParticipant}`, {
        method: 'DELETE',
      });
      await readResponse(response);
      setNotice('Participant supprimé avec succès.');
      await loadParticipants();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'La suppression a échoué.');
    }
  };

  return (
    <section className="participants-page">
      <div className="participants-heading">
        <div>
          <div className="participants-eyebrow">GESTION DES DONNÉES</div>
          
          <h1>Gestion des participants</h1>
          <p>Centralise, consulte et mets à jour les informations des participants de Youth Computing.</p>
        </div>
        <div className="participants-heading-actions">
          <button className="participants-button participants-button-secondary" type="button" onClick={() => void loadParticipants()} disabled={loading}>
            <RefreshCw size={17} className={loading ? 'participants-spin' : ''} /> Actualiser
          </button>
          <button className="participants-button participants-button-primary" type="button" onClick={openCreate}>
            <Plus size={18} /> Nouveau participant
          </button>
        </div>
      </div>

      {error && !modalOpen && <div className="participants-alert participants-alert-error"><AlertCircle size={18} />{error}</div>}
      {notice && <div className="participants-alert participants-alert-success">{notice}</div>}

      <div className="participants-stats">
        <article className="participants-stat-card">
          <span className="participants-stat-icon blue"><Users size={20} /></span>
          <div><strong>{participants.length}</strong><span>Participants enregistrés</span></div>
        </article>
        <article className="participants-stat-card">
          <span className="participants-stat-icon green"><GraduationCap size={20} /></span>
          <div><strong>{femaleCount}</strong><span>Valeur féminine reconnue*</span></div>
        </article>
        <article className="participants-stat-card">
          <span className="participants-stat-icon violet"><Map size={20} /></span>
          <div><strong>{regionCount}</strong><span>Régions représentées</span></div>
        </article>
      </div>
      <p className="participants-footnote">* Décompte calculé à partir des valeurs « F », « Femme » ou « Féminin » présentes dans le champ sexe.</p>

      <div className="participants-panel">
        <div className="participants-panel-top">
          <div>
            <h2>Liste des participants</h2>
            <p>{filteredParticipants.length} résultat(s)</p>
          </div>
          <div className="participants-filters">
            <label className="participants-search">
              <Search size={17} />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nom, e-mail, ville..." />
            </label>
            <select aria-label="Filtrer par sexe" value={sexFilter} onChange={(event) => setSexFilter(event.target.value)}>
              <option value="TOUS">Tous les sexes</option>
              <option value="M">M</option>
              <option value="F">F</option>
              <option value="Masculin">Masculin</option>
              <option value="Féminin">Féminin</option>
              <option value="Femme">Femme</option>
              <option value="Homme">Homme</option>
            </select>
            <select aria-label="Filtrer par région" value={regionFilter} onChange={(event) => setRegionFilter(event.target.value)}>
              <option value="TOUTES">Toutes les régions</option>
              {regions.map((region) => <option value={region} key={region}>{region}</option>)}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="participants-empty"><RefreshCw size={22} className="participants-spin" /><span>Chargement des participants...</span></div>
        ) : filteredParticipants.length === 0 ? (
          <div className="participants-empty">
            <Users size={28} />
            <strong>{participants.length === 0 ? 'Aucun participant enregistré' : 'Aucun résultat'}</strong>
            <span>{participants.length === 0 ? 'Ajoute le premier participant pour commencer.' : 'Modifie les filtres ou le texte de recherche.'}</span>
            {participants.length === 0 && <button className="participants-button participants-button-primary" type="button" onClick={openCreate}><Plus size={17} /> Ajouter un participant</button>}
          </div>
        ) : (
          <div className="participants-table-wrap">
            <table className="participants-table">
              <thead>
                <tr>
                  <th>Participant</th>
                  <th>Sexe / Âge</th>
                  <th>Contact</th>
                  <th>Études / Profession</th>
                  <th>Localisation</th>
                  <th className="participants-actions-col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredParticipants.map((participant) => (
                  <tr key={participant.idParticipant}>
                    <td>
                      <div className="participants-name">{participant.prenom} {participant.nom}</div>
                      <div className="participants-description">ID : {participant.idParticipant}</div>
                    </td>
                    <td>
                      <span className="participants-type">{participant.sexe || '—'}</span>
                      <div className="participants-muted">{calculateAge(participant.dateNaissance)}</div>
                    </td>
                    <td>
                      <div className="participants-contact"><Mail size={13} />{participant.email || '—'}</div>
                      <div className="participants-contact participants-muted"><Phone size={13} />{participant.telephone || '—'}</div>
                    </td>
                    <td>
                      <div className="participants-name participants-name-small">{participant.niveauEtude || '—'}</div>
                      <div className="participants-muted">{participant.profession || '—'}</div>
                    </td>
                    <td>
                      <div className="participants-place"><MapPin size={14} />{participant.ville || '—'}</div>
                      <div className="participants-muted">{participant.region || '—'}</div>
                    </td>
                    <td>
                      <div className="participants-row-actions">
                        <button type="button" className="participants-icon-button" aria-label={`Modifier ${participant.prenom} ${participant.nom}`} title="Modifier" onClick={() => openEdit(participant)}><Pencil size={16} /></button>
                        <button type="button" className="participants-icon-button danger" aria-label={`Supprimer ${participant.prenom} ${participant.nom}`} title="Supprimer" onClick={() => void deleteParticipant(participant)}><Trash2 size={16} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="participants-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeModal(); }}>
          <div className="participants-modal" role="dialog" aria-modal="true" aria-labelledby="participants-modal-title">
            <div className="participants-modal-header">
              <div><h2 id="participants-modal-title">{editingId === null ? 'Nouveau participant' : 'Modifier le participant'}</h2><p>Renseigne les informations personnelles et géographiques.</p></div>
              <button type="button" className="participants-icon-button" onClick={closeModal} aria-label="Fermer" disabled={saving}><X size={19} /></button>
            </div>
            <form onSubmit={handleSubmit} className="participants-form">
              {error && <div className="participants-alert participants-alert-error"><AlertCircle size={18} />{error}</div>}
              <div className="participants-form-grid">
                <label className="participants-field"><span>Nom *</span><input required maxLength={100} value={form.nom} onChange={(event) => updateField('nom', event.target.value)} placeholder="Ex. : RAKOTO" /></label>
                <label className="participants-field"><span>Prénom *</span><input required maxLength={100} value={form.prenom} onChange={(event) => updateField('prenom', event.target.value)} placeholder="Ex. : Jean" /></label>
                <label className="participants-field"><span>Sexe</span><input list="participants-sex-options" maxLength={30} value={form.sexe} onChange={(event) => updateField('sexe', event.target.value)} placeholder="Masculin / Féminin" /><datalist id="participants-sex-options"><option value="Masculin" /><option value="Féminin" /><option value="M" /><option value="F" /></datalist></label>
                <label className="participants-field"><span>Date de naissance</span><input type="date" max={new Date().toISOString().slice(0, 10)} value={form.dateNaissance} onChange={(event) => updateField('dateNaissance', event.target.value)} /></label>
                <label className="participants-field"><span>Téléphone</span><input type="tel" maxLength={30} value={form.telephone} onChange={(event) => updateField('telephone', event.target.value)} placeholder="Ex. : 034 00 000 00" /></label>
                <label className="participants-field"><span>E-mail</span><input type="email" maxLength={150} value={form.email} onChange={(event) => updateField('email', event.target.value)} placeholder="nom@exemple.com" /></label>
                <label className="participants-field"><span>Niveau d'étude</span><input maxLength={100} value={form.niveauEtude} onChange={(event) => updateField('niveauEtude', event.target.value)} placeholder="Ex. : Licence, Master..." /></label>
                <label className="participants-field"><span>Profession</span><input maxLength={120} value={form.profession} onChange={(event) => updateField('profession', event.target.value)} placeholder="Ex. : Étudiant" /></label>
                <label className="participants-field"><span>Ville</span><input maxLength={100} value={form.ville} onChange={(event) => updateField('ville', event.target.value)} placeholder="Ex. : Fianarantsoa" /></label>
                <label className="participants-field"><span>Région</span><input maxLength={100} value={form.region} onChange={(event) => updateField('region', event.target.value)} placeholder="Ex. : Haute Matsiatra" /></label>
              </div>
              <div className="participants-modal-footer">
                <button type="button" className="participants-button participants-button-secondary" onClick={closeModal} disabled={saving}>Annuler</button>
                <button type="submit" className="participants-button participants-button-primary" disabled={saving}>{saving ? 'Enregistrement...' : editingId === null ? 'Ajouter le participant' : 'Enregistrer les modifications'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
