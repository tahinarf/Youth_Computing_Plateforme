"""Routes FastAPI pour l'import contrôlé des données Youth Computing depuis CSV / Excel.

Flux : choix de l'entité -> téléversement -> aperçu -> mapping -> validation -> insertion PostgreSQL.
Les fichiers sont conservés temporairement dans .import-staging.
"""

from __future__ import annotations

import csv
import json
import os
import re
import unicodedata
import uuid
from datetime import date, datetime, timedelta
from io import BytesIO, StringIO
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import pandas as pd
import psycopg2
from dotenv import load_dotenv
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field

# Préfixe ajouté dans main.py : /imports.
router = APIRouter(tags=["Importation des données"])

# Limites de sécurité pour les imports en environnement de développement.
MAX_FILE_BYTES = 10 * 1024 * 1024  # 10 Mo maximum par fichier.
MAX_ROWS = 20_000                 # 20 000 lignes maximum par import.
PREVIEW_LIMIT = 15                # Nombre de lignes affichées dans l'aperçu.
STAGING_DIR = Path(__file__).resolve().parent / ".import-staging"
STAGING_DIR.mkdir(parents=True, exist_ok=True)

# Champs de la table public.participant décrits dans le modèle Youth Computing.
PARTICIPANT_FIELDS = [
    "nom",
    "prenom",
    "sexe",
    "date_naissance",
    "telephone",
    "email",
    "niveau_etude",
    "profession",
    "ville",
    "region",
]

# Seuls nom et prénom sont obligatoires pour cette première version de l'import.
#
REQUIRED_FIELDS = {"nom", "prenom"}

# Alias courants permettant de proposer automatiquement un mapping.
# Champs et alias propres à chaque type de données importables.
# Les cibles correspondent aux noms de colonnes snake_case utilisés par le projet.
ENTITY_CONFIG: dict[str, dict[str, Any]] = {
    "participants": {
        "label": "Participants",
        "fields": PARTICIPANT_FIELDS,
        "required": {"nom", "prenom"},
    },
    "activites": {
        "label": "Activités",
        "fields": [
            "titre", "type_activite", "description", "date_debut", "date_fin",
            "heure_debut", "heure_fin", "lieu", "mode", "capacite", "statut", "id_utilisateur",
        ],
        "required": {
            "titre", "type_activite", "date_debut", "date_fin", "heure_debut",
            "heure_fin", "lieu", "mode", "capacite", "statut",
        },
    },
    "inscriptions": {
        "label": "Inscriptions",
        "fields": ["id_participant", "id_activite", "date_inscription", "statut"],
        "required": {"id_participant", "id_activite"},
    },
    "presences": {
        "label": "Présences",
        "fields": ["id_participant", "id_session", "statut_presence", "observation"],
        "required": {"id_participant", "id_session"},
    },
}

FIELD_ALIASES_BY_ENTITY: dict[str, dict[str, list[str]]] = {
    "participants": {
        "nom": ["nom", "name", "lastname", "last_name", "nom_famille", "nom de famille"],
        "prenom": ["prenom", "prénom", "firstname", "first_name", "given_name"],
        "sexe": ["sexe", "genre", "gender", "sex"],
        "date_naissance": ["date_naissance", "date naissance", "date de naissance", "naissance", "birth_date", "date_of_birth", "dob"],
        "telephone": ["telephone", "téléphone", "tel", "phone", "mobile", "contact"],
        "email": ["email", "e_mail", "mail", "adresse_email", "courriel"],
        "niveau_etude": ["niveau_etude", "niveau étude", "niveau d'etude", "niveau", "education", "education_level"],
        "profession": ["profession", "occupation", "emploi", "job"],
        "ville": ["ville", "city", "commune"],
        "region": ["region", "région", "area", "province"],
    },
    "activites": {
        "titre": ["titre", "titre_activite", "nom_activite", "activity", "title", "nom"],
        "type_activite": ["type_activite", "type activite", "type", "categorie", "category"],
        "description": ["description", "details", "contenu"],
        "date_debut": ["date_debut", "date debut", "debut", "date_start", "start_date"],
        "date_fin": ["date_fin", "date fin", "fin", "date_end", "end_date"],
        "heure_debut": ["heure_debut", "heure debut", "debut_heure", "start_time"],
        "heure_fin": ["heure_fin", "heure fin", "fin_heure", "end_time"],
        "lieu": ["lieu", "location", "ville", "endroit"],
        "mode": ["mode", "modalite", "modalite_participation"],
        "capacite": ["capacite", "capacité", "capacity", "nb_places"],
        "statut": ["statut", "status", "etat", "état"],
        "id_utilisateur": ["id_utilisateur", "utilisateur_id", "user_id", "organisateur_id"],
    },
    "inscriptions": {
        "id_participant": ["id_participant", "participant_id", "participant", "participant_ref"],
        "id_activite": ["id_activite", "activite_id", "activity_id", "activite", "activité"],
        "date_inscription": ["date_inscription", "date inscription", "date", "created_at", "date_creation"],
        "statut": ["statut", "statut_inscription", "status", "etat", "état"],
    },
    "presences": {
        "id_participant": ["id_participant", "participant_id", "participant", "participant_ref"],
        "id_session": ["id_session", "session_id", "session", "session_ref"],
        "statut_presence": ["statut_presence", "statut presence", "presence", "status", "statut"],
        "observation": ["observation", "observations", "commentaire", "remarque", "notes"],
    },
}

# Le module Activités utilise déjà l'administrateur de test id=1 par défaut.
DEFAULT_ACTIVITY_USER_ID = 1
VALID_ACTIVITY_TYPES = {"ATELIER", "FORMATION", "CONFERENCE", "CONCOURS", "AUTRE"}
VALID_ACTIVITY_STATUSES = {"PLANIFIEE", "EN_COURS", "TERMINEE", "ANNULEE"}
VALID_ACTIVITY_MODES = {"PRESENTIEL", "DISTANCIEL", "HYBRIDE"}
VALID_REGISTRATION_STATUSES = {"EN_ATTENTE", "CONFIRMEE", "ANNULEE"}
VALID_PRESENCE_STATUSES = {"PRESENT", "ABSENT"}


class ImportActionRequest(BaseModel):
    """Corps commun des actions valider et confirmer l'import."""

    import_id: str = Field(min_length=10, max_length=64)
    mapping: dict[str, str] = Field(default_factory=dict)


def _normalise_header(value: Any) -> str:
    """Normalise un nom de colonne pour comparer les alias."""
    text = unicodedata.normalize("NFKD", str(value or ""))
    text = "".join(char for char in text if not unicodedata.combining(char))
    text = text.strip().lower()
    text = re.sub(r"[^a-z0-9]+", "_", text)
    return text.strip("_")


