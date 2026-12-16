-- =========================================================
-- BASE DE DONNEES : YOUTH COMPUTING
-- VERSION POSTGRESQL
-- =========================================================

-- =========================================================
-- SUPPRESSION DES TABLES EXISTANTES
-- ATTENTION : DROP TABLE CASCADE supprime aussi les données
-- et les objets dépendants. À exécuter en connaissance de cause.
-- =========================================================

DROP TABLE IF EXISTS activite_intervenant CASCADE;
DROP TABLE IF EXISTS presence CASCADE;
DROP TABLE IF EXISTS inscription CASCADE;
DROP TABLE IF EXISTS sessions CASCADE;
DROP TABLE IF EXISTS intervenant CASCADE;
DROP TABLE IF EXISTS participant CASCADE;
DROP TABLE IF EXISTS activite CASCADE;
DROP TABLE IF EXISTS utilisateur CASCADE;
DROP TABLE IF EXISTS role CASCADE;

-- =========================================================
-- 1. TABLE ROLE
-- =========================================================

CREATE TABLE role (
    id_role INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nom_role VARCHAR(100) NOT NULL UNIQUE,
    description TEXT
);

-- =========================================================
-- 2. TABLE UTILISATEUR
-- =========================================================

CREATE TABLE utilisateur (
    id_utilisateur INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_role INT NOT NULL,
    nom VARCHAR(100) NOT NULL,
    prenom VARCHAR(100) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    mot_de_passe VARCHAR(255) NOT NULL,
    statut VARCHAR(50) NOT NULL DEFAULT 'ACTIF',
    CONSTRAINT fk_utilisateur_role
        FOREIGN KEY (id_role)
        REFERENCES role(id_role)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
);

-- =========================================================
-- 3. TABLE PARTICIPANT
-- =========================================================

CREATE TABLE participant (
    id_participant INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nom VARCHAR(100) NOT NULL,
    prenom VARCHAR(100) NOT NULL,
    sexe VARCHAR(20),
    date_naissance DATE,
    telephone VARCHAR(20),
    email VARCHAR(150) UNIQUE,
    niveau_etude VARCHAR(100),
    profession VARCHAR(100),
    ville VARCHAR(100),
    region VARCHAR(100)
);

-- =========================================================
-- 4. TABLE ACTIVITE
-- =========================================================

CREATE TABLE activite (
    id_activite INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_utilisateur INT NOT NULL,
    titre VARCHAR(200) NOT NULL,
    type_activite VARCHAR(100) NOT NULL,
    description TEXT,
    date_debut DATE NOT NULL,
    date_fin DATE NOT NULL,
    heure_debut TIME,
    heure_fin TIME,
    lieu VARCHAR(200),
    mode VARCHAR(50),
    capacite INT NOT NULL DEFAULT 0,
    statut VARCHAR(50) NOT NULL DEFAULT 'PLANIFIEE',
    CONSTRAINT fk_activite_utilisateur
        FOREIGN KEY (id_utilisateur)
        REFERENCES utilisateur(id_utilisateur)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    CONSTRAINT chk_activite_capacite
        CHECK (capacite >= 0),
    CONSTRAINT chk_activite_dates
        CHECK (date_fin >= date_debut),
    CONSTRAINT chk_activite_heures
        CHECK (
            heure_fin IS NULL
            OR heure_debut IS NULL
            OR heure_fin > heure_debut
        )
);

-- =========================================================
-- 5. TABLE SESSION
-- =========================================================
-- "session" peut poser problème comme nom.
-- On utilise donc "sessions" au pluriel.

CREATE TABLE sessions (
    id_session INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_activite INT NOT NULL,
    libelle VARCHAR(200) NOT NULL,
    date_session DATE NOT NULL,
    heure_debut TIME,
    heure_fin TIME,
    lieu VARCHAR(200),
    CONSTRAINT fk_session_activite
        FOREIGN KEY (id_activite)
        REFERENCES activite(id_activite)
        ON UPDATE CASCADE
        ON DELETE CASCADE,
    CONSTRAINT chk_session_heures
        CHECK (
            heure_fin IS NULL
            OR heure_debut IS NULL
            OR heure_fin > heure_debut
        )
);

-- =========================================================
-- 6. TABLE INSCRIPTION
-- =========================================================

CREATE TABLE inscription (
    id_inscription INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_participant INT NOT NULL,
    id_activite INT NOT NULL,
    date_inscription TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    statut VARCHAR(50) NOT NULL DEFAULT 'EN_ATTENTE',
    CONSTRAINT fk_inscription_participant
        FOREIGN KEY (id_participant)
        REFERENCES participant(id_participant)
        ON UPDATE CASCADE
        ON DELETE CASCADE,
    CONSTRAINT fk_inscription_activite
        FOREIGN KEY (id_activite)
        REFERENCES activite(id_activite)
        ON UPDATE CASCADE
        ON DELETE CASCADE,
    CONSTRAINT uq_participant_activite
        UNIQUE (id_participant, id_activite)
);

