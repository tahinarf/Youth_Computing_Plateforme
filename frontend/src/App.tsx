
// Importe les hooks React utilisés pour l'état, le chargement et le calcul des statistiques.
import { useCallback, useEffect, useMemo, useState } from 'react';
// Importe les pages de gestion développées pour les différents modules.
import ActivitesPage from './pages/ActivitesPage';
import ParticipantsPage from './pages/ParticipantsPage';
import InscriptionsPage from './pages/InscriptionsPage';
import PresencesPage from './pages/PresencesPage';
import SessionsPage from './pages/SessionsPage';
import IntervenantsPage from './pages/IntervenantsPage';
import ImportsPage from './pages/ImportsPage';
import DecisionDashboard from './DecisionDashboard';
import youthLogo from './assets/youth-computing-logo.png';

// Importe les icônes utilisées dans la navigation et les indicateurs.
import {
  Activity,
  BarChart3,
  Briefcase,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  FileSpreadsheet,
  GraduationCap,
  Home,
  LayoutDashboard,
  MapPin,
  RefreshCw,
  TrendingUp,
  Users,
  XCircle,
} from 'lucide-react';

// Importe les composants Recharts utilisés pour dessiner les graphiques statistiques.
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

// Importe la fonction de chargement des statistiques et les types TypeScript associés.
import {
  loadDashboardData,
  type CountRow,
  type DashboardData,
} from './services/statisticsApi';

import './App.css';

// Couleurs des graphiques.
const chartColors = [
  '#2855C5',
  '#14A38B',
  '#8B5CF6',
  '#F59E0B',
  '#E05B79',
  '#64748B',
];


// Type générique représentant une ligne reçue depuis une API NestJS.
type ApiRow = Record<string, unknown>;

// Regroupe les enregistrements nécessaires au filtre par activité.
interface ActivityFilterData {
  activities: ApiRow[];
  participants: ApiRow[];
  registrations: ApiRow[];
  sessions: ApiRow[];
  presences: ApiRow[];
}


// Transforme une réponse REST en tableau, qu'elle soit directe ou enveloppée.
function extractApiRows(payload: unknown, endpoint: string): ApiRow[] {
  // Cas où l'API retourne directement un tableau.
  if (Array.isArray(payload)) {
    return payload.filter(
      (item): item is ApiRow =>
        typeof item === 'object' && item !== null && !Array.isArray(item),
    );
  }

  // Cas où l'API enveloppe les lignes dans data, items, rows ou results.
  if (typeof payload === 'object' && payload !== null) {
    const container = payload as Record<string, unknown>;
    for (const key of ['data', 'items', 'rows', 'results']) {
      const value = container[key];
      if (Array.isArray(value)) {
        return value.filter(
          (item): item is ApiRow =>
            typeof item === 'object' && item !== null && !Array.isArray(item),
        );
      }
    }
  }

  // Signale une réponse inattendue afin d'afficher une erreur de chargement.
  throw new Error(`La réponse de ${endpoint} n'est pas une liste valide.`);
}

// Interroge une route NestJS et vérifie le code de réponse HTTP.
async function fetchApiRows(endpoint: string): Promise<ApiRow[]> {
  // Utilise VITE_API_URL si elle est configurée, sinon le proxy Vite relatif.
  const apiBase = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
  const response = await fetch(`${apiBase}${endpoint}`, {
    headers: { Accept: 'application/json' },
  });

  // Arrête le chargement si NestJS renvoie un statut HTTP d'erreur.
  if (!response.ok) {
    throw new Error(`${endpoint} : erreur HTTP ${response.status}`);
  }

  // Convertit la réponse JSON en lignes exploitables.
  const payload: unknown = await response.json();
  return extractApiRows(payload, endpoint);
}

// Charge toutes les données opérationnelles qui servent aux filtres combinés.
async function loadActivityFilterData(): Promise<ActivityFilterData> {
  // Charge les cinq tables en parallèle pour limiter le temps d'attente.
  const [activities, participants, registrations, sessions, presences] =
    await Promise.all([
      fetchApiRows('/activites'),
      fetchApiRows('/participants'),
      fetchApiRows('/inscriptions'),
      fetchApiRows('/sessions'),
      fetchApiRows('/presences'),
    ]);

  // Regroupe les réponses dans une seule structure typée.
  return { activities, participants, registrations, sessions, presences };
}

// Lit la première propriété existante parmi plusieurs noms possibles.
function getApiValue(row: ApiRow, keys: string[]): unknown {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(row, key)) {
      return row[key];
    }
  }
  return undefined;
}

// Récupère un identifiant et le convertit en chaîne pour les comparaisons.
function getApiId(row: ApiRow, keys: string[]): string | null {
  const value = getApiValue(row, keys);
  return value === undefined || value === null || value === ''
    ? null
    : String(value);
}

// Normalise le statut de présence pour reconnaître PRESENT et ABSENT.
function normalizeAttendanceStatus(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
}

// Décrit les données calculées pour le tableau de bord après application des filtres.
interface DashboardMetrics {
  activityCount: number;
  participantCount: number;
  registrationCount: number;
  presentCount: number;
  absentCount: number;
  sessionCount: number;
  participationRate: number | undefined;
  genderData: { name: string; value: number }[];
  ageData: { name: string; value: number }[];
  activityTypeData: { name: string; value: number }[];
  regionData: { name: string; nombre: number }[];
  sessionData: { name: string; presents: number; absents: number; nonPointes: number }[];
  popularActivities: { id_activite: string; titre: string; nombre_inscriptions: number; participants_uniques: number }[];
  evolutionData: { annee: number; total_activites: number; total_sessions: number; total_inscriptions: number; participants_uniques: number }[];
}

// Retourne l'année d'une date reçue sous forme de chaîne ou d'objet Date.
function getYearFromValue(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return String(value.getFullYear());
  }

  // Les dates JSON provenant de PostgreSQL commencent généralement par AAAA-MM-JJ.
  const match = String(value ?? '').trim().match(/^(\d{4})/);
  return match?.[1] ?? null;
}

// Vérifie qu'une ligne appartient à l'année sélectionnée.
function matchesSelectedYear(
  row: ApiRow,
  selectedYear: string,
  dateKeys: string[],
): boolean {
  // Le choix "all" ne limite pas les dates.
  if (selectedYear === 'all') return true;

  // Pour une année précise, une ligne sans date exploitable n'est pas comptabilisée.
  return getYearFromValue(getApiValue(row, dateKeys)) === selectedYear;
}