def _json_value(value: Any) -> str | None:
    """Convertit une cellule Pandas en valeur JSON simple."""
    if value is None or pd.isna(value):
        return None
    if isinstance(value, (datetime, date, pd.Timestamp)):
        return value.isoformat()
    text = str(value).strip()
    return text if text else None


def _load_dataframe(filename: str, content: bytes) -> pd.DataFrame:
    """Lit le fichier CSV, XLSX ou XLS dans un DataFrame."""
    extension = Path(filename).suffix.lower()
    buffer = BytesIO(content)

    try:
        if extension == ".csv":
            # Essaie UTF-8 puis Windows-1252 pour les anciens CSV francophones.
            try:
                dataframe = pd.read_csv(
                    buffer,
                    dtype=object,
                    sep=None,
                    engine="python",
                    encoding="utf-8-sig",
                )
            except UnicodeDecodeError:
                buffer.seek(0)
                dataframe = pd.read_csv(
                    buffer,
                    dtype=object,
                    sep=None,
                    engine="python",
                    encoding="cp1252",
                )
        elif extension == ".xlsx":
            dataframe = pd.read_excel(buffer, dtype=object, engine="openpyxl")
        elif extension == ".xls":
            # Le paquet xlrd est requis pour les anciens classeurs .xls.
            dataframe = pd.read_excel(buffer, dtype=object, engine="xlrd")
        else:
            raise HTTPException(
                status_code=415,
                detail="Format non pris en charge. Utilise CSV, XLSX ou XLS.",
            )
    except HTTPException:
        raise
    except ImportError as exc:
        raise HTTPException(
            status_code=500,
            detail="Moteur Excel manquant. Installe openpyxl et xlrd dans l'environnement FastAPI.",
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=422,
            detail=f"Lecture du fichier impossible : {exc}",
        ) from exc

    if dataframe.empty and len(dataframe.columns) == 0:
        raise HTTPException(status_code=422, detail="Le fichier ne contient pas d'en-tête exploitable.")

    # Nettoie les noms des colonnes et empêche les en-têtes vides.
    cleaned_columns: list[str] = []
    for index, column in enumerate(dataframe.columns, start=1):
        header = str(column).strip()
        cleaned_columns.append(header or f"Colonne_{index}")

    # Refuse les en-têtes dupliqués qui rendraient le mapping ambigu.
    lowered = [_normalise_header(column) for column in cleaned_columns]
    if len(lowered) != len(set(lowered)):
        raise HTTPException(
            status_code=422,
            detail="Le fichier contient des noms de colonnes en double. Renomme les colonnes avant l'import.",
        )

    dataframe.columns = cleaned_columns
    if len(dataframe.index) > MAX_ROWS:
        raise HTTPException(
            status_code=413,
            detail=f"Le fichier contient plus de {MAX_ROWS} lignes. Divise-le en plusieurs fichiers.",
        )

    return dataframe


def _suggest_mapping(columns: list[str], entity: str = "participants") -> dict[str, str]:
    """Propose un mapping automatique à partir des alias de l'entité choisie."""
    normalized_columns = {_normalise_header(column): column for column in columns}
    suggestions: dict[str, str] = {}
    aliases_by_field = FIELD_ALIASES_BY_ENTITY.get(entity, FIELD_ALIASES_BY_ENTITY["participants"])

    for field, aliases in aliases_by_field.items():
        for alias in aliases:
            normalized_alias = _normalise_header(alias)
            if normalized_alias in normalized_columns:
                suggestions[field] = normalized_columns[normalized_alias]
                break

    return suggestions


def _get_staging_path(import_id: str) -> Path:
    """Valide l'identifiant et retourne le chemin du fichier temporaire."""
    try:
        safe_id = str(uuid.UUID(import_id))
    except (ValueError, AttributeError) as exc:
        raise HTTPException(status_code=400, detail="Identifiant d'import invalide.") from exc
    return STAGING_DIR / f"{safe_id}.json"


def _read_stage(import_id: str) -> dict[str, Any]:
    """Charge un import temporaire et vérifie son expiration."""
    path = _get_staging_path(import_id)
    if not path.exists():
        raise HTTPException(status_code=404, detail="Aucun aperçu actif pour cet import. Téléverse à nouveau le fichier.")

    try:
        stage = json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Le fichier temporaire d'import est illisible.") from exc

    created_at = datetime.fromisoformat(stage["created_at"])
    if datetime.now() - created_at > timedelta(hours=6):
        path.unlink(missing_ok=True)
        raise HTTPException(status_code=410, detail="L'aperçu a expiré après 6 heures. Téléverse le fichier à nouveau.")

    if stage.get("committed_at"):
        raise HTTPException(status_code=409, detail="Cet import a déjà été enregistré.")

    return stage


def _parse_date(value: str) -> str | None:
    """Accepte quelques formats courants et retourne AAAA-MM-JJ."""
    text = value.strip()
    if not text:
        return None

    formats = (
        "%Y-%m-%d",
        "%Y/%m/%d",
        "%d/%m/%Y",
        "%d-%m-%Y",
        "%d.%m.%Y",
        "%Y-%m-%d %H:%M:%S",
    )
    for date_format in formats:
        try:
            return datetime.strptime(text, date_format).date().isoformat()
        except ValueError:
            continue

    # Tente aussi les formats de date exportés par Excel/Pandas.
    try:
        parsed = pd.to_datetime(text, errors="raise", dayfirst=True)
        return parsed.date().isoformat()
    except Exception:
        return None


def _connect_database():
    """Ouvre une connexion PostgreSQL depuis backend/.env sans afficher le secret."""
    project_root = Path(__file__).resolve().parents[1]
    backend_env = project_root / "backend" / ".env"
    load_dotenv(backend_env, override=False)

    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        raise HTTPException(
            status_code=503,
            detail="DATABASE_URL introuvable. Vérifie le fichier backend/.env.",
        )

    # psycopg2 n'accepte pas le paramètre Prisma ?schema=public.
    parsed = urlsplit(database_url)
    query_items = [(key, value) for key, value in parse_qsl(parsed.query) if key.lower() != "schema"]
    clean_url = urlunsplit((parsed.scheme, parsed.netloc, parsed.path, urlencode(query_items), parsed.fragment))

    try:
        return psycopg2.connect(clean_url, connect_timeout=5)
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail="Connexion PostgreSQL impossible. Vérifie PostgreSQL et backend/.env.",
        ) from exc