-- =========================================================
-- 7. TABLE PRESENCE
-- =========================================================

CREATE TABLE presence (
    id_presence INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_participant INT NOT NULL,
    id_session INT NOT NULL,
    statut_presence VARCHAR(50) NOT NULL DEFAULT 'ABSENT',
    date_enregistrement TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    observation TEXT,
    CONSTRAINT fk_presence_participant
        FOREIGN KEY (id_participant)
        REFERENCES participant(id_participant)
        ON UPDATE CASCADE
        ON DELETE CASCADE,
    CONSTRAINT fk_presence_session
        FOREIGN KEY (id_session)
        REFERENCES sessions(id_session)
        ON UPDATE CASCADE
        ON DELETE CASCADE,
    CONSTRAINT uq_presence_participant_session
        UNIQUE (id_participant, id_session)
);

-- =========================================================
-- 8. TABLE INTERVENANT
-- =========================================================

CREATE TABLE intervenant (
    id_intervenant INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nom VARCHAR(100) NOT NULL,
    prenom VARCHAR(100) NOT NULL,
    fonction VARCHAR(100),
    organisme VARCHAR(150),
    email VARCHAR(150),
    telephone VARCHAR(20)
);

-- =========================================================
-- 9. TABLE ASSOCIATIVE ACTIVITE_INTERVENANT
-- =========================================================

CREATE TABLE activite_intervenant (
    id_activite INT NOT NULL,
    id_intervenant INT NOT NULL,
    PRIMARY KEY (id_activite, id_intervenant),
    CONSTRAINT fk_ai_activite
        FOREIGN KEY (id_activite)
        REFERENCES activite(id_activite)
        ON UPDATE CASCADE
        ON DELETE CASCADE,
    CONSTRAINT fk_ai_intervenant
        FOREIGN KEY (id_intervenant)
        REFERENCES intervenant(id_intervenant)
        ON UPDATE CASCADE
        ON DELETE CASCADE
);

-- =========================================================
-- DONNEES DE BASE
-- =========================================================

-- ROLES
INSERT INTO role (nom_role, description)
VALUES
('ADMINISTRATEUR', 'Gestion complète de la plateforme'),
('RESPONSABLE', 'Gestion des activités et des sessions'),
('AGENT', 'Gestion des inscriptions et présences');

-- UTILISATEUR ADMINISTRATEUR
-- Le mot de passe doit être remplacé par un vrai hash.
INSERT INTO utilisateur
(id_role, nom, prenom, email, mot_de_passe, statut)
VALUES
(1, 'Admin', 'Youth Computing', 'admin@youthcomputing.mg',
 '$2y$10$REMPLACER_PAR_UN_HASH', 'ACTIF');

-- EXEMPLES DE PARTICIPANTS
INSERT INTO participant
(nom, prenom, sexe, date_naissance, telephone, email, niveau_etude,
 profession, ville, region)
VALUES
('RAKOTO', 'Jean', 'M', '2002-05-15', '0340000001',
 'jean.rakoto@email.com', 'Licence', 'Etudiant',
 'Antananarivo', 'Analamanga'),
('RABE', 'Marie', 'F', '2001-08-20', '0340000002',
 'marie.rabe@email.com', 'Master', 'Etudiante',
 'Antananarivo', 'Analamanga');

-- EXEMPLE D'ACTIVITE
INSERT INTO activite
(id_utilisateur, titre, type_activite, description, date_debut, date_fin,
 heure_debut, heure_fin, lieu, mode, capacite, statut)
VALUES
(1, 'Formation en Informatique', 'FORMATION',
 'Initiation aux outils informatiques et au développement web.',
 '2026-10-01', '2026-10-03', '09:00:00', '16:00:00',
 'Antananarivo', 'PRESENTIEL', 50, 'PLANIFIEE');

-- EXEMPLE DE SESSION
INSERT INTO sessions
(id_activite, libelle, date_session, heure_debut, heure_fin, lieu)
VALUES
(1, 'Session 1 - Introduction', '2026-10-01',
 '09:00:00', '12:00:00', 'Salle informatique');

-- EXEMPLE D'INTERVENANT
INSERT INTO intervenant
(nom, prenom, fonction, organisme, email, telephone)
VALUES
('RAKOTO', 'Paul', 'Formateur', 'Youth Computing',
 'paul.rakoto@email.com', '0340000010');

-- AFFECTATION DE L'INTERVENANT A L'ACTIVITE
INSERT INTO activite_intervenant (id_activite, id_intervenant)
VALUES (1, 1);

-- EXEMPLE D'INSCRIPTION
INSERT INTO inscription (id_participant, id_activite, statut)
VALUES (1, 1, 'CONFIRMEE');

-- EXEMPLE DE PRESENCE
INSERT INTO presence
(id_participant, id_session, statut_presence, observation)
VALUES
(1, 1, 'PRESENT', 'Présence enregistrée à l''heure');

-- =========================================================
-- FIN DU SCRIPT
-- =========================================================