// Regroupe des valeurs textuelles et retourne leur nombre d'occurrences.
function buildCountRows(values: unknown[], emptyLabel = 'Non renseigné') {
  const counts = new Map<string, number>();

  for (const value of values) {
    const label = String(value ?? '').trim() || emptyLabel;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }

  return [...counts.entries()]
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'fr'));
}

// Calcule une tranche d'âge à la date actuelle ou à la fin de l'année filtrée.
function getAgeGroup(birthValue: unknown, selectedYear: string): string {
  const birthText = String(birthValue ?? '').trim();
  if (!birthText) return 'Non renseigné';

  // Construit une date locale à partir des dix premiers caractères AAAA-MM-JJ.
  const birthDate = new Date(`${birthText.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(birthDate.getTime())) return 'Non renseigné';

  // Pour une année sélectionnée, calcule l'âge au 31 décembre de cette année.
  const referenceDate = selectedYear === 'all'
    ? new Date()
    : new Date(Number(selectedYear), 11, 31);

  let age = referenceDate.getFullYear() - birthDate.getFullYear();
  const monthDifference = referenceDate.getMonth() - birthDate.getMonth();
  if (
    monthDifference < 0 ||
    (monthDifference === 0 && referenceDate.getDate() < birthDate.getDate())
  ) {
    age -= 1;
  }

  if (age < 0 || age > 120) return 'Non renseigné';
  if (age < 18) return 'Moins de 18 ans';
  if (age <= 24) return '18–24 ans';
  if (age <= 34) return '25–34 ans';
  if (age <= 44) return '35–44 ans';
  return '45 ans et plus';
}

// Calcule tous les indicateurs et graphiques selon les filtres activité + année.
function calculateDashboardMetrics(
  source: ActivityFilterData,
  selectedActivityId: string,
  selectedYear: string,
): DashboardMetrics {
  // Noms possibles du champ identifiant d'activité renvoyé par le contrat Prisma.
  const activityIdKeys = ['idActivite', 'id_activite', 'activityId', 'activity_id'];
  // Noms possibles du champ identifiant de participant.
  const participantIdKeys = ['idParticipant', 'id_participant', 'participantId', 'participant_id'];
  // Noms possibles du champ identifiant de session.
  const sessionIdKeys = ['idSession', 'id_session', 'sessionId', 'session_id', 'id'];
  // Champs possibles contenant la date de début d'une activité.
  const activityDateKeys = ['dateDebut', 'date_debut', 'dateStart', 'date_start'];
  // Champs possibles contenant la date d'inscription.
  const registrationDateKeys = ['dateInscription', 'date_inscription', 'createdAt', 'created_at'];
  // Champs possibles contenant la date d'une session.
  const sessionDateKeys = ['dateSession', 'date_session', 'date', 'jour'];
  // Champs possibles contenant la date d'un pointage.
  const presenceDateKeys = ['datePresence', 'date_presence', 'datePointage', 'date_pointage', 'createdAt', 'created_at'];

  // Filtre les activités par identifiant et par année de début.
  const filteredActivities = source.activities.filter((activity) => {
    const matchesActivity = selectedActivityId === 'all' ||
      getApiId(activity, ['idActivite', 'id_activite', 'id']) === selectedActivityId;
    return matchesActivity && matchesSelectedYear(activity, selectedYear, activityDateKeys);
  });

  // Construit une table de correspondance session -> activité.
  const sessionById = new Map<string, ApiRow>();
  const sessionActivityById = new Map<string, string>();
  for (const session of source.sessions) {
    const sessionId = getApiId(session, sessionIdKeys);
    const activityId = getApiId(session, activityIdKeys);
    if (sessionId) sessionById.set(sessionId, session);
    if (sessionId && activityId) sessionActivityById.set(sessionId, activityId);
  }

  // Filtre les sessions selon l'activité et l'année de la session.
  const filteredSessions = source.sessions.filter((session) => {
    const matchesActivity = selectedActivityId === 'all' ||
      getApiId(session, activityIdKeys) === selectedActivityId;
    return matchesActivity && matchesSelectedYear(session, selectedYear, sessionDateKeys);
  });

  // Filtre les inscriptions selon l'activité et l'année de l'inscription.
  const filteredRegistrations = source.registrations.filter((registration) => {
    const matchesActivity = selectedActivityId === 'all' ||
      getApiId(registration, activityIdKeys) === selectedActivityId;
    return matchesActivity && matchesSelectedYear(registration, selectedYear, registrationDateKeys);
  });

  // Retient les identifiants des participants distincts inscrits dans le périmètre choisi.
  const registeredParticipantIds = new Set(
    filteredRegistrations
      .map((registration) => getApiId(registration, participantIdKeys))
      .filter((id): id is string => id !== null),
  );

  // Relie les présences à leur activité et applique l'année de la session correspondante.
  const filteredPresences = source.presences.filter((presence) => {
    const directActivityId = getApiId(presence, activityIdKeys);
    const presenceSessionId = getApiId(presence, sessionIdKeys);
    const associatedSession = presenceSessionId
      ? sessionById.get(presenceSessionId)
      : undefined;
    const associatedActivityId = directActivityId ?? (
      presenceSessionId ? sessionActivityById.get(presenceSessionId) ?? null : null
    );

    const matchesActivity = selectedActivityId === 'all' ||
      associatedActivityId === selectedActivityId;
    const matchesYear = associatedSession
      ? matchesSelectedYear(associatedSession, selectedYear, sessionDateKeys)
      : matchesSelectedYear(presence, selectedYear, presenceDateKeys);

    return matchesActivity && matchesYear;
  });

  // Compte les présences et les absences réellement pointées.
  let presentCount = 0;
  let absentCount = 0;
  const presenceBySession = new Map<string, { presents: number; absents: number }>();

  for (const presence of filteredPresences) {
    const status = normalizeAttendanceStatus(getApiValue(presence, [
      'statutPresence', 'statut_presence', 'statut', 'status', 'etat',
    ]));

    if (status.includes('ABSENT')) absentCount += 1;
    else if (status.includes('PRESENT')) presentCount += 1;

    // Prépare les données détaillées du graphique par session.
    const presenceSessionId = getApiId(presence, sessionIdKeys);
    if (presenceSessionId) {
      const current = presenceBySession.get(presenceSessionId) ?? { presents: 0, absents: 0 };
      if (status.includes('ABSENT')) current.absents += 1;
      else if (status.includes('PRESENT')) current.presents += 1;
      presenceBySession.set(presenceSessionId, current);
    }
  }

  // Si aucun filtre n'est appliqué, le KPI correspond à toute la base participants.
  // Avec un filtre activité ou année, il compte les participants distincts inscrits dans ce périmètre.
  const participantRows = selectedActivityId === 'all' && selectedYear === 'all'
    ? source.participants
    : source.participants.filter((participant) => {
        const id = getApiId(participant, participantIdKeys.concat(['id']));
        return id !== null && registeredParticipantIds.has(id);
      });

  // Calcule le taux de présence sur les pointages présents + absents, sans compter les non-pointés.
  const recordedAttendance = presentCount + absentCount;
  const participationRate = recordedAttendance > 0
    ? (presentCount / recordedAttendance) * 100
    : undefined;

  // Calcule les répartitions démographiques sur les seuls participants du périmètre filtré.
  const genderData = buildCountRows(
    participantRows.map((participant) => getApiValue(participant, ['sexe', 'gender', 'genre'])),
  );
  const ageData = buildCountRows(
    participantRows.map((participant) => getAgeGroup(
      getApiValue(participant, ['dateNaissance', 'date_naissance', 'dateOfBirth', 'date_of_birth']),
      selectedYear,
    )),
  );

  // Calcule la répartition géographique des participants filtrés.
  const regionData = buildCountRows(
    participantRows.map((participant) => getApiValue(participant, ['region', 'nomRegion', 'nom_region'])),
  ).map((item) => ({ name: item.name, nombre: item.value }));

  // Calcule la répartition des activités par type dans l'année sélectionnée.
  const activityTypeData = buildCountRows(
    filteredActivities.map((activity) => getApiValue(activity, [
      'typeActivite', 'type_activite', 'type', 'categorie', 'category',
    ])),
  );

  // Prépare le nombre d'inscriptions par activité pour le tableau récapitulatif.
  const registrationSummary = new Map<string, { count: number; participants: Set<string> }>();
  for (const registration of filteredRegistrations) {
    const activityId = getApiId(registration, activityIdKeys);
    if (!activityId) continue;
    const summary = registrationSummary.get(activityId) ?? { count: 0, participants: new Set<string>() };
    summary.count += 1;
    const participantId = getApiId(registration, participantIdKeys);
    if (participantId) summary.participants.add(participantId);
    registrationSummary.set(activityId, summary);
  }

  // Construit les lignes du tableau Activités et inscriptions.
  const popularActivities = filteredActivities.map((activity) => {
    const id = getApiId(activity, ['idActivite', 'id_activite', 'id']) ?? '';
    const summary = registrationSummary.get(id);
    const title = getApiValue(activity, ['titre', 'title', 'libelle', 'nomActivite', 'nom_activite']);
    return {
      id_activite: id,
      titre: String(title ?? `Activité ${id}`),
      nombre_inscriptions: summary?.count ?? 0,
      participants_uniques: summary?.participants.size ?? 0,
    };
  })
    .sort((a, b) => b.nombre_inscriptions - a.nombre_inscriptions)
    .slice(0, 10);

  // Calcule les personnes inscrites par activité sans limiter l'année d'inscription.
  // Cela permet de compter correctement les non-pointés d'une session, même si
  // l'inscription a été créée avant l'année de la session.
  const allRegisteredByActivity = new Map<string, Set<string>>();
  for (const registration of source.registrations) {
    const activityId = getApiId(registration, activityIdKeys);
    const participantId = getApiId(registration, participantIdKeys);
    if (!activityId || !participantId) continue;
    const participantsForActivity = allRegisteredByActivity.get(activityId) ?? new Set<string>();
    participantsForActivity.add(participantId);
    allRegisteredByActivity.set(activityId, participantsForActivity);
  }

  // Calcule les pointages attendus et enregistrés pour chaque session.
  const sessionData = filteredSessions.map((session) => {
    const sessionId = getApiId(session, sessionIdKeys) ?? '';
    const activityId = getApiId(session, activityIdKeys);
    const attendance = presenceBySession.get(sessionId) ?? { presents: 0, absents: 0 };
    const expectedParticipants = activityId
      ? (allRegisteredByActivity.get(activityId)?.size ?? 0)
      : registeredParticipantIds.size;
    const pointedParticipants = attendance.presents + attendance.absents;
    const label = getApiValue(session, ['libelle', 'titre', 'title', 'nomSession', 'nom_session']);
    const date = getApiValue(session, sessionDateKeys);

    return {
      name: String(label ?? date ?? `Session ${sessionId}`),
      presents: attendance.presents,
      absents: attendance.absents,
      nonPointes: Math.max(0, expectedParticipants - pointedParticipants),
    };
  });

  // Prépare les données d'évolution annuelle en appliquant le filtre d'activité.
  const activitiesForEvolution = source.activities.filter((activity) =>
    selectedActivityId === 'all' ||
    getApiId(activity, ['idActivite', 'id_activite', 'id']) === selectedActivityId,
  );
  const registrationsForEvolution = source.registrations.filter((registration) =>
    selectedActivityId === 'all' || getApiId(registration, activityIdKeys) === selectedActivityId,
  );
  const sessionsForEvolution = source.sessions.filter((session) =>
    selectedActivityId === 'all' || getApiId(session, activityIdKeys) === selectedActivityId,
  );

  // Récupère toutes les années présentes dans les activités, inscriptions et sessions.
  const yearSet = new Set<string>();
  for (const row of activitiesForEvolution) {
    const year = getYearFromValue(getApiValue(row, activityDateKeys));
    if (year) yearSet.add(year);
  }
  for (const row of registrationsForEvolution) {
    const year = getYearFromValue(getApiValue(row, registrationDateKeys));
    if (year) yearSet.add(year);
  }
  for (const row of sessionsForEvolution) {
    const year = getYearFromValue(getApiValue(row, sessionDateKeys));
    if (year) yearSet.add(year);
  }

  // Trie les années de la plus ancienne à la plus récente pour l'axe du graphique.
  const evolutionYears = [...yearSet].map(Number).sort((a, b) => a - b);
  const evolutionData = evolutionYears
    .filter((year) => selectedYear === 'all' || String(year) === selectedYear)
    .map((year) => {
      const activityRows = activitiesForEvolution.filter((row) =>
        getYearFromValue(getApiValue(row, activityDateKeys)) === String(year),
      );
      const registrationRows = registrationsForEvolution.filter((row) =>
        getYearFromValue(getApiValue(row, registrationDateKeys)) === String(year),
      );
      const sessionRows = sessionsForEvolution.filter((row) =>
        getYearFromValue(getApiValue(row, sessionDateKeys)) === String(year),
      );
      const uniqueParticipants = new Set(
        registrationRows
          .map((row) => getApiId(row, participantIdKeys))
          .filter((id): id is string => id !== null),
      );

      return {
        annee: year,
        total_activites: activityRows.length,
        total_sessions: sessionRows.length,
        total_inscriptions: registrationRows.length,
        participants_uniques: uniqueParticipants.size,
      };
    });

  // Retourne les KPI et tous les jeux de données destinés aux graphiques filtrés.
  return {
    activityCount: filteredActivities.length,
    participantCount: participantRows.length,
    registrationCount: filteredRegistrations.length,
    presentCount,
    absentCount,
    sessionCount: filteredSessions.length,
    participationRate,
    genderData,
    ageData,
    activityTypeData,
    regionData,
    sessionData,
    popularActivities,
    evolutionData,
  };
}

// Formate un nombre.
function formatNumber(value: number | undefined | null): string {
  if (value === undefined || value === null) return '—';
  return new Intl.NumberFormat('fr-FR').format(value);
}

// Formate un pourcentage.
function formatPercentage(value: number | undefined | null): string {
  if (value === undefined || value === null) return '—';
  return `${value.toFixed(1).replace('.', ',')} %`;
}

// Transforme les données d'une répartition pour Recharts.
function prepareChartData(rows: CountRow[] | undefined) {
  return (rows ?? []).map((row) => ({
    name: row.categorie,
    value: row.nombre,
  }));
}

// Affiche un message lorsqu'un graphique n'a aucune donnée.
function EmptyChart() {
  return (
    <div className="empty-chart">
      <BarChart3 size={28} />
      <span>Aucune donnée disponible</span>
    </div>
  );
}

// Composant réutilisable pour les cartes KPI.
interface MetricCardProps {
  title: string;
  value: string;
  description: string;
  icon: typeof Users;
  color: string;
}

function MetricCard({
  title,
  value,
  description,
  icon: Icon,
  color,
}: MetricCardProps) {
  return (
    <article className="metric-card">
      <div className="metric-top">
        <div>
          <span className="metric-title">{title}</span>
          <div className="metric-value">{value}</div>
        </div>

        <div
          className="metric-icon"
          style={{ backgroundColor: `${color}18`, color }}
        >
          <Icon size={23} />
        </div>
      </div>

      <span className="metric-description">{description}</span>
    </article>
  );
}

// Carte contenant un graphique.
interface ChartCardProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  className?: string;
}

function ChartCard({
  title,
  subtitle,
  children,
  className = '',
}: ChartCardProps) {
  return (
    <article className={`chart-card ${className}`}>
      <div className="chart-heading">
        <div>
          <h3>{title}</h3>
          <p>{subtitle}</p>
        </div>
      </div>

      {children}
    </article>
  );
}

// Valeurs autorisées pour la navigation entre les différents modules.
type PageKey =
  | 'dashboard'
  | 'activites'
  | 'participants'
  | 'inscriptions'
  | 'presences'
  | 'sessions'
  | 'intervenants'
  | 'imports';

// Application principale : elle contient la navigation et le tableau de bord.
function App() {
  // Stocke les données de toutes les API statistiques du tableau de bord.
  const [data, setData] = useState<DashboardData | null>(null);
  // Indique si le premier chargement des statistiques est en cours.
  const [loading, setLoading] = useState(true);
  // Indique si une actualisation manuelle est en cours.
  const [refreshing, setRefreshing] = useState(false);
  // Mémorise l'année sélectionnée dans le filtre d'évolution annuelle.
  const [selectedYear, setSelectedYear] = useState('all');
  // Mémorise l'heure de la dernière actualisation réussie.
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  // Mémorise la page actuellement affichée dans l'espace principal.
  // La valeur initiale 'dashboard' affiche le tableau de bord au démarrage.
  const [activePage, setActivePage] = useState<PageKey>('dashboard');
  // Données détaillées des API NestJS nécessaires au filtre par activité.
  const [activityFilterData, setActivityFilterData] = useState<ActivityFilterData | null>(null);
  // Message éventuel si les données détaillées ne peuvent pas être chargées.
  const [activityFilterError, setActivityFilterError] = useState<string | null>(null);
  // Identifiant de l'activité sélectionnée ; 'all' signifie toutes les activités.
  const [selectedActivityId, setSelectedActivityId] = useState('all');

  // Associe un titre clair à chaque page pour l'en-tête principal.
  const pageTitles: Record<PageKey, string> = {
    dashboard: 'Tableau de bord',
    activites: 'Gestion des activités',
    participants: 'Gestion des participants',
    inscriptions: 'Gestion des inscriptions',
    presences: 'Gestion des présences',
    sessions: 'Gestion des sessions',
    intervenants: 'Gestion des intervenants',
    imports: 'Importation des données',
  };

  // Charge ou actualise les données du dashboard.
  const refreshDashboard = useCallback(async () => {
    // Active l'indicateur visuel d'actualisation.
    setRefreshing(true);
    // Efface un éventuel message d'erreur précédent.
    setActivityFilterError(null);

    try {
      // Charge en parallèle les statistiques FastAPI et les données REST NestJS.
      const [statisticsResult, operationalResult] = await Promise.allSettled([
        loadDashboardData(),
        loadActivityFilterData(),
      ]);

      // Actualise les statistiques si FastAPI répond correctement.
      if (statisticsResult.status === 'fulfilled') {
        setData(statisticsResult.value);
      }

      // Actualise les activités, inscriptions, participants, sessions et présences.
      if (operationalResult.status === 'fulfilled') {
        setActivityFilterData(operationalResult.value);
      } else {
        // Signale précisément l'échec de chargement des données utilisées par le filtre.
        setActivityFilterError(
          operationalResult.reason instanceof Error
            ? operationalResult.reason.message
            : 'Impossible de charger les données détaillées des activités.',
        );
      }

      // Mémorise l'heure de la dernière actualisation.
      setLastUpdated(new Date());
    } finally {
      // Termine les indicateurs de chargement même si une route échoue.
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Charge les données au montage du composant.
  useEffect(() => {
    // Charge les statistiques automatiquement au premier affichage du composant.
    void refreshDashboard();
  }, [refreshDashboard]);

  // Récupère les indicateurs généraux.
  // Extrait les indicateurs de chaque réponse API, si elle est disponible.
  // Récupère les indicateurs généraux calculés par FastAPI.
  const overview = data?.overview?.indicateurs;
  // Récupère les statistiques démographiques des participants.
  const participantStats = data?.participants?.indicateurs;
  // Récupère les statistiques des activités.
  const activityStats = data?.activities?.indicateurs;
  // Récupère les statistiques des inscriptions.
  const registrationStats = data?.registrations?.indicateurs;
  // Récupère les statistiques de présence.
  const presenceStats = data?.presences?.indicateurs;
  // Récupère les statistiques géographiques.
  const geographyStats = data?.geography?.indicateurs;

  // Construit la liste des années présentes dans les données opérationnelles.
  // Les dates d'activités, d'inscriptions et de sessions sont prises en compte.
  const availableYears = useMemo(() => {
    const years = new Set<number>();

    // Ajoute les années provenant de l'API NestJS lorsque les données sont disponibles.
    if (activityFilterData) {
      const dateGroups: { rows: ApiRow[]; keys: string[] }[] = [
        { rows: activityFilterData.activities, keys: ['dateDebut', 'date_debut', 'dateStart', 'date_start'] },
        { rows: activityFilterData.registrations, keys: ['dateInscription', 'date_inscription', 'createdAt', 'created_at'] },
        { rows: activityFilterData.sessions, keys: ['dateSession', 'date_session', 'date', 'jour'] },
      ];

      for (const group of dateGroups) {
        for (const row of group.rows) {
          const year = getYearFromValue(getApiValue(row, group.keys));
          if (year) years.add(Number(year));
        }
      }
    }

    // Complète la liste avec les années déjà fournies par FastAPI.
    for (const row of data?.evolution?.evolution ?? []) {
      years.add(row.annee);
    }

    return [...years].sort((a, b) => b - a);
  }, [activityFilterData, data?.evolution?.evolution]);

  // Construit les options du filtre à partir des activités enregistrées dans PostgreSQL.
  const activityOptions = useMemo(() => {
    const rows = activityFilterData?.activities ?? [];

    return rows
      .map((activity) => {
        // Identifie l'activité, quel que soit le nom de propriété renvoyé par Prisma.
        const id = getApiId(activity, ['idActivite', 'id_activite', 'id']);
        // Récupère son titre ou son libellé.
        const title = getApiValue(activity, [
          'titre', 'title', 'libelle', 'nomActivite', 'nom_activite',
        ]);

        // Ignore les lignes qui ne possèdent pas d'identifiant.
        if (!id) return null;

        return { id, label: String(title ?? `Activité ${id}`) };
      })
      // Élimine les éléments nuls avant de générer les options du select.
      .filter((item): item is { id: string; label: string } => item !== null)
      // Trie les activités par ordre alphabétique.
      .sort((a, b) => a.label.localeCompare(b.label, 'fr'));
  }, [activityFilterData]);


  // Affiche le nom de l'activité sélectionnée à côté des filtres.
  const selectedActivityLabel = selectedActivityId === 'all'
    ? 'Toutes les activités'
    : activityOptions.find((item) => item.id === selectedActivityId)?.label
      ?? 'Activité sélectionnée';

  // Indique si les données détaillées des activités sont disponibles.
  const activityFilterReady = activityFilterData !== null;

  // Recalcule tous les indicateurs et graphiques avec les filtres activité + année.
  const dashboardMetrics = useMemo(() => {
    if (!activityFilterData) return null;
    return calculateDashboardMetrics(activityFilterData, selectedActivityId, selectedYear);
  }, [activityFilterData, selectedActivityId, selectedYear]);

  // Indique si les filtres limitent le périmètre global.
  const isFilteredScope = selectedActivityId !== 'all' || selectedYear !== 'all';
  // Autorise les valeurs statistiques globales uniquement lorsque les deux filtres sont sur "Toutes".
  const isGlobalScope = !isFilteredScope;

  // Sélectionne les données de l'évolution annuelle correspondant au périmètre actif.
  const evolutionData = dashboardMetrics?.evolutionData ?? (
    isGlobalScope
      ? (data?.evolution?.evolution ?? []).filter((row) =>
          selectedYear === 'all' || String(row.annee) === selectedYear,
        )
      : []
  );

  // Utilise les répartitions calculées localement lorsque les API opérationnelles sont disponibles.
  // Sinon, les répartitions FastAPI ne sont affichées qu'en mode global pour éviter de présenter des chiffres non filtrés.
  const genderData = dashboardMetrics?.genderData ?? (
    isGlobalScope ? prepareChartData(participantStats?.repartition_sexe) : []
  );
  const ageData = dashboardMetrics?.ageData ?? (
    isGlobalScope ? prepareChartData(participantStats?.repartition_age) : []
  );
  const activityTypeData = dashboardMetrics?.activityTypeData ?? (
    isGlobalScope ? prepareChartData(activityStats?.repartition_type) : []
  );
  const regionData = dashboardMetrics?.regionData ?? (
    isGlobalScope
      ? (geographyStats?.repartition_regions ?? []).map((item) => ({
          name: item.region,
          nombre: item.nombre_participants,
        }))
      : []
  );
  const sessionData = dashboardMetrics?.sessionData ?? (
    isGlobalScope
      ? (presenceStats?.par_session ?? []).map((item) => ({
          name: item.session,
          presents: item.presents,
          absents: item.absents,
          nonPointes: item.non_pointes,
        }))
      : []
  );
  const popularActivities = dashboardMetrics?.popularActivities ?? (
    isGlobalScope ? (registrationStats?.repartition_activite ?? []).slice(0, 10) : []
  );

  // Détermine si le dashboard a été chargé.
  // Détecte les erreurs signalées par les API statistiques.
  const hasErrors = (data?.errors.length ?? 0) > 0;

  // Affiche l'heure de dernière actualisation.
  const updateTime = lastUpdated
    ? lastUpdated.toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Non actualisé';

  return (
    <div className="app-shell">

      {/* Barre latérale de navigation. */}
      <aside className="sidebar">

        <a className="brand" href="#overview" aria-label="Youth Computing - accueil">
          <img
            src={youthLogo}
            alt="Logo Youth Computing"
            className="brand-logo-image"
          />
        </a>
          <div>
            <span>Management Platform</span>
          </div> <br />
        <div className="nav-label">MENU PRINCIPAL</div>

        <nav className="sidebar-nav">
          <a
            href="#overview"
            className={`nav-link ${activePage === 'dashboard' ? 'active' : ''}`}
            onClick={(e) => {
              e.preventDefault();
              setActivePage('dashboard');
            }}
          >
            <LayoutDashboard size={19} />
            <span>Dashboard</span>
          </a>

          <a
            href="#activities"
            className={`nav-link ${activePage === 'activites' ? 'active' : ''}`}
            onClick={(e) => {
              e.preventDefault();
              setActivePage('activites');
            }}
          >
            <CalendarDays size={19} />
            <span>Activités</span>
          </a>

          <a
            href="#participants"
            className={`nav-link ${activePage === 'participants' ? 'active' : ''}`}
            onClick={(e) => {
              e.preventDefault();
              setActivePage('participants');
            }}
          >
            <Users size={19} />
            <span>Participants</span>
          </a>

          <a
            href="#attendance"
            className={`nav-link ${activePage === 'presences' ? 'active' : ''}`}
            onClick={(e) => {
              e.preventDefault();
              setActivePage('presences');
            }}
          >
            <CheckCircle2 size={19} />
            <span>Présences</span>
          </a>

          <a
            href="#registrations"
            className={`nav-link ${activePage === 'inscriptions' ? 'active' : ''}`}
            onClick={(e) => {
              e.preventDefault();
              setActivePage('inscriptions');
            }}
          >
            <ClipboardList size={19} />
            <span>Inscriptions</span>
          </a>

          <a
            href="#sessions"
            className={`nav-link ${activePage === 'sessions' ? 'active' : ''}`}
            onClick={(e) => {
              e.preventDefault();
              setActivePage('sessions');
            }}
          >
            <Activity size={19} />
            <span>Sessions</span>
          </a>

          {/* Ouvre le module de gestion des intervenants. */}
          <a
            href="#intervenants"
            className={`nav-link ${activePage === 'intervenants' ? 'active' : ''}`}
            onClick={(e) => {
              // Empêche le navigateur de naviguer vers une ancre inexistante.
              e.preventDefault();
              // Affiche la page Intervenants dans la zone principale.
              setActivePage('intervenants');
            }}
          >
            <Briefcase size={19} />
            <span>Intervenants</span>
          </a>

          {/* Ouvre le module d'importation et de contrôle des fichiers historiques. */}
          <a
            href="#imports"
            className={`nav-link ${activePage === 'imports' ? 'active' : ''}`}
            onClick={(event) => {
              // Empêche le navigateur de suivre une ancre qui n'est pas une page séparée.
              event.preventDefault();
              // Affiche le module Import Excel / CSV.
              setActivePage('imports');
            }}
          >
            <FileSpreadsheet size={19} />
            <span>Import Excel / CSV</span>
          </a>

          {/* Accès direct à la partie Évolution annuelle du tableau de bord. */}
          <a
            href="#evolution"
            className="nav-link"
            onClick={() => setActivePage('dashboard')}
          >
            <TrendingUp size={19} />
            <span>Évolution annuelle</span>
          </a>

          {/* Retourne vers la page d'accueil publique du site. */}
          <a
            href="/"
            className="nav-link"
            aria-label="Retourner à la page d'accueil"
          >
            <Home size={19} />
            <span>Page d'accueil</span>
          </a>
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-status">
            <span className="status-dot" />
            <span>Data API</span>
            <strong>{hasErrors ? 'Partielle' : data ? 'Connectée' : '...'}</strong>
          </div>

          <p>© 2026 Youth Computing</p>
        </div>
      </aside>

      {/* Contenu principal. */}
      <main className="main-content">

        {/* En-tête. */}
        <header className="topbar">
          <div>
            <span className="breadcrumb">
              Youth Computing / {activePage === 'dashboard' ? 'Analyse' : 'Gestion'}
            </span>
            <h1>{pageTitles[activePage]}</h1>
          </div>

          {activePage === 'dashboard' && (
            <div className="topbar-actions">
              <div className="update-info">
                <span className="status-dot" />
                <span>Actualisé à {updateTime}</span>
              </div>

              <button
                className="refresh-button"
                type="button"
                onClick={() => void refreshDashboard()}
                disabled={refreshing}
              >
                <RefreshCw
                  size={16}
                  className={refreshing ? 'spin' : ''}
                />
                Actualiser
              </button>
            </div>
          )}
        </header>

        {/* Zone de contenu. */}
        {/* Si une page de gestion est sélectionnée, affiche son composant dédié. */}
        {activePage !== 'dashboard' ? (
          <div className={`dashboard-content ${activePage}-content`}>
            {/* Affiche le composant correspondant à la page choisie dans le menu. */}
            {activePage === 'activites' ? (
              <ActivitesPage />
            ) : activePage === 'participants' ? (
              <ParticipantsPage />
            ) : activePage === 'inscriptions' ? (
              <InscriptionsPage />
            ) : activePage === 'presences' ? (
              <PresencesPage />
            ) : activePage === 'sessions' ? (
              <SessionsPage />
            ) : activePage === 'intervenants' ? (
              <IntervenantsPage />
            ) : activePage === 'imports' ? (
              <ImportsPage />
            ) : (
              // Ce message sert de secours si une nouvelle page n'est pas encore intégrée.
              <div>Page en préparation</div>
            )}
          </div>
        ) : (
          <div className="dashboard-content" id="overview">
            {/* Sinon, conserve et affiche le tableau de bord analytique existant. */}

          <section className="welcome-section">
            <div>
              <span className="eyebrow">ESPACE DÉCISIONNEL</span>
              <h2>Vue d'ensemble</h2>
              <p>
                Suivez et analysez les activités de Youth Computing
                grâce aux données centralisées.
              </p>
            </div>

            <div className="year-indicator">
              <CalendarDays size={17} />
              <span>Données institutionnelles</span>
            </div>
          </section>

          {/* Filtres combinés qui recalculent les indicateurs et graphiques. */}
          <section
            aria-label="Filtrer le tableau de bord par activité et par année"
            style={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '12px',
              marginBottom: '22px',
              padding: '16px 20px',
              background: '#FFFFFF',
              border: '1px solid #E8EDF4',
              borderRadius: '14px',
            }}
          >
            {/* Libellé du filtre. */}
            <label htmlFor="activity-dashboard-filter" style={{ fontWeight: 600 }}>
              Filtrer par activité
            </label>

            {/* Liste alimentée avec les activités récupérées dans PostgreSQL. */}
            <select
              id="activity-dashboard-filter"
              value={selectedActivityId}
              onChange={(event) => setSelectedActivityId(event.target.value)}
              disabled={!activityFilterReady || refreshing}
              style={{
                minWidth: '250px',
                maxWidth: '100%',
                padding: '10px 12px',
                border: '1px solid #D7DFEA',
                borderRadius: '9px',
                background: '#FFFFFF',
                color: '#24324A',
                font: 'inherit',
              }}
            >
              <option value="all">Toutes les activités</option>
              {activityOptions.map((activity) => (
                <option key={activity.id} value={activity.id}>
                  {activity.label}
                </option>
              ))}
            </select>

            {/* Filtre global par année : il affecte les KPI et les graphiques. */}
            <label htmlFor="year-dashboard-filter" style={{ fontWeight: 600 }}>
              Année
            </label>
            <select
              id="year-dashboard-filter"
              value={selectedYear}
              onChange={(event) => setSelectedYear(event.target.value)}
              disabled={refreshing}
              style={{
                minWidth: '150px',
                maxWidth: '100%',
                padding: '10px 12px',
                border: '1px solid #D7DFEA',
                borderRadius: '9px',
                background: '#FFFFFF',
                color: '#24324A',
                font: 'inherit',
              }}
            >
              <option value="all">Toutes les années</option>
              {availableYears.map((year) => (
                <option key={year} value={String(year)}>{year}</option>
              ))}
            </select>

            {/* Indique le périmètre choisi. */}
            <span style={{ color: '#64748B', fontSize: '0.88rem' }}>
              {activityFilterReady
                ? `Périmètre : ${selectedActivityLabel} · ${selectedYear === 'all' ? 'Toutes les années' : selectedYear}`
                : 'Chargement des activités...'}
            </span>
          </section>

          {/* Affiche une erreur si une des routes REST nécessaires au filtre est indisponible. */}
          {activityFilterError && (
            <div className="error-banner" role="alert">
              <XCircle size={19} />
              <div>
                <strong>Le filtre par activité n'a pas pu charger toutes les données.</strong>
                <p>{activityFilterError}</p>
                <p>Vérifie les proxys Vite des routes /activites, /participants, /inscriptions, /sessions et /presences.</p>
              </div>
            </div>
          )}

          {/* État du chargement. */}
          {loading && (
            <div className="loading-banner">
              <RefreshCw size={18} className="spin" />
              Chargement des statistiques...
            </div>
          )}

          {/* Erreurs éventuelles des API. */}
          {hasErrors && (
            <div className="error-banner">
              <XCircle size={19} />
              <div>
                <strong>Certaines statistiques sont indisponibles.</strong>

                <ul>
                  {data?.errors.map((error) => (
                    <li key={error}>{error}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {/* Cartes KPI. */}
          <section className="metrics-grid">

            <MetricCard
              title="Activités"
              value={formatNumber(
                dashboardMetrics?.activityCount ??
                (isGlobalScope ? overview?.total_activites ?? activityStats?.total_activites : undefined),
              )}
              description={isGlobalScope
                ? 'Total des activités enregistrées'
                : 'Activités dans le périmètre sélectionné'}
              icon={CalendarDays}
              color="#2855C5"
            />

            <MetricCard
              title="Participants"
              value={formatNumber(
                dashboardMetrics?.participantCount ??
                (isGlobalScope ? overview?.total_participants_base ?? participantStats?.total_participants : undefined),
              )}
              description={isGlobalScope
                ? 'Participants dans la base'
                : 'Participants inscrits dans le périmètre'}
              icon={Users}
              color="#119B84"
            />

            <MetricCard
              title="Inscriptions"
              value={formatNumber(
                dashboardMetrics?.registrationCount ??
                (isGlobalScope ? overview?.total_inscriptions ?? registrationStats?.total_inscriptions : undefined),
              )}
              description={isGlobalScope
                ? 'Inscriptions enregistrées'
                : 'Inscriptions dans le périmètre'}
              icon={ClipboardList}
              color="#8058D7"
            />

            <MetricCard
              title="Participation"
              value={formatPercentage(
                dashboardMetrics?.participationRate ??
                (isGlobalScope ? presenceStats?.taux_participation_pct : undefined),
              )}
              description={dashboardMetrics?.participationRate === undefined && !isGlobalScope
                ? 'Aucune présence renseignée'
                : 'Présents / présences renseignées'}
              icon={TrendingUp}
              color="#D38B24"
            />

          </section>

          {/* Deuxième ligne de KPI. */}
          <section className="secondary-metrics">

            <div className="small-metric">
              <div className="small-metric-icon present">
                <CheckCircle2 size={19} />
              </div>

              <div>
                <strong>{formatNumber(dashboardMetrics?.presentCount ?? (isGlobalScope ? presenceStats?.total_presents : undefined))}</strong>
                <span>Présents</span>
              </div>
            </div>

            <div className="small-metric">
              <div className="small-metric-icon absent">
                <XCircle size={19} />
              </div>

              <div>
                <strong>{formatNumber(dashboardMetrics?.absentCount ?? (isGlobalScope ? presenceStats?.total_absents : undefined))}</strong>
                <span>Absents</span>
              </div>
            </div>

            <div className="small-metric">
              <div className="small-metric-icon sessions">
                <Activity size={19} />
              </div>

              <div>
                <strong>{formatNumber(dashboardMetrics?.sessionCount ?? (isGlobalScope ? overview?.total_sessions : undefined))}</strong>
                <span>Sessions</span>
              </div>
            </div>

            <div className="small-metric">
              <div className="small-metric-icon locations">
                <MapPin size={19} />
              </div>

              <div>
                <strong>{formatNumber(dashboardMetrics?.regionData.length ?? (isGlobalScope ? geographyStats?.total_regions : undefined))}</strong>
                <span>Régions représentées</span>
              </div>
            </div>

          </section>

          {/* Précise quelles parties du tableau de bord sont influencées par le filtre. */}
          <p style={{ color: '#64748B', fontSize: '0.84rem', margin: '0 0 14px' }}>
            Les deux filtres s'appliquent aux indicateurs et aux graphiques. Les activités sont rattachées à leur date de début, les inscriptions à leur date d'inscription et les présences à l'année de leur session. Les répartitions démographiques et géographiques portent sur les participants inscrits dans le périmètre choisi.
          </p>

          {/* Graphiques annuels et par type. */}
          <section className="charts-grid" id="evolution">

            <ChartCard
              title="Évolution annuelle"
              subtitle={`Activités, sessions, inscriptions et participants · ${selectedActivityLabel} · ${selectedYear === 'all' ? 'toutes les années' : selectedYear}`}
              className="chart-large"
            >
              {evolutionData.length > 0 ? (
                <div className="chart-container">
                  <ResponsiveContainer width="100%" height={290}>
                    <LineChart data={evolutionData}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke="#E8EDF4"
                      />

                      <XAxis
                        dataKey="annee"
                        tick={{ fill: '#718096', fontSize: 12 }}
                      />

                      <YAxis
                        allowDecimals={false}
                        tick={{ fill: '#718096', fontSize: 12 }}
                      />

                      <Tooltip />
                      <Legend />

                      <Line
                        type="monotone"
                        dataKey="total_activites"
                        name="Activités"
                        stroke="#2855C5"
                        strokeWidth={3}
                        dot={{ r: 4 }}
                      />

                      <Line
                        type="monotone"
                        dataKey="total_sessions"
                        name="Sessions"
                        stroke="#F59E0B"
                        strokeWidth={3}
                        dot={{ r: 4 }}
                      />

                      <Line
                        type="monotone"
                        dataKey="total_inscriptions"
                        name="Inscriptions"
                        stroke="#14A38B"
                        strokeWidth={3}
                        dot={{ r: 4 }}
                      />

                      <Line
                        type="monotone"
                        dataKey="participants_uniques"
                        name="Participants uniques"
                        stroke="#8B5CF6"
                        strokeWidth={3}
                        dot={{ r: 4 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyChart />
              )}
            </ChartCard>

            <ChartCard
              title="Activités par type"
              subtitle="Répartition des activités enregistrées"
            >
              {activityTypeData.length > 0 ? (
                <div className="chart-container">
                  <ResponsiveContainer width="100%" height={290}>
                    <PieChart>
                      <Pie
                        data={activityTypeData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="45%"
                        outerRadius={95}
                        innerRadius={55}
                        paddingAngle={3}
                      >
                        {activityTypeData.map((item, index) => (
                          <Cell
                            key={item.name}
                            fill={chartColors[index % chartColors.length]}
                          />
                        ))}
                      </Pie>

                      <Tooltip />
                      <Legend verticalAlign="bottom" />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyChart />
              )}
            </ChartCard>

          </section>

          {/* Participants et géographie. */}
          <section className="charts-grid" id="participants">

            <ChartCard
              title="Répartition par sexe"
              subtitle={`Participants du périmètre : ${selectedActivityLabel}`}
            >
              {genderData.length > 0 ? (
                <div className="chart-container">
                  <ResponsiveContainer width="100%" height={275}>
                    <PieChart>
                      <Pie
                        data={genderData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="45%"
                        outerRadius={90}
                        innerRadius={48}
                      >
                        {genderData.map((item, index) => (
                          <Cell
                            key={item.name}
                            fill={chartColors[index % chartColors.length]}
                          />
                        ))}
                      </Pie>

                      <Tooltip />
                      <Legend verticalAlign="bottom" />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyChart />
              )}
            </ChartCard>

            <ChartCard
              title="Répartition par âge"
              subtitle={"Âge des participants : " + (selectedYear === 'all' ? "aujourd'hui" : `au 31 décembre ${selectedYear}`)}
            >
              {ageData.length > 0 ? (
                <div className="chart-container">
                  <ResponsiveContainer width="100%" height={275}>
                    <BarChart data={ageData}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke="#E8EDF4"
                      />

                      <XAxis
                        dataKey="name"
                        tick={{ fontSize: 11 }}
                      />

                      <YAxis allowDecimals={false} />
                      <Tooltip />

                      <Bar
                        dataKey="value"
                        name="Participants"
                        fill="#2855C5"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyChart />
              )}
            </ChartCard>

          </section>

          {/* Répartition géographique et fréquentation. */}
          <section className="charts-grid">

            <ChartCard
              title="Répartition géographique"
              subtitle={`Participants inscrits : ${selectedActivityLabel} · ${selectedYear === 'all' ? 'toutes les années' : selectedYear}`}
            >
              {regionData.length > 0 ? (
                <div className="chart-container">
                  <ResponsiveContainer width="100%" height={290}>
                    <BarChart
                      data={regionData}
                      layout="vertical"
                      margin={{ left: 5, right: 15 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        horizontal={false}
                        stroke="#E8EDF4"
                      />

                      <XAxis type="number" allowDecimals={false} />

                      <YAxis
                        type="category"
                        dataKey="name"
                        width={100}
                        tick={{ fontSize: 11 }}
                      />

                      <Tooltip />

                      <Bar
                        dataKey="nombre"
                        name="Participants"
                        fill="#14A38B"
                        radius={[0, 6, 6, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyChart />
              )}
            </ChartCard>

            <ChartCard
              title="Présences par session"
              subtitle={`Pointages par session : ${selectedActivityLabel} · ${selectedYear === 'all' ? 'toutes les années' : selectedYear}`}
            >
              {sessionData.length > 0 ? (
                <div className="chart-container">
                  <ResponsiveContainer width="100%" height={290}>
                    <BarChart data={sessionData}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke="#E8EDF4"
                      />

                      <XAxis
                        dataKey="name"
                        tick={{ fontSize: 10 }}
                      />

                      <YAxis allowDecimals={false} />
                      <Tooltip />
                      <Legend />

                      <Bar
                        dataKey="presents"
                        name="Présents"
                        stackId="attendance"
                        fill="#14A38B"
                      />

                      <Bar
                        dataKey="absents"
                        name="Absents"
                        stackId="attendance"
                        fill="#E05B79"
                      />

                      <Bar
                        dataKey="nonPointes"
                        name="Non pointés"
                        stackId="attendance"
                        fill="#F59E0B"
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyChart />
              )}
            </ChartCard>

          </section>

          {/* Tableau des activités. */}
          <section className="table-section" id="registrations">
            <div className="table-header">
              <div>
                <h3>Activités et inscriptions</h3>
                <p>Vue détaillée des inscriptions dans le périmètre sélectionné</p>
              </div>

              <span className="table-count">
                {popularActivities.length} activité(s)
              </span>
            </div>

            {popularActivities.length > 0 ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Activité</th>
                      <th>Inscriptions</th>
                      <th>Participants uniques</th>
                    </tr>
                  </thead>

                  <tbody>
                    {popularActivities.map((activity) => (
                      <tr key={activity.id_activite}>
                        <td>{activity.titre}</td>

                        <td>
                          <strong>
                            {formatNumber(activity.nombre_inscriptions)}
                          </strong>
                        </td>

                        <td>
                          {formatNumber(activity.participants_uniques)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyChart />
            )}
          </section>

          {/* Module analytique décisionnel complémentaire : filtres avancés, fidélisation et exports. */}
          <DecisionDashboard data={activityFilterData} />

          {/* Pied de page. */}
          <footer className="dashboard-footer">
            <span>Youth Computing · Plateforme de gestion et d'analyse</span>
            <span>React · FastAPI · PostgreSQL</span>
          </footer>

          </div>
        )}
      </main>
    </div>
  );
}

// Exporte le composant App pour qu'il soit utilisé par main.tsx.
export default App;