# L'historique est conservé dans PostgreSQL, indépendamment des fichiers temporaires.
def _ensure_history_table(cursor) -> None:
    """Crée la table d'historique si elle n'existe pas encore."""
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS public.import_historique (
            import_id UUID PRIMARY KEY,
            file_name VARCHAR(255) NOT NULL,
            file_type VARCHAR(10),
            entity VARCHAR(30) NOT NULL DEFAULT 'participants',
            created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
            updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW(),
            status VARCHAR(40) NOT NULL DEFAULT 'EN_ATTENTE',
            total_rows INTEGER NOT NULL DEFAULT 0,
            valid_count INTEGER NOT NULL DEFAULT 0,
            duplicate_count INTEGER NOT NULL DEFAULT 0,
            invalid_count INTEGER NOT NULL DEFAULT 0,
            ignored_count INTEGER NOT NULL DEFAULT 0,
            inserted_count INTEGER NOT NULL DEFAULT 0
        )
        """
    )
    # Migration sans perte pour les historiques créés par la première version.
    cursor.execute(
        "ALTER TABLE public.import_historique ADD COLUMN IF NOT EXISTS entity VARCHAR(30) NOT NULL DEFAULT 'participants'"
    )


def _save_history(
    cursor,
    *,
    stage: dict[str, Any],
    status: str,
    total_rows: int,
    valid_count: int = 0,
    duplicate_count: int = 0,
    invalid_count: int = 0,
    ignored_count: int = 0,
    inserted_count: int = 0,
) -> None:
    """Insère ou actualise le résumé d'un import sans conserver ses données personnelles."""
    _ensure_history_table(cursor)
    created_at = datetime.fromisoformat(stage["created_at"])
    file_name = str(stage.get("file_name") or "fichier_sans_nom")[:255]
    file_type = Path(file_name).suffix.lower().lstrip(".")[:10] or None

    cursor.execute(
        """
        INSERT INTO public.import_historique (
            import_id, file_name, file_type, entity, created_at, updated_at, status,
            total_rows, valid_count, duplicate_count, invalid_count,
            ignored_count, inserted_count
        )
        VALUES (%s, %s, %s, %s, %s, NOW(), %s, %s, %s, %s, %s, %s, %s)
        ON CONFLICT (import_id) DO UPDATE SET
            file_name = EXCLUDED.file_name,
            file_type = EXCLUDED.file_type,
            entity = EXCLUDED.entity,
            updated_at = NOW(),
            status = EXCLUDED.status,
            total_rows = EXCLUDED.total_rows,
            valid_count = EXCLUDED.valid_count,
            duplicate_count = EXCLUDED.duplicate_count,
            invalid_count = EXCLUDED.invalid_count,
            ignored_count = EXCLUDED.ignored_count,
            inserted_count = EXCLUDED.inserted_count
        """,
        (
            stage["import_id"], file_name, file_type, stage.get("entity", "participants"), created_at, status,
            total_rows, valid_count, duplicate_count, invalid_count,
            ignored_count, inserted_count,
        ),
    )


def _normalise_participant_row(source_row: dict[str, Any], mapping: dict[str, str], row_number: int) -> dict[str, Any]:
    """Construit une ligne participant normalisée et ses erreurs."""
    values: dict[str, Any] = {}
    errors: list[str] = []
    warnings: list[str] = []

    for field in PARTICIPANT_FIELDS:
        source_column = mapping.get(field)
        raw_value = source_row.get(source_column) if source_column else None
        text = " ".join(str(raw_value).strip().split()) if raw_value is not None else ""
        values[field] = text or None

    # Contrôle des champs obligatoires.
    for field in REQUIRED_FIELDS:
        if not values.get(field):
            errors.append(f"Champ obligatoire manquant : {field}.")

    # Normalise l'e-mail et contrôle sa forme si une valeur est fournie.
    if values.get("email"):
        values["email"] = str(values["email"]).strip().lower()
        if not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", values["email"]):
            errors.append("Adresse e-mail invalide.")

    # Garde le téléphone en texte pour conserver les zéros initiaux.
    if values.get("telephone"):
        values["telephone"] = re.sub(r"\s+", " ", str(values["telephone"])).strip()

    # Convertit une date de naissance vers le format PostgreSQL DATE.
    if values.get("date_naissance"):
        parsed_date = _parse_date(str(values["date_naissance"]))
        if parsed_date is None:
            errors.append("Date de naissance invalide. Formats acceptés : AAAA-MM-JJ ou JJ/MM/AAAA.")
        else:
            values["date_naissance"] = parsed_date

    # Harmonise les valeurs de sexe fréquemment rencontrées dans les anciens fichiers.
    # Les autres valeurs sont conservées en majuscules pour ne pas perdre l'information source.
    if values.get("sexe"):
        raw_sex = str(values["sexe"]).strip().upper()
        normalized_sex = _normalise_header(raw_sex)
        if normalized_sex in {"m", "h", "homme", "masculin", "male"}:
            values["sexe"] = "M"
        elif normalized_sex in {"f", "femme", "feminin", "female"}:
            values["sexe"] = "F"
        else:
            values["sexe"] = raw_sex
            warnings.append("Valeur de sexe non standardisée : vérifie cette valeur.")

    # Vérifie les champs textuels pour éviter les valeurs démesurées.
    max_lengths = {
        "nom": 100,
        "prenom": 100,
        "sexe": 20,
        "telephone": 20,
        "email": 150,
        "niveau_etude": 100,
        "profession": 100,
        "ville": 100,
        "region": 100,
    }
    for field, max_length in max_lengths.items():
        value = values.get(field)
        if value is not None and len(str(value)) > max_length:
            errors.append(f"Le champ {field} dépasse {max_length} caractères.")

    # Une ligne sans aucune donnée est ignorée et signalée.
    if not any(value not in (None, "") for value in values.values()):
        warnings.append("Ligne vide ignorée.")

    return {
        "row_number": row_number,
        "values": values,
        "errors": errors,
        "warnings": warnings,
    }


def _database_duplicate_ids(rows: list[dict[str, Any]]) -> set[int]:
    """Détecte les participants déjà présents par e-mail ou téléphone."""
    duplicate_indexes: set[int] = set()
    connection = _connect_database()

    try:
        with connection.cursor() as cursor:
            for index, row in enumerate(rows):
                values = row["values"]
                email = values.get("email") or ""
                phone = re.sub(r"\D", "", str(values.get("telephone") or ""))

                if not email and not phone:
                    continue

                cursor.execute(
                    """
                    SELECT id_participant
                    FROM public.participant
                    WHERE (%s <> '' AND LOWER(COALESCE(email, '')) = LOWER(%s))
                       OR (%s <> '' AND regexp_replace(COALESCE(telephone, ''), '[^0-9]', '', 'g') = %s)
                    LIMIT 1
                    """,
                    (email, email, phone, phone),
                )
                if cursor.fetchone():
                    duplicate_indexes.add(index)
    finally:
        connection.close()

    return duplicate_indexes


