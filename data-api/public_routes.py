"""Routes publiques Youth Computing : catalogue d'activités et inscriptions visiteurs.

Les visiteurs n'accèdent jamais à la liste complète des participants. Le formulaire
crée le participant (ou réutilise son e-mail existant), puis crée l'inscription.
"""

from __future__ import annotations

import os
import re
from datetime import date, datetime, time
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import psycopg2
from psycopg2.extras import RealDictCursor
from dotenv import load_dotenv
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

router = APIRouter(tags=["Espace public"])


def _connect_database():
    """Reprend la configuration PostgreSQL du projet depuis backend/.env."""
    project_root = Path(__file__).resolve().parents[1]
    backend_env = project_root / "backend" / ".env"
    load_dotenv(backend_env, override=False)

    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        raise HTTPException(status_code=503, detail="DATABASE_URL introuvable dans backend/.env.")

    parsed = urlsplit(database_url)
    query_items = [(key, value) for key, value in parse_qsl(parsed.query) if key.lower() != "schema"]
    clean_url = urlunsplit((parsed.scheme, parsed.netloc, parsed.path, urlencode(query_items), parsed.fragment))

    try:
        return psycopg2.connect(clean_url, connect_timeout=5)
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Connexion PostgreSQL impossible.") from exc


def _json_value(value: Any) -> Any:
    if isinstance(value, (date, datetime, time)):
        return value.isoformat()
    return value


class PublicRegistrationInput(BaseModel):
    id_activite: int = Field(gt=0)
    nom: str = Field(min_length=1, max_length=100)
    prenom: str = Field(min_length=1, max_length=100)
    email: str = Field(min_length=5, max_length=150)
    telephone: str | None = Field(default=None, max_length=20)
    sexe: str | None = Field(default=None, max_length=20)
    date_naissance: date | None = None
    niveau_etude: str | None = Field(default=None, max_length=100)
    profession: str | None = Field(default=None, max_length=100)
    ville: str | None = Field(default=None, max_length=100)
    region: str | None = Field(default=None, max_length=100)


@router.get("/activites")
def list_public_activities():
    """Retourne uniquement les activités planifiées/en cours, non terminées."""
    connection = _connect_database()
    try:
        with connection.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute(
                """
                SELECT
                    a.id_activite,
                    a.titre,
                    a.type_activite,
                    a.description,
                    a.date_debut,
                    a.date_fin,
                    a.heure_debut,
                    a.heure_fin,
                    a.lieu,
                    a.mode,
                    a.capacite,
                    a.statut,
                    COUNT(i.id_inscription) FILTER (
                        WHERE UPPER(BTRIM(COALESCE(i.statut, ''))) <> 'ANNULEE'
                    )::integer AS inscrits,
                    CASE
                        WHEN COALESCE(a.capacite, 0) <= 0 THEN NULL
                        ELSE GREATEST(
                            a.capacite - COUNT(i.id_inscription) FILTER (
                                WHERE UPPER(BTRIM(COALESCE(i.statut, ''))) <> 'ANNULEE'
                            ),
                            0
                        )::integer
                    END AS places_restantes
                FROM public.activite a
                LEFT JOIN public.inscription i ON i.id_activite = a.id_activite
                WHERE UPPER(BTRIM(COALESCE(a.statut, ''))) IN ('PLANIFIEE', 'EN_COURS')
                  AND a.date_fin >= CURRENT_DATE
                GROUP BY a.id_activite
                ORDER BY a.date_debut ASC, a.id_activite ASC
                """
            )
            rows = cursor.fetchall()
            return {
                "activites": [
                    {key: _json_value(value) for key, value in row.items()}
                    for row in rows
                ]
            }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Impossible de charger les activités publiques.") from exc
    finally:
        connection.close()


