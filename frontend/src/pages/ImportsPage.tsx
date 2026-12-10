import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileUp,
  History,
  RefreshCw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import './ImportsPage.css';

type EntityKey = 'participants' | 'activites' | 'inscriptions' | 'presences';

interface ImportField {
  key: string;
  label: string;
  required: boolean;
  help?: string;
}

interface EntityDefinition {
  label: string;
  description: string;
  template: string;
  fields: ImportField[];
  prerequisites: string;
}

// La structure des champs suit les tables PostgreSQL et les formulaires CRUD existants.
const ENTITY_DEFINITIONS: Record<EntityKey, EntityDefinition> = {
  participants: {
    label: 'Participants',
    description: 'Importer les personnes avec leurs informations personnelles et géographiques.',
    template: '/templates/modele_participants.csv',
    prerequisites: 'Aucun prérequis. Nom et prénom sont obligatoires.',
    fields: [
      { key: 'nom', label: 'Nom', required: true },
      { key: 'prenom', label: 'Prénom', required: true },
      { key: 'sexe', label: 'Sexe', required: false },
      { key: 'date_naissance', label: 'Date de naissance', required: false },
      { key: 'telephone', label: 'Téléphone', required: false },
      { key: 'email', label: 'E-mail', required: false },
      { key: 'niveau_etude', label: "Niveau d'étude", required: false },
      { key: 'profession', label: 'Profession', required: false },
      { key: 'ville', label: 'Ville', required: false },
      { key: 'region', label: 'Région', required: false },
    ],
  },
  activites: {
    label: 'Activités',
    description: 'Importer les activités avec leurs dates, horaires, lieux, capacités et statuts.',
    template: '/templates/modele_activites.csv',
    prerequisites: "L'utilisateur administrateur id=1 est utilisé par défaut si id_utilisateur n'est pas fourni. Vérifie qu'il existe dans la table utilisateur.",
    fields: [
      { key: 'titre', label: "Titre de l'activité", required: true },
      { key: 'type_activite', label: "Type d'activité", required: true, help: 'ATELIER, FORMATION, CONFERENCE, CONCOURS ou AUTRE.' },
      { key: 'description', label: 'Description', required: false },
      { key: 'date_debut', label: 'Date de début', required: true },
      { key: 'date_fin', label: 'Date de fin', required: true },
      { key: 'heure_debut', label: 'Heure de début', required: true },
      { key: 'heure_fin', label: 'Heure de fin', required: true },
      { key: 'lieu', label: 'Lieu', required: true },
      { key: 'mode', label: 'Mode', required: true, help: 'PRESENTIEL, DISTANCIEL ou HYBRIDE.' },
      { key: 'capacite', label: "Capacité d'accueil", required: true },
      { key: 'statut', label: 'Statut', required: true, help: 'PLANIFIEE, EN_COURS, TERMINEE ou ANNULEE.' },
      { key: 'id_utilisateur', label: 'ID utilisateur (facultatif)', required: false },
    ],
  },
  inscriptions: {
    label: 'Inscriptions',
    description: 'Associer chaque participant déjà enregistré à une activité existante.',
    template: '/templates/modele_inscriptions.csv',
    prerequisites: 'Les participants et les activités doivent déjà exister. Utilise leurs identifiants PostgreSQL exacts.',
    fields: [
      { key: 'id_participant', label: 'ID participant', required: true },
      { key: 'id_activite', label: 'ID activité', required: true },
      { key: 'date_inscription', label: "Date d'inscription", required: false },
      { key: 'statut', label: "Statut de l'inscription", required: false, help: 'EN_ATTENTE, CONFIRMEE ou ANNULEE. Par défaut : EN_ATTENTE.' },
    ],
  },
  presences: {
    label: 'Présences',
    description: 'Importer les feuilles de présence par participant et par session.',
    template: '/templates/modele_presences.csv',
    prerequisites: 'Les participants et les sessions doivent déjà exister. Utilise id_participant et id_session.',
    fields: [
      { key: 'id_participant', label: 'ID participant', required: true },
      { key: 'id_session', label: 'ID session', required: true },
      { key: 'statut_presence', label: 'Statut de présence', required: false, help: 'PRESENT ou ABSENT. Par défaut : PRESENT.' },
      { key: 'observation', label: 'Observation', required: false },
    ],
  },
};