def _analyse_participant_stage(stage: dict[str, Any], mapping: dict[str, str]) -> dict[str, Any]:
    """Valide le mapping, chaque ligne et les doublons dans le fichier et la base."""
    columns = stage["columns"]

    # Vérifie que chaque champ mappé correspond à une colonne réellement présente.
    for field, source_column in mapping.items():
        if field not in PARTICIPANT_FIELDS:
            raise HTTPException(status_code=400, detail=f"Champ cible non autorisé : {field}.")
        if source_column and source_column not in columns:
            raise HTTPException(status_code=400, detail=f"Colonne source absente : {source_column}.")

    # Vérifie que les deux champs obligatoires sont associés à des colonnes.
    missing_required_mapping = [field for field in REQUIRED_FIELDS if not mapping.get(field)]
    if missing_required_mapping:
        raise HTTPException(
            status_code=422,
            detail="Associe obligatoirement les colonnes nom et prénom avant la validation.",
        )

    analysed_rows: list[dict[str, Any]] = []
    file_keys: dict[str, int] = {}
    name_birth_keys: dict[str, int] = {}

    for index, source_row in enumerate(stage["rows"], start=2):
        item = _normalise_participant_row(source_row, mapping, index)

        # Ne conserve pas les lignes entièrement vides.
        if item["warnings"] and not any(item["values"].values()):
            item["status"] = "IGNOREE"
            analysed_rows.append(item)
            continue

        # Détecte les doublons internes par e-mail puis par téléphone.
        email = (item["values"].get("email") or "").strip().lower()
        phone = re.sub(r"\D", "", str(item["values"].get("telephone") or ""))
        key = f"email:{email}" if email else (f"phone:{phone}" if phone else "")
        if key:
            if key in file_keys:
                item["warnings"].append(f"Doublon dans le fichier : ligne {file_keys[key]}.")
                item["status"] = "DOUBLON"
            else:
                file_keys[key] = index

        # Détecte aussi les noms/prénoms inversés lorsque la date de naissance est connue.
        # Le tri des deux noms permet par exemple de rapprocher « Jean RAKOTO » et « RAKOTO Jean ».
        first_name = _normalise_header(item["values"].get("prenom") or "")
        last_name = _normalise_header(item["values"].get("nom") or "")
        birth_date = item["values"].get("date_naissance")
        if first_name and last_name and birth_date:
            sorted_names = "|".join(sorted([first_name, last_name]))
            name_birth_key = f"namebirth:{sorted_names}:{birth_date}"
            if name_birth_key in name_birth_keys:
                item["warnings"].append(
                    f"Doublon potentiel (nom/prénom et date de naissance) : ligne {name_birth_keys[name_birth_key]}."
                )
                item["status"] = "DOUBLON"
            else:
                name_birth_keys[name_birth_key] = index

        if item["errors"]:
            item["status"] = "ERREUR"
        elif item.get("status") != "DOUBLON":
            item["status"] = "VALIDE"

        analysed_rows.append(item)

    # Vérifie les doublons dans PostgreSQL uniquement pour les lignes sans erreur.
    candidates = [row for row in analysed_rows if row["status"] == "VALIDE"]
    duplicate_candidate_indexes = _database_duplicate_ids(candidates) if candidates else set()

    for candidate_index in duplicate_candidate_indexes:
        row = candidates[candidate_index]
        row["status"] = "DOUBLON"
        row["warnings"].append("Un participant présentant le même e-mail ou téléphone existe déjà dans la base.")

    valid_count = sum(1 for row in analysed_rows if row["status"] == "VALIDE")
    duplicate_count = sum(1 for row in analysed_rows if row["status"] == "DOUBLON")
    invalid_count = sum(1 for row in analysed_rows if row["status"] == "ERREUR")
    ignored_count = sum(1 for row in analysed_rows if row["status"] == "IGNOREE")

    return {
        "total_rows": len(stage["rows"]),
        "valid_count": valid_count,
        "duplicate_count": duplicate_count,
        "invalid_count": invalid_count,
        "ignored_count": ignored_count,
        "rows": analysed_rows,
    }




def _parse_time(value: str) -> str | None:
    """Normalise une heure vers HH:MM:SS."""
    text = value.strip()
    if not text:
        return None
    for fmt in ("%H:%M", "%H:%M:%S", "%H.%M"):
        try:
            return datetime.strptime(text, fmt).time().isoformat()
        except ValueError:
            continue
    try:
        parsed = pd.to_datetime(text, errors="raise")
        return parsed.time().replace(microsecond=0).isoformat()
    except Exception:
        return None


def _parse_datetime(value: str) -> str | None:
    """Normalise une date d'inscription sans perdre l'heure lorsqu'elle existe."""
    text = value.strip()
    if not text:
        return None
    try:
        parsed = pd.to_datetime(text, errors="raise", dayfirst=True)
        return parsed.to_pydatetime().replace(tzinfo=None, microsecond=0).isoformat(sep=" ")
    except Exception:
        return None


def _table_columns(cursor, table_name: str) -> set[str]:
    """Retourne les colonnes disponibles d'une table public connue."""
    cursor.execute(
        """
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = %s
        """,
        (table_name,),
    )
    columns = {str(row[0]) for row in cursor.fetchall()}
    if not columns:
        raise HTTPException(
            status_code=500,
            detail=f"La table public.{table_name} est introuvable. Vérifie le schéma PostgreSQL.",
        )
    return columns


def _choose_existing_column(columns: set[str], candidates: list[str], *, required: bool = False) -> str | None:
    """Choisit une colonne compatible parmi les variantes connues du modèle."""
    for candidate in candidates:
        if candidate in columns:
            return candidate
    if required:
        raise HTTPException(
            status_code=500,
            detail=f"Aucune colonne compatible trouvée parmi : {', '.join(candidates)}.",
        )
    return None


def _existing_id_set(cursor, table_name: str, id_column: str) -> set[int]:
    """Charge les identifiants existants pour contrôler les clés étrangères."""
    cursor.execute(f'SELECT "{id_column}" FROM public."{table_name}"')
    return {int(row[0]) for row in cursor.fetchall() if row[0] is not None}


def _generic_row(source_row: dict[str, Any], mapping: dict[str, str], fields: list[str], row_number: int) -> dict[str, Any]:
    """Extrait les champs mappés en conservant des chaînes simples avant typage."""
    values: dict[str, Any] = {}
    for field in fields:
        source_column = mapping.get(field)
        raw_value = source_row.get(source_column) if source_column else None
        text = " ".join(str(raw_value).strip().split()) if raw_value is not None else ""
        values[field] = text or None
    return {"row_number": row_number, "values": values, "errors": [], "warnings": []}