@router.post("/inscriptions", status_code=201)
def create_public_registration(payload: PublicRegistrationInput):
    """Crée une inscription publique sans exposer la liste des participants."""
    email = payload.email.strip().lower()
    if not payload.nom.strip() or not payload.prenom.strip():
        raise HTTPException(status_code=422, detail="Le nom et le prénom sont obligatoires.")
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise HTTPException(status_code=422, detail="Adresse e-mail invalide.")
    if payload.date_naissance and payload.date_naissance > date.today():
        raise HTTPException(status_code=422, detail="La date de naissance ne peut pas être dans le futur.")

    connection = _connect_database()
    try:
        # Le verrou sur l'activité sérialise les inscriptions concurrentes et évite
        # de dépasser la capacité lorsque celle-ci est supérieure à zéro.
        with connection:
            with connection.cursor(cursor_factory=RealDictCursor) as cursor:
                cursor.execute(
                    """
                    SELECT id_activite, capacite, statut, date_fin
                    FROM public.activite
                    WHERE id_activite = %s
                    FOR UPDATE
                    """,
                    (payload.id_activite,),
                )
                activity = cursor.fetchone()
                if not activity:
                    raise HTTPException(status_code=404, detail="Cette activité n'existe pas ou n'est plus disponible.")

                status = str(activity["statut"] or "").strip().upper()
                if status not in {"PLANIFIEE", "EN_COURS"} or activity["date_fin"] < date.today():
                    raise HTTPException(status_code=409, detail="Les inscriptions pour cette activité sont fermées.")

                cursor.execute(
                    """
                    SELECT COUNT(*) AS total
                    FROM public.inscription
                    WHERE id_activite = %s
                      AND UPPER(BTRIM(COALESCE(statut, ''))) <> 'ANNULEE'
                    """,
                    (payload.id_activite,),
                )
                registered_count = int(cursor.fetchone()["total"])
                capacity = int(activity["capacite"] or 0)
                if capacity > 0 and registered_count >= capacity:
                    raise HTTPException(status_code=409, detail="Cette activité a atteint sa capacité maximale.")

                # L'e-mail est normalisé en minuscules pour réutiliser un participant
                # déjà présent. L'e-mail est unique dans la table participant.
                cursor.execute(
                    "SELECT id_participant, nom, prenom FROM public.participant WHERE LOWER(BTRIM(email)) = %s LIMIT 1",
                    (email,),
                )
                participant = cursor.fetchone()
                if participant:
                    same_nom = str(participant["nom"] or "").strip().casefold() == payload.nom.strip().casefold()
                    same_prenom = str(participant["prenom"] or "").strip().casefold() == payload.prenom.strip().casefold()
                    if not (same_nom and same_prenom):
                        raise HTTPException(
                            status_code=409,
                            detail="Cet e-mail est déjà associé à un autre nom. Contactez l'équipe Youth Computing pour vérifier votre dossier.",
                        )
                    participant_id = int(participant["id_participant"])
                else:
                    cursor.execute(
                        """
                        INSERT INTO public.participant (
                            nom, prenom, sexe, date_naissance, telephone, email,
                            niveau_etude, profession, ville, region
                        ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                        ON CONFLICT (email) DO NOTHING
                        RETURNING id_participant
                        """,
                        (
                            payload.nom.strip(), payload.prenom.strip(), payload.sexe,
                            payload.date_naissance, payload.telephone.strip() if payload.telephone else None,
                            email, payload.niveau_etude, payload.profession, payload.ville, payload.region,
                        ),
                    )
                    inserted_participant = cursor.fetchone()
                    if inserted_participant:
                        participant_id = int(inserted_participant["id_participant"])
                    else:
                        cursor.execute(
                            "SELECT id_participant FROM public.participant WHERE LOWER(BTRIM(email)) = %s LIMIT 1",
                            (email,),
                        )
                        existing = cursor.fetchone()
                        if not existing:
                            raise HTTPException(status_code=409, detail="Impossible de retrouver le participant associé à cet e-mail.")
                        participant_id = int(existing["id_participant"])

                cursor.execute(
                    """
                    SELECT id_inscription
                    FROM public.inscription
                    WHERE id_participant = %s AND id_activite = %s
                    LIMIT 1
                    """,
                    (participant_id, payload.id_activite),
                )
                duplicate = cursor.fetchone()
                if duplicate:
                    raise HTTPException(status_code=409, detail="Une inscription existe déjà avec cette adresse e-mail pour cette activité.")

                cursor.execute(
                    """
                    INSERT INTO public.inscription (id_participant, id_activite, statut)
                    VALUES (%s, %s, 'EN_ATTENTE')
                    RETURNING id_inscription, date_inscription, statut
                    """,
                    (participant_id, payload.id_activite),
                )
                inscription = cursor.fetchone()

        return {
            "message": "Votre demande d'inscription a été enregistrée. Elle est en attente de validation.",
            "id_inscription": int(inscription["id_inscription"]),
            "date_inscription": _json_value(inscription["date_inscription"]),
            "statut": inscription["statut"],
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Impossible d'enregistrer l'inscription pour le moment.") from exc
    finally:
        connection.close()