interface PreviewData {
  import_id: string;
  file_name: string;
  entity: EntityKey;
  entity_label: string;
  file_type: string;
  total_rows: number;
  total_columns: number;
  columns: string[];
  suggested_mapping: Record<string, string>;
  empty_rows: number;
  preview: Array<Record<string, string | number | null>>;
  message: string;
}

interface ValidationRow {
  row_number: number;
  values: Record<string, unknown>;
  errors: string[];
  warnings: string[];
  status: 'VALIDE' | 'ERREUR' | 'DOUBLON' | 'IGNOREE';
}

interface ValidationReport {
  import_id: string;
  file_name: string;
  entity: EntityKey;
  entity_label: string;
  total_rows: number;
  valid_count: number;
  duplicate_count: number;
  invalid_count: number;
  ignored_count: number;
  rows: ValidationRow[];
  can_commit: boolean;
  message: string;
}

interface CommitReport {
  entity: EntityKey;
  entity_label: string;
  inserted_count: number;
  skipped_duplicate_count: number;
  skipped_invalid_count: number;
  inserted_ids: number[];
  message: string;
}

interface ImportHistoryItem {
  import_id: string;
  file_name: string;
  file_type: string | null;
  entity: EntityKey;
  entity_label: string;
  created_at: string;
  updated_at: string;
  status: string;
  total_rows: number;
  valid_count: number;
  duplicate_count: number;
  invalid_count: number;
  ignored_count: number;
  inserted_count: number;
}

interface ImportHistoryResponse {
  items: ImportHistoryItem[];
  count: number;
}

function formatImportDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('fr-FR');
}

function importStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    EN_ATTENTE: 'En attente',
    VALIDATION_TERMINEE: 'Validé',
    AUCUNE_LIGNE_VALIDE: 'Aucune ligne valide',
    TERMINE: 'Terminé',
  };
  return labels[status] ?? status;
}

async function readApiError(response: Response): Promise<string> {
  try {
    const payload = await response.json() as { detail?: unknown };
    if (typeof payload.detail === 'string') return payload.detail;
    return `Erreur HTTP ${response.status}`;
  } catch {
    return `Erreur HTTP ${response.status}`;
  }
}