def _to_positive_int(value: Any, field: str, errors: list[str]) -> int | None:
    """Convertit un identifiant/capacité en entier positif."""
    if value in (None, ""):
        return None
    try:
        numeric = float(str(value).replace(",", "."))
        integer = int(numeric)
        if numeric != integer or integer <= 0:
            raise ValueError
        return integer
    except (ValueError, TypeError):
        errors.append(f"{field} doit être un entier positif.")
        return None


def _validate_mapping(stage: dict[str, Any], mapping: dict[str, str], entity: str) -> None:
    """Vérifie que les champs cibles et les colonnes sources sont autorisés."""
    if entity not in ENTITY_CONFIG:
        raise HTTPException(status_code=400, detail="Type d'import non pris en charge.")
    columns = stage["columns"]
    allowed_fields = set(ENTITY_CONFIG[entity]["fields"])
    for field, source_column in mapping.items():
        if field not in allowed_fields:
            raise HTTPException(status_code=400, detail=f"Champ cible non autorisé pour {entity} : {field}.")
        if source_column and source_column not in columns:
            raise HTTPException(status_code=400, detail=f"Colonne source absente : {source_column}.")
    missing = [field for field in ENTITY_CONFIG[entity]["required"] if not mapping.get(field)]
    if missing:
        raise HTTPException(
            status_code=422,
            detail="Associe les champs obligatoires avant la validation : " + ", ".join(sorted(missing)) + ".",
        )