export default function ImportsPage() {
  const [entity, setEntity] = useState<EntityKey>('participants');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [validation, setValidation] = useState<ValidationReport | null>(null);
  const [commitResult, setCommitResult] = useState<CommitReport | null>(null);
  const [busy, setBusy] = useState<'preview' | 'validate' | 'commit' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [historyItems, setHistoryItems] = useState<ImportHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const definition = ENTITY_DEFINITIONS[entity];
  const requiredFieldsMapped = useMemo(
    () => definition.fields.filter((field) => field.required && mapping[field.key]).length,
    [definition.fields, mapping],
  );
  const requiredFieldsCount = definition.fields.filter((field) => field.required).length;

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const response = await fetch('/imports/history', { method: 'GET' });
      if (!response.ok) throw new Error(await readApiError(response));
      const result = await response.json() as ImportHistoryResponse;
      setHistoryItems(result.items ?? []);
    } catch (cause) {
      setHistoryError(cause instanceof Error ? cause.message : "Impossible de charger l'historique.");
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  function resetImport() {
    setSelectedFile(null);
    setPreview(null);
    setMapping({});
    setValidation(null);
    setCommitResult(null);
    setError(null);
  }

  function changeEntity(next: EntityKey) {
    if (busy) return;
    setEntity(next);
    resetImport();
  }

  async function handlePreview() {
    if (!selectedFile) {
      setError('Sélectionne d’abord un fichier CSV ou Excel.');
      return;
    }

    setBusy('preview');
    setError(null);
    setPreview(null);
    setValidation(null);
    setCommitResult(null);

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('entity', entity);
      const response = await fetch('/imports/preview', { method: 'POST', body: formData });
      if (!response.ok) throw new Error(await readApiError(response));
      const result = await response.json() as PreviewData;
      setPreview(result);
      setMapping(result.suggested_mapping ?? {});
      void loadHistory();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de lire le fichier.');
    } finally {
      setBusy(null);
    }
  }

  async function handleValidate() {
    if (!preview) return;
    const missing = definition.fields.filter((field) => field.required && !mapping[field.key]);
    if (missing.length > 0) {
      setError(`Associe les champs obligatoires : ${missing.map((field) => field.label).join(', ')}.`);
      return;
    }

    setBusy('validate');
    setError(null);
    setValidation(null);
    setCommitResult(null);
    try {
      const response = await fetch('/imports/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ import_id: preview.import_id, mapping }),
      });
      if (!response.ok) throw new Error(await readApiError(response));
      const result = await response.json() as ValidationReport;
      setValidation(result);
      void loadHistory();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'La validation a échoué.');
    } finally {
      setBusy(null);
    }
  }

  async function handleCommit() {
    if (!preview || !validation?.can_commit) return;
    const confirmed = window.confirm(
      `Enregistrer ${validation.valid_count} ligne(s) de ${definition.label.toLowerCase()} dans PostgreSQL ? Les doublons et les lignes en erreur seront ignorés.`,
    );
    if (!confirmed) return;

    setBusy('commit');
    setError(null);
    try {
      const response = await fetch('/imports/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ import_id: preview.import_id, mapping }),
      });
      if (!response.ok) throw new Error(await readApiError(response));
      const result = await response.json() as CommitReport;
      setCommitResult(result);
      void loadHistory();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "L'enregistrement a échoué.");
    } finally {
      setBusy(null);
    }
  }

  function updateMapping(field: string, sourceColumn: string) {
    setMapping((current) => ({ ...current, [field]: sourceColumn }));
    setValidation(null);
    setCommitResult(null);
  }

  return (
    <div className="imports-page">
      <header className="imports-heading">
        <div>
          <div className="imports-eyebrow">INTÉGRATION DES DONNÉES HISTORIQUES</div>
          <h1>Importation Excel / CSV</h1>
          <p>Importer, harmoniser et contrôler les données avant leur intégration dans PostgreSQL.</p>
        </div>
        <div className="imports-heading-icon"><FileSpreadsheet size={28} /></div>
      </header>

      <section className="imports-card imports-type-card">
        <div className="imports-card-title">
          <div><Upload size={19} /><h3>1. Choisir le type de données</h3></div>
          <span className="imports-soft-tag">4 types d'import</span>
        </div>
        <div className="imports-entity-grid">
          {(Object.entries(ENTITY_DEFINITIONS) as [EntityKey, EntityDefinition][]).map(([key, item]) => (
            <button
              key={key}
              type="button"
              className={`imports-entity-option ${entity === key ? 'selected' : ''}`}
              onClick={() => changeEntity(key)}
              disabled={busy !== null}
            >
              <strong>{item.label}</strong>
              <span>{item.description}</span>
            </button>
          ))}
        </div>
        <div className="imports-prerequisite"><strong>À vérifier :</strong> {definition.prerequisites}</div>
      </section>

      <section className="imports-card">
        <div className="imports-card-title">
          <div><FileUp size={19} /><h3>2. Sélectionner le fichier</h3></div>
          <span className="imports-soft-tag">Maximum 10 Mo · 20 000 lignes</span>
        </div>
        <label className="imports-dropzone">
          <input
            key={entity}
            type="file"
            accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            onChange={(event) => {
              setSelectedFile(event.target.files?.[0] ?? null);
              setPreview(null);
              setValidation(null);
              setCommitResult(null);
              setError(null);
                      }}
          />
          <FileUp size={30} />
          <strong>{selectedFile ? selectedFile.name : 'Choisir un fichier ou cliquer ici'}</strong>
          <span>{selectedFile ? `${(selectedFile.size / 1024).toFixed(1)} Ko` : 'CSV, XLSX ou XLS'}</span>
        </label>
        <div className="imports-actions">
          <button className="imports-button primary" onClick={handlePreview} disabled={!selectedFile || busy !== null}>
            {busy === 'preview' ? <RefreshCw className="spin" size={17} /> : <FileSpreadsheet size={17} />}
            {busy === 'preview' ? 'Lecture du fichier...' : 'Charger et prévisualiser'}
          </button>
          <a className="imports-button secondary imports-template-link" href={definition.template} download>
            <Download size={16} /> Télécharger le modèle CSV
          </a>
          {preview && <button className="imports-button secondary" onClick={resetImport}>Nouvel import</button>}
        </div>
      </section>

      {error && <div className="imports-alert error"><AlertCircle size={19} /><span>{error}</span></div>}

      {preview && (
        <>
          <section className="imports-card">
            <div className="imports-card-title">
              <div><FileSpreadsheet size={19} /><h3>3. Aperçu du fichier — {preview.entity_label}</h3></div>
              <span className="imports-soft-tag">Aucune donnée intégrée</span>
            </div>
            <div className="imports-summary-grid">
              <div><strong>{preview.total_rows}</strong><span>Lignes détectées</span></div>
              <div><strong>{preview.total_columns}</strong><span>Colonnes</span></div>
              <div><strong>{preview.empty_rows}</strong><span>Lignes vides</span></div>
            </div>
            <div className="imports-table-wrap">
              <table className="imports-table">
                <thead><tr><th>Ligne</th>{preview.columns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
                <tbody>
                  {preview.preview.map((row, index) => (
                    <tr key={index}>
                      <td>{String(row.row_number ?? index + 2)}</td>
                      {preview.columns.map((column) => <td key={column}>{String(row[column] ?? '—')}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="imports-card">
            <div className="imports-card-title">
              <div><ChevronRight size={19} /><h3>4. Associer les colonnes</h3></div>
              <span className="imports-soft-tag">{requiredFieldsMapped}/{requiredFieldsCount} champs obligatoires</span>
            </div>
            <p className="imports-muted">Vérifie les correspondances proposées automatiquement. Tu peux modifier chaque association selon ton fichier.</p>
            <div className="imports-mapping-grid">
              {definition.fields.map((field) => (
                <label className="imports-mapping-field" key={field.key}>
                  <span>{field.label}{field.required && <b> *</b>}</span>
                  <select value={mapping[field.key] ?? ''} onChange={(event) => updateMapping(field.key, event.target.value)}>
                    <option value="">— Ne pas importer —</option>
                    {preview.columns.map((column) => <option key={column} value={column}>{column}</option>)}
                  </select>
                  {field.help && <small>{field.help}</small>}
                </label>
              ))}
            </div>
            <div className="imports-actions">
              <button className="imports-button primary" onClick={handleValidate} disabled={busy !== null || requiredFieldsMapped !== requiredFieldsCount}>
                {busy === 'validate' ? <RefreshCw className="spin" size={17} /> : <ShieldCheck size={17} />}
                {busy === 'validate' ? 'Validation...' : 'Valider les données'}
              </button>
            </div>
          </section>
        </>
      )}

      {validation && (
        <section className="imports-card">
          <div className="imports-card-title">
            <div><ShieldCheck size={19} /><h3>5. Rapport de validation</h3></div>
            <span className="imports-soft-tag">Contrôle qualité</span>
          </div>
          <div className="imports-summary-grid validation-grid">
            <div className="good"><strong>{validation.valid_count}</strong><span>Lignes valides</span></div>
            <div className="warning"><strong>{validation.duplicate_count}</strong><span>Doublons</span></div>
            <div className="bad"><strong>{validation.invalid_count}</strong><span>Erreurs</span></div>
            <div><strong>{validation.ignored_count}</strong><span>Lignes vides</span></div>
          </div>
          <div className="imports-report-list">
            {validation.rows.map((row) => (
              <div className="imports-report-row" key={row.row_number}>
                <span className={`imports-status ${row.status.toLowerCase()}`}>{row.status}</span>
                <strong>Ligne {row.row_number}</strong>
                <span>{[...row.errors, ...row.warnings].join(' ') || 'Contrôles réussis.'}</span>
              </div>
            ))}
          </div>
          <p className="imports-muted">Le tableau affiche les premières lignes contrôlées. Les identifiants de liaison sont vérifiés dans PostgreSQL, et les doublons sont exclus.</p>
          <div className="imports-actions">
            <button className="imports-button primary" onClick={handleCommit} disabled={!validation.can_commit || busy !== null}>
              {busy === 'commit' ? <RefreshCw className="spin" size={17} /> : <CheckCircle2 size={17} />}
              {busy === 'commit' ? 'Enregistrement...' : `Enregistrer ${validation.valid_count} ligne(s)`}
            </button>
            <button className="imports-button secondary" onClick={handleValidate} disabled={busy !== null}>Revalider</button>
          </div>
        </section>
      )}

      {commitResult && (
        <div className="imports-alert success">
          <CheckCircle2 size={21} />
          <div>
            <strong>Import de {commitResult.entity_label.toLowerCase()} terminé.</strong>
            <p>{commitResult.inserted_count} ligne(s) ajoutée(s), {commitResult.skipped_duplicate_count} doublon(s) ignoré(s), {commitResult.skipped_invalid_count} ligne(s) invalide(s) ou vide(s) ignorée(s).</p>
          </div>
        </div>
      )}

      <section className="imports-card imports-history-card">
        <div className="imports-card-title">
          <div><History size={19} /><h3>Historique des importations</h3></div>
          <button type="button" className="imports-button secondary imports-refresh-button" onClick={() => void loadHistory()} disabled={historyLoading}>
            <RefreshCw className={historyLoading ? 'spin' : ''} size={15} /> Actualiser
          </button>
        </div>
        <p className="imports-muted">Les 100 importations les plus récentes sont conservées dans PostgreSQL, avec leur catégorie de données.</p>
        {historyError && <div className="imports-alert error"><AlertCircle size={17} /><span>{historyError}</span></div>}
        {!historyError && historyItems.length === 0 && !historyLoading ? (
          <div className="imports-history-empty">Aucune importation enregistrée pour le moment.</div>
        ) : (
          <div className="imports-table-wrap">
            <table className="imports-table imports-history-table">
              <thead>
                <tr><th>Date</th><th>Type</th><th>Fichier</th><th>État</th><th>Total</th><th>Valides</th><th>Doublons</th><th>Erreurs</th><th>Ajoutés</th></tr>
              </thead>
              <tbody>
                {historyItems.map((item) => (
                  <tr key={item.import_id}>
                    <td>{formatImportDate(item.created_at)}</td>
                    <td>{item.entity_label ?? ENTITY_DEFINITIONS[item.entity]?.label ?? item.entity}</td>
                    <td title={item.file_name}>{item.file_name}</td>
                    <td><span className={`imports-history-status ${item.status.toLowerCase()}`}>{importStatusLabel(item.status)}</span></td>
                    <td>{item.total_rows}</td>
                    <td>{item.valid_count}</td>
                    <td>{item.duplicate_count}</td>
                    <td>{item.invalid_count}</td>
                    <td><strong>{item.inserted_count}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {historyLoading && <p className="imports-muted imports-history-loading">Chargement de l'historique...</p>}
      </section>

      <div className="imports-note">
        <AlertCircle size={18} />
        <p><strong>Ordre conseillé pour les données historiques :</strong> importer d'abord les participants et les activités ; ensuite, importer les inscriptions ; enfin, importer les présences après avoir vérifié que les sessions existent. Les lignes avec des références inconnues ou des doublons ne sont pas intégrées.</p>
      </div>
    </div>
  );
}