def _analyse_extended_stage(stage: dict[str, Any], mapping: dict[str, str], entity: str) -> dict[str, Any]:
    """Contrôle les formats, références et doublons des activités, inscriptions et présences."""
    _validate_mapping(stage, mapping, entity)
    fields = ENTITY_CONFIG[entity]["fields"]
    analysed: list[dict[str, Any]] = []
    keys_in_file: dict[tuple[Any, ...], int] = {}

    for row_number, source_row in enumerate(stage["rows"], start=2):
        item = _generic_row(source_row, mapping, fields, row_number)
        values = item["values"]
        if not any(values.values()):
            item["status"] = "IGNOREE"
            item["warnings"].append("Ligne vide ignorée.")
            analysed.append(item)
            continue

        for field in ENTITY_CONFIG[entity]["required"]:
            if values.get(field) in (None, ""):
                item["errors"].append(f"Champ obligatoire manquant : {field}.")

        if entity == "activites":
            values["titre"] = str(values.get("titre") or "").strip()
            if values.get("type_activite"):
                values["type_activite"] = _normalise_header(values["type_activite"]).upper()
                if values["type_activite"] not in VALID_ACTIVITY_TYPES:
                    item["errors"].append("Type d'activité invalide. Valeurs : ATELIER, FORMATION, CONFERENCE, CONCOURS, AUTRE.")
            if values.get("statut"):
                values["statut"] = _normalise_header(values["statut"]).upper()
                if values["statut"] not in VALID_ACTIVITY_STATUSES:
                    item["errors"].append("Statut d'activité invalide. Valeurs : PLANIFIEE, EN_COURS, TERMINEE, ANNULEE.")
            if values.get("mode"):
                values["mode"] = _normalise_header(values["mode"]).upper()
                if values["mode"] not in VALID_ACTIVITY_MODES:
                    item["errors"].append("Mode invalide. Valeurs : PRESENTIEL, DISTANCIEL, HYBRIDE.")
            for field in ("date_debut", "date_fin"):
                if values.get(field):
                    parsed = _parse_date(str(values[field]))
                    if not parsed:
                        item["errors"].append(f"{field} invalide. Utilise AAAA-MM-JJ ou JJ/MM/AAAA.")
                    else:
                        values[field] = parsed
            for field in ("heure_debut", "heure_fin"):
                if values.get(field):
                    parsed = _parse_time(str(values[field]))
                    if not parsed:
                        item["errors"].append(f"{field} invalide. Utilise HH:MM.")
                    else:
                        values[field] = parsed
            if values.get("date_debut") and values.get("date_fin"):
                if values["date_fin"] < values["date_debut"]:
                    item["errors"].append("La date de fin doit être égale ou postérieure à la date de début.")
                elif values["date_fin"] == values["date_debut"] and values.get("heure_debut") and values.get("heure_fin") and values["heure_fin"] <= values["heure_debut"]:
                    item["errors"].append("L'heure de fin doit être postérieure à l'heure de début.")
            if values.get("capacite") is not None:
                values["capacite"] = _to_positive_int(values["capacite"], "capacite", item["errors"])
            # Même comportement que le formulaire actuel Activités : utilisateur admin id=1 par défaut.
            values["id_utilisateur"] = _to_positive_int(values.get("id_utilisateur") or DEFAULT_ACTIVITY_USER_ID, "id_utilisateur", item["errors"])
            if len(values.get("titre") or "") > 150:
                item["errors"].append("Le titre dépasse 150 caractères.")
            if len(values.get("lieu") or "") > 150:
                item["errors"].append("Le lieu dépasse 150 caractères.")

        elif entity == "inscriptions":
            for field in ("id_participant", "id_activite"):
                values[field] = _to_positive_int(values.get(field), field, item["errors"])
            raw_status = _normalise_header(values.get("statut") or "EN_ATTENTE").upper()
            values["statut"] = raw_status
            if raw_status not in VALID_REGISTRATION_STATUSES:
                item["errors"].append("Statut d'inscription invalide. Valeurs : EN_ATTENTE, CONFIRMEE, ANNULEE.")
            if values.get("date_inscription"):
                parsed = _parse_datetime(str(values["date_inscription"]))
                if not parsed:
                    item["errors"].append("Date d'inscription invalide. Utilise JJ/MM/AAAA ou AAAA-MM-JJ HH:MM.")
                else:
                    values["date_inscription"] = parsed

        elif entity == "presences":
            for field in ("id_participant", "id_session"):
                values[field] = _to_positive_int(values.get(field), field, item["errors"])
            raw_status = _normalise_header(values.get("statut_presence") or "PRESENT").upper()
            values["statut_presence"] = raw_status
            if raw_status not in VALID_PRESENCE_STATUSES:
                item["errors"].append("Statut de présence invalide. Valeurs : PRESENT ou ABSENT.")
            if len(values.get("observation") or "") > 1000:
                item["errors"].append("L'observation dépasse 1 000 caractères.")

        # Identité métier utilisée pour détecter les doublons dans le fichier.
        if entity == "activites" and not item["errors"]:
            key = (
                _normalise_header(values.get("titre")),
                values.get("date_debut"),
                _normalise_header(values.get("lieu")),
            )
        elif entity == "inscriptions" and not item["errors"]:
            key = (values.get("id_participant"), values.get("id_activite"))
        elif entity == "presences" and not item["errors"]:
            key = (values.get("id_participant"), values.get("id_session"))
        else:
            key = tuple()

        if key:
            if key in keys_in_file:
                item["status"] = "DOUBLON"
                item["warnings"].append(f"Doublon dans le fichier : ligne {keys_in_file[key]}.")
            else:
                keys_in_file[key] = row_number

        if item["errors"]:
            item["status"] = "ERREUR"
        elif item.get("status") != "DOUBLON":
            item["status"] = "VALIDE"
        analysed.append(item)

    candidates = [row for row in analysed if row.get("status") == "VALIDE"]
    if candidates:
        connection = _connect_database()
        try:
            with connection.cursor() as cursor:
                if entity == "activites":
                    columns = _table_columns(cursor, "activite")
                    # Récupère les activités existantes pour comparer le triplet titre/date/lieu.
                    cursor.execute("SELECT titre, date_debut, lieu FROM public.activite")
                    existing_keys = {
                        (_normalise_header(row[0]), row[1].isoformat() if hasattr(row[1], "isoformat") else str(row[1]), _normalise_header(row[2]))
                        for row in cursor.fetchall()
                    }
                    users = _existing_id_set(cursor, "utilisateur", "id_utilisateur") if "id_utilisateur" in columns else set()
                    for row in candidates:
                        values = row["values"]
                        key = (_normalise_header(values.get("titre")), values.get("date_debut"), _normalise_header(values.get("lieu")))
                        if key in existing_keys:
                            row["status"] = "DOUBLON"
                            row["warnings"].append("Une activité avec le même titre, la même date de début et le même lieu existe déjà.")
                        elif "id_utilisateur" in columns and values.get("id_utilisateur") not in users:
                            row["status"] = "ERREUR"
                            row["errors"].append(f"Utilisateur id={values.get('id_utilisateur')} introuvable. Associe un identifiant existant (par défaut : 1).")
                        else:
                            existing_keys.add(key)
                elif entity == "inscriptions":
                    _table_columns(cursor, "inscription")
                    participant_ids = _existing_id_set(cursor, "participant", "id_participant")
                    activity_ids = _existing_id_set(cursor, "activite", "id_activite")
                    cursor.execute("SELECT id_participant, id_activite FROM public.inscription")
                    existing_pairs = {(int(r[0]), int(r[1])) for r in cursor.fetchall()}
                    for row in candidates:
                        values = row["values"]
                        pair = (values.get("id_participant"), values.get("id_activite"))
                        if pair[0] not in participant_ids:
                            row["status"] = "ERREUR"
                            row["errors"].append(f"Participant id={pair[0]} introuvable.")
                        elif pair[1] not in activity_ids:
                            row["status"] = "ERREUR"
                            row["errors"].append(f"Activité id={pair[1]} introuvable.")
                        elif pair in existing_pairs:
                            row["status"] = "DOUBLON"
                            row["warnings"].append("Cette inscription participant/activité existe déjà.")
                        else:
                            existing_pairs.add(pair)
                elif entity == "presences":
                    _table_columns(cursor, "presence")
                    participant_ids = _existing_id_set(cursor, "participant", "id_participant")
                    session_ids = _existing_id_set(cursor, "sessions", "id_session")
                    cursor.execute("SELECT id_participant, id_session FROM public.presence")
                    existing_pairs = {(int(r[0]), int(r[1])) for r in cursor.fetchall()}
                    for row in candidates:
                        values = row["values"]
                        pair = (values.get("id_participant"), values.get("id_session"))
                        if pair[0] not in participant_ids:
                            row["status"] = "ERREUR"
                            row["errors"].append(f"Participant id={pair[0]} introuvable.")
                        elif pair[1] not in session_ids:
                            row["status"] = "ERREUR"
                            row["errors"].append(f"Session id={pair[1]} introuvable. Crée ou importe d'abord les sessions.")
                        elif pair in existing_pairs:
                            row["status"] = "DOUBLON"
                            row["warnings"].append("Cette présence participant/session existe déjà.")
                        else:
                            existing_pairs.add(pair)
        except HTTPException:
            raise
        except Exception as exc:
            # En développement, renvoie la cause SQL exacte au lieu de masquer
            # l'erreur derrière un message générique. Ne jamais inclure DATABASE_URL.
            print(
                f"[IMPORT VALIDATION] entity={entity} "
                f"error={type(exc).__name__}: {exc}",
                flush=True,
            )
            raise HTTPException(
                status_code=503,
                detail=(
                    f"Impossible de contrôler les références PostgreSQL pour {entity}. "
                    f"Cause : {type(exc).__name__}: {exc}"
                ),
            ) from exc
        finally:
            connection.close()

    valid_count = sum(1 for row in analysed if row.get("status") == "VALIDE")
    duplicate_count = sum(1 for row in analysed if row.get("status") == "DOUBLON")
    invalid_count = sum(1 for row in analysed if row.get("status") == "ERREUR")
    ignored_count = sum(1 for row in analysed if row.get("status") == "IGNOREE")
    return {
        "total_rows": len(stage["rows"]),
        "valid_count": valid_count,
        "duplicate_count": duplicate_count,
        "invalid_count": invalid_count,
        "ignored_count": ignored_count,
        "rows": analysed,
    }


def _analyse_stage(stage: dict[str, Any], mapping: dict[str, str]) -> dict[str, Any]:
    """Aiguille la validation vers le traitement du type de données choisi."""
    entity = stage.get("entity", "participants")
    if entity == "participants":
        return _analyse_participant_stage(stage, mapping)
    if entity in {"activites", "inscriptions", "presences"}:
        return _analyse_extended_stage(stage, mapping, entity)
    raise HTTPException(status_code=400, detail="Type d'import inconnu. Recommence avec une catégorie valide.")


def _insert_extended_rows(cursor, entity: str, rows: list[dict[str, Any]]) -> tuple[list[int], int]:
    """Insère les lignes valides avec un dernier contrôle anti-doublon en transaction."""
    inserted_ids: list[int] = []
    skipped_duplicates = 0

    if entity == "activites":
        columns = _table_columns(cursor, "activite")
        insert_fields = [
            "titre", "type_activite", "description", "date_debut", "date_fin",
            "heure_debut", "heure_fin", "lieu", "mode", "capacite", "statut",
        ]
        if "id_utilisateur" in columns:
            insert_fields.append("id_utilisateur")
        for row in rows:
            v = row["values"]
            cursor.execute(
                """SELECT id_activite FROM public.activite
                   WHERE LOWER(TRIM(titre)) = LOWER(TRIM(%s))
                     AND date_debut = %s
                     AND LOWER(TRIM(COALESCE(lieu, ''))) = LOWER(TRIM(COALESCE(%s, '')))
                   LIMIT 1""",
                (v.get("titre"), v.get("date_debut"), v.get("lieu")),
            )
            if cursor.fetchone():
                skipped_duplicates += 1
                continue
            insert_values = [v.get(field) for field in insert_fields if field != "id_utilisateur"]
            if "id_utilisateur" in insert_fields:
                insert_values.append(v.get("id_utilisateur") or DEFAULT_ACTIVITY_USER_ID)
            columns_sql = ", ".join(f'"{field}"' for field in insert_fields)
            placeholders = ", ".join(["%s"] * len(insert_fields))
            cursor.execute(
                f"INSERT INTO public.activite ({columns_sql}) VALUES ({placeholders}) RETURNING id_activite",
                tuple(insert_values),
            )
            inserted = cursor.fetchone()
            if inserted:
                inserted_ids.append(int(inserted[0]))

    elif entity == "inscriptions":
        columns = _table_columns(cursor, "inscription")
        status_column = _choose_existing_column(columns, ["statut_inscription", "statut"], required=False)
        date_column = _choose_existing_column(columns, ["date_inscription"], required=False)
        for row in rows:
            v = row["values"]
            cursor.execute(
                "SELECT id_inscription FROM public.inscription WHERE id_participant = %s AND id_activite = %s LIMIT 1",
                (v["id_participant"], v["id_activite"]),
            )
            if cursor.fetchone():
                skipped_duplicates += 1
                continue
            insert_fields = ["id_participant", "id_activite"]
            insert_values: list[Any] = [v["id_participant"], v["id_activite"]]
            if status_column:
                insert_fields.append(status_column)
                insert_values.append(v.get("statut") or "EN_ATTENTE")
            if date_column and v.get("date_inscription"):
                insert_fields.append(date_column)
                insert_values.append(v["date_inscription"])
            columns_sql = ", ".join(f'"{field}"' for field in insert_fields)
            placeholders = ", ".join(["%s"] * len(insert_fields))
            cursor.execute(
                f"INSERT INTO public.inscription ({columns_sql}) VALUES ({placeholders}) RETURNING id_inscription",
                tuple(insert_values),
            )
            inserted = cursor.fetchone()
            if inserted:
                inserted_ids.append(int(inserted[0]))

    elif entity == "presences":
        columns = _table_columns(cursor, "presence")
        status_column = _choose_existing_column(columns, ["statut_presence", "statut"], required=True)
        observation_column = _choose_existing_column(columns, ["observation", "observations"], required=False)
        for row in rows:
            v = row["values"]
            cursor.execute(
                "SELECT id_presence FROM public.presence WHERE id_participant = %s AND id_session = %s LIMIT 1",
                (v["id_participant"], v["id_session"]),
            )
            if cursor.fetchone():
                skipped_duplicates += 1
                continue
            insert_fields = ["id_participant", "id_session", status_column]
            insert_values: list[Any] = [v["id_participant"], v["id_session"], v.get("statut_presence") or "PRESENT"]
            if observation_column:
                insert_fields.append(observation_column)
                insert_values.append(v.get("observation"))
            columns_sql = ", ".join(f'"{field}"' for field in insert_fields)
            placeholders = ", ".join(["%s"] * len(insert_fields))
            cursor.execute(
                f"INSERT INTO public.presence ({columns_sql}) VALUES ({placeholders}) RETURNING id_presence",
                tuple(insert_values),
            )
            inserted = cursor.fetchone()
            if inserted:
                inserted_ids.append(int(inserted[0]))
    else:
        raise HTTPException(status_code=400, detail="Type d'import non pris en charge.")

    return inserted_ids, skipped_duplicates


@router.post("/preview")
async def preview_import(file: UploadFile = File(...), entity: str = Form("participants")):
    """Téléverse un CSV/Excel, lit son contenu et renvoie un aperçu sans insertion."""
    if entity not in ENTITY_CONFIG:
        raise HTTPException(status_code=400, detail="Type de données invalide.")
    filename = file.filename or "fichier_sans_nom"
    extension = Path(filename).suffix.lower()

    if extension not in {".csv", ".xlsx", ".xls"}:
        raise HTTPException(status_code=415, detail="Choisis un fichier .csv, .xlsx ou .xls.")

    content = await file.read(MAX_FILE_BYTES + 1)
    if not content:
        raise HTTPException(status_code=400, detail="Le fichier est vide.")
    if len(content) > MAX_FILE_BYTES:
        raise HTTPException(status_code=413, detail="Le fichier dépasse la limite de 10 Mo.")

    dataframe = _load_dataframe(filename, content)
    columns = [str(column) for column in dataframe.columns]

    # Transforme toutes les cellules en valeurs textuelles sûres pour le stockage temporaire.
    rows: list[dict[str, str | None]] = []
    for record in dataframe.to_dict(orient="records"):
        rows.append({str(key): _json_value(value) for key, value in record.items()})

    import_id = str(uuid.uuid4())
    stage = {
        "import_id": import_id,
        "entity": entity,
        "file_name": filename,
        "created_at": datetime.now().isoformat(),
        "columns": columns,
        "rows": rows,
        "committed_at": None,
    }
    _get_staging_path(import_id).write_text(
        json.dumps(stage, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    # L'enregistrement de l'historique ne stocke que le nom du fichier et les compteurs.
    connection = _connect_database()
    try:
        with connection.cursor() as cursor:
            _save_history(
                cursor,
                stage=stage,
                status="EN_ATTENTE",
                total_rows=len(rows),
            )
        connection.commit()
    except Exception as exc:
        connection.rollback()
        _get_staging_path(import_id).unlink(missing_ok=True)
        raise HTTPException(
            status_code=500,
            detail="Impossible de créer l'historique de cet import dans PostgreSQL.",
        ) from exc
    finally:
        connection.close()

    empty_rows = sum(1 for row in rows if not any(value for value in row.values()))

    return {
        "import_id": import_id,
        "file_name": filename,
        "entity": entity,
        "entity_label": ENTITY_CONFIG[entity]["label"],
        "file_type": extension.lstrip("."),
        "total_rows": len(rows),
        "total_columns": len(columns),
        "columns": columns,
        "suggested_mapping": _suggest_mapping(columns, entity),
        "empty_rows": empty_rows,
        "preview": [
            {"row_number": index + 2, **row}
            for index, row in enumerate(rows[:PREVIEW_LIMIT])
        ],
        "message": "Aperçu créé. Aucune donnée n'a encore été enregistrée dans PostgreSQL.",
    }


@router.post("/validate")
def validate_import(request: ImportActionRequest):
    """Valide le mapping, les champs obligatoires, les formats et les doublons."""
    stage = _read_stage(request.import_id)
    report = _analyse_stage(stage, request.mapping)

    connection = _connect_database()
    try:
        with connection.cursor() as cursor:
            _save_history(
                cursor,
                stage=stage,
                status="VALIDATION_TERMINEE" if report["valid_count"] > 0 else "AUCUNE_LIGNE_VALIDE",
                total_rows=report["total_rows"],
                valid_count=report["valid_count"],
                duplicate_count=report["duplicate_count"],
                invalid_count=report["invalid_count"],
                ignored_count=report["ignored_count"],
            )
        connection.commit()
    except Exception as exc:
        connection.rollback()
        raise HTTPException(status_code=500, detail="Impossible de mettre à jour l'historique de validation.") from exc
    finally:
        connection.close()

    return {
        "import_id": request.import_id,
        "file_name": stage["file_name"],
        "entity": stage.get("entity", "participants"),
        "entity_label": ENTITY_CONFIG.get(stage.get("entity", "participants"), {}).get("label", "Participants"),
        "total_rows": report["total_rows"],
        "valid_count": report["valid_count"],
        "duplicate_count": report["duplicate_count"],
        "invalid_count": report["invalid_count"],
        "ignored_count": report["ignored_count"],
        "rows": report["rows"][:PREVIEW_LIMIT],
        "can_commit": report["valid_count"] > 0,
        "message": "Validation terminée. Les lignes valides peuvent être intégrées.",
    }


@router.post("/commit")
def commit_import(request: ImportActionRequest):
    """Insère les lignes valides du type choisi dans PostgreSQL dans une transaction."""
    stage = _read_stage(request.import_id)
    entity = stage.get("entity", "participants")
    report = _analyse_stage(stage, request.mapping)

    valid_rows = [row for row in report["rows"] if row["status"] == "VALIDE"]
    if not valid_rows:
        raise HTTPException(
            status_code=422,
            detail="Aucune ligne valide à importer. Corrige le mapping ou le fichier avant de recommencer.",
        )

    inserted_ids: list[int] = []
    skipped_duplicates = report["duplicate_count"]
    skipped_invalid = report["invalid_count"] + report["ignored_count"]

    connection = _connect_database()
    try:
        with connection.cursor() as cursor:
            if entity == "participants":
                for row in valid_rows:
                    values = row["values"]
                    email = values.get("email") or ""
                    phone = re.sub(r"\D", "", str(values.get("telephone") or ""))
                    # Recontrôle le doublon dans la transaction juste avant l'insertion.
                    cursor.execute(
                        """
                        SELECT id_participant
                        FROM public.participant
                        WHERE (%s <> '' AND LOWER(COALESCE(email, '')) = LOWER(%s))
                           OR (%s <> '' AND regexp_replace(COALESCE(telephone, ''), '[^0-9]', '', 'g') = %s)
                        LIMIT 1
                        """,
                        (email, email, phone, phone),
                    )
                    if cursor.fetchone():
                        skipped_duplicates += 1
                        continue
                    cursor.execute(
                        """
                        INSERT INTO public.participant (
                            nom, prenom, sexe, date_naissance, telephone,
                            email, niveau_etude, profession, ville, region
                        ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                        RETURNING id_participant
                        """,
                        tuple(values.get(field) for field in PARTICIPANT_FIELDS),
                    )
                    inserted = cursor.fetchone()
                    if inserted:
                        inserted_ids.append(int(inserted[0]))
            else:
                inserted_ids, commit_duplicates = _insert_extended_rows(cursor, entity, valid_rows)
                skipped_duplicates += commit_duplicates

            _save_history(
                cursor,
                stage=stage,
                status="TERMINE",
                total_rows=report["total_rows"],
                valid_count=report["valid_count"],
                duplicate_count=skipped_duplicates,
                invalid_count=report["invalid_count"],
                ignored_count=report["ignored_count"],
                inserted_count=len(inserted_ids),
            )
        connection.commit()
    except HTTPException:
        connection.rollback()
        raise
    except Exception as exc:
        connection.rollback()
        raise HTTPException(
            status_code=500,
            detail=f"L'enregistrement a échoué ; aucune ligne de cette transaction n'a été validée. Vérifie les colonnes de la table {entity} et les valeurs autorisées.",
        ) from exc
    finally:
        connection.close()

    # Marque le fichier temporaire comme traité pour empêcher un second import accidentel.
    stage["committed_at"] = datetime.now().isoformat()
    _get_staging_path(request.import_id).write_text(
        json.dumps(stage, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    entity_label = ENTITY_CONFIG.get(entity, {}).get("label", "données")
    return {
        "import_id": request.import_id,
        "entity": entity,
        "entity_label": entity_label,
        "inserted_count": len(inserted_ids),
        "skipped_duplicate_count": skipped_duplicates,
        "skipped_invalid_count": skipped_invalid,
        "inserted_ids": inserted_ids,
        "message": f"Import terminé. Les lignes valides de {entity_label.lower()} ont été enregistrées dans PostgreSQL.",
    }

@router.get("/history")
def get_import_history():
    """Retourne les 100 imports les plus récents, du plus récent au plus ancien."""
    connection = _connect_database()
    try:
        with connection.cursor() as cursor:
            _ensure_history_table(cursor)
            cursor.execute(
                """
                SELECT
                    import_id, file_name, file_type, entity, created_at, updated_at,
                    status, total_rows, valid_count, duplicate_count,
                    invalid_count, ignored_count, inserted_count
                FROM public.import_historique
                ORDER BY created_at DESC, updated_at DESC
                LIMIT 100
                """
            )
            rows = cursor.fetchall()
        connection.commit()
    except Exception as exc:
        connection.rollback()
        raise HTTPException(status_code=500, detail="Impossible de lire l'historique des importations.") from exc
    finally:
        connection.close()

    return {
        "items": [
            {
                "import_id": str(row[0]),
                "file_name": row[1],
                "file_type": row[2],
                "entity": row[3],
                "entity_label": ENTITY_CONFIG.get(row[3], {}).get("label", row[3]),
                "created_at": row[4].isoformat() if row[4] else None,
                "updated_at": row[5].isoformat() if row[5] else None,
                "status": row[6],
                "total_rows": row[7],
                "valid_count": row[8],
                "duplicate_count": row[9],
                "invalid_count": row[10],
                "ignored_count": row[11],
                "inserted_count": row[12],
            }
            for row in rows
        ],
        "count": len(rows),
    }

