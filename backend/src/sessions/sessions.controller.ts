
/*
 * ============================================================
 * IMPORTATION DES MODULES ET DES OUTILS NÉCESSAIRES
 * ============================================================
 */

// Importe les décorateurs et exceptions utilisés par NestJS.
import {
  BadRequestException, // Permet de retourner une erreur HTTP 400 si les données sont invalides.
  Body,                // Permet de récupérer les données envoyées dans le corps d'une requête HTTP.
  Controller,          // Permet de déclarer une classe comme contrôleur NestJS.
  Delete,              // Permet de créer une route HTTP DELETE.
  Get,                 // Permet de créer une route HTTP GET.
  Param,               // Permet de récupérer un paramètre présent dans l'URL.
  Post,                // Permet de créer une route HTTP POST.
  Put,                 // Permet de créer une route HTTP PUT.
} from '@nestjs/common';

// Importe Temporal pour manipuler correctement les dates et les heures PostgreSQL.
import { Temporal } from '@js-temporal/polyfill';

// Importe PrismaService pour accéder à la base de données PostgreSQL.
import { PrismaService } from '../prisma/prisma.service.js';


/*
 * ============================================================
 * DÉCLARATION DU CONTRÔLEUR DES SESSIONS
 * ============================================================
 */

// Définit le préfixe commun de toutes les routes de ce contrôleur.
// Toutes les routes commenceront par /sessions.
@Controller('sessions')

// Déclare la classe responsable de la gestion des sessions.
export class SessionsController {

  /*
   * ==========================================================
   * CONSTRUCTEUR ET INJECTION DE DÉPENDANCE
   * ==========================================================
   */

  // Constructeur exécuté lors de l'initialisation du contrôleur.
  constructor(

    // Injecte PrismaService pour permettre au contrôleur
    // d'interroger et de modifier la base de données.
    private readonly prisma: PrismaService,

  ) {}


  /*
   * ==========================================================
   * MÉTHODE DE CONVERSION DES DATES ET DES HEURES
   * ==========================================================
   */

  // Méthode privée : elle est utilisée uniquement dans ce contrôleur.
  // Elle transforme les chaînes de caractères reçues par React
  // en objets Temporal compatibles avec le codec PostgreSQL de Prisma 8.
  private convertTemporalFields(
    // Reçoit les données de session sous la forme d'un objet.
    data: Record<string, unknown>,

  // La méthode modifie directement les propriétés de l'objet reçu.
  ): void {

    /*
     * --------------------------------------------------------
     * 1. CONVERSION DE LA DATE DE SESSION
     * --------------------------------------------------------
     */

    // Vérifie si React envoie le nom du champ en camelCase.
    // Exemple : dateSession.
    // Le nom attendu par le contrat Prisma actuel est date_session.
    if (
      'dateSession' in data &&
      !('date_session' in data)
    ) {

      // Copie la valeur camelCase dans la propriété snake_case.
      data['date_session'] = data['dateSession'];
    }

    // Supprime l'ancienne propriété camelCase.
    // Cela évite de transmettre deux noms pour le même champ à Prisma.
    delete data['dateSession'];

    // Vérifie que la date de session existe et qu'elle n'est pas nulle.
    if (
      data['date_session'] !== undefined &&
      data['date_session'] !== null
    ) {

      // Essaie de convertir la date en objet Temporal.PlainDate.
      try {

        // Convertit la valeur reçue en chaîne, puis en date Temporal.
        // Exemple : "2026-12-15" devient Temporal.PlainDate.
        data['date_session'] = Temporal.PlainDate.from(
          String(data['date_session']),
        );

      } catch {

        // Retourne une erreur HTTP 400 si le format de date est invalide.
        throw new BadRequestException(
          'Date de session invalide. Format attendu : AAAA-MM-JJ.',
        );
      }
    }


    /*
     * --------------------------------------------------------
     * 2. CONVERSION DE L'HEURE DE DÉBUT
     * --------------------------------------------------------
     */

    // Vérifie si React envoie l'heure de début en camelCase.
    // Exemple : heureDebut.
    if (
      'heureDebut' in data &&
      !('heure_debut' in data)
    ) {

      // Transforme le nom du champ en snake_case.
      data['heure_debut'] = data['heureDebut'];
    }

    // Supprime l'ancienne propriété camelCase.
    delete data['heureDebut'];

    // Vérifie si une heure de début est présente.
    if (
      data['heure_debut'] !== undefined &&
      data['heure_debut'] !== null
    ) {

      // Essaie de convertir l'heure en objet Temporal.PlainTime.
      try {

        // Convertit par exemple "08:30" en Temporal.PlainTime.
        data['heure_debut'] = Temporal.PlainTime.from(
          String(data['heure_debut']),
        );

      } catch {

        // Retourne une erreur HTTP 400 si l'heure est invalide.
        throw new BadRequestException(
          'Heure de début invalide. Format attendu : HH:MM.',
        );
      }
    }


    /*
     * --------------------------------------------------------
     * 3. CONVERSION DE L'HEURE DE FIN
     * --------------------------------------------------------
     */

    // Vérifie si React envoie l'heure de fin en camelCase.
    // Exemple : heureFin.
    if (
      'heureFin' in data &&
      !('heure_fin' in data)
    ) {

      // Transforme le nom du champ en snake_case.
      data['heure_fin'] = data['heureFin'];
    }

    // Supprime l'ancienne propriété camelCase.
    delete data['heureFin'];

    // Vérifie si une heure de fin est présente.
    if (
      data['heure_fin'] !== undefined &&
      data['heure_fin'] !== null
    ) {

      // Essaie de convertir l'heure en objet Temporal.PlainTime.
      try {

        // Convertit par exemple "16:00" en Temporal.PlainTime.
        data['heure_fin'] = Temporal.PlainTime.from(
          String(data['heure_fin']),
        );

      } catch {

        // Retourne une erreur HTTP 400 si l'heure est invalide.
        throw new BadRequestException(
          'Heure de fin invalide. Format attendu : HH:MM.',
        );
      }
    }

  }


  /*
   * ============================================================
   * 1. AFFICHER TOUTES LES SESSIONS
   * ============================================================
   */

  // Déclare la route HTTP GET /sessions.
  // Cette route permet de récupérer toutes les sessions.
  @Get()

  // Méthode exécutée lors d'une requête GET /sessions.
  async findAll() {

    // Interroge le modèle Sessions de Prisma.
    // La méthode all() retourne tous les enregistrements.
    return this.prisma.client.orm.public.Sessions.all();
  }


  /*
   * ============================================================
   * 2. AFFICHER UNE SESSION PAR SON IDENTIFIANT
   * ============================================================
   */

  // Déclare la route GET /sessions/:id.
  // Exemple : GET /sessions/2.
  @Get(':id')

  // Méthode permettant de récupérer une session précise.
  async findOne(

    // Récupère l'identifiant transmis dans l'URL.
    @Param('id') id: string,

  ) {

    // Convertit l'identifiant reçu sous forme de chaîne en nombre.
    const idSession = Number(id);

    // Vérifie que l'identifiant est un entier strictement positif.
    if (!Number.isInteger(idSession) || idSession <= 0) {

      // Retourne une erreur HTTP 400 si l'identifiant est invalide.
      throw new BadRequestException(
        'Identifiant de session invalide.',
      );
    }

    // Recherche la session correspondant à cet identifiant.
    const sessions = await this.prisma.client.orm.public.Sessions

      // Applique le critère de recherche sur idSession.
      .where({
        idSession,
      })

      // Exécute la recherche et récupère les résultats.
      .all();

    // Retourne la première session trouvée.
    // Si aucune session n'existe, retourne null.
    return sessions[0] ?? null;
  }


  /*
   * ============================================================
   * 3. AJOUTER UNE NOUVELLE SESSION
   * ============================================================
   */

  // Déclare la route HTTP POST /sessions.
  @Post()

  // Méthode permettant de créer une nouvelle session.
  async create(

    // Récupère les informations envoyées par React.
    @Body()

    // Utilise le type de données attendu par la méthode create()
    // du modèle Sessions de Prisma 8.
    data: Parameters<

      // Identifie la méthode create() du modèle Sessions.
      typeof this.prisma.client.orm.public.Sessions.create

    // Récupère le type du premier paramètre de cette méthode.
    >[0],

  ) {

    // Convertit temporairement les données en objet modifiable
    // afin de préparer les dates et les heures.
    const mutableData = data as unknown as Record<string, unknown>;

    // Convertit les dates et les heures reçues de React.
    // Cette conversion doit être effectuée avant l'envoi à Prisma.
    this.convertTemporalFields(mutableData);

    // Demande à Prisma de créer la nouvelle session.
    // Les dates et les heures sont maintenant au bon format.
    return this.prisma.client.orm.public.Sessions.create(data);
  }


  /*
   * ============================================================
   * 4. MODIFIER UNE SESSION EXISTANTE
   * ============================================================
   */

  // Déclare la route HTTP PUT /sessions/:id.
  // Exemple : PUT /sessions/2.
  @Put(':id')

  // Méthode permettant de modifier une session.
  async update(

    // Récupère l'identifiant de la session dans l'URL.
    @Param('id') id: string,

    // Récupère les nouvelles informations envoyées par React.
    @Body() data: Record<string, unknown>,

  ) {

    // Convertit l'identifiant reçu en nombre entier.
    const idSession = Number(id);

    // Vérifie la validité de l'identifiant.
    if (!Number.isInteger(idSession) || idSession <= 0) {

      // Retourne une erreur HTTP 400 si l'identifiant est incorrect.
      throw new BadRequestException(
        'Identifiant de session invalide.',
      );
    }

    // Convertit les dates et les heures si elles sont présentes.
    // Les champs partiels sont ainsi acceptés lors d'une modification.
    this.convertTemporalFields(data);

    // Recherche la session par son identifiant.
    return this.prisma.client.orm.public.Sessions

      // Applique le critère de recherche sur idSession.
      .where({
        idSession,
      })

      // Met à jour la session avec les nouvelles données.
      .update(data);
  }


  /*
   * ============================================================
   * 5. SUPPRIMER UNE SESSION
   * ============================================================
   */

  // Déclare la route HTTP DELETE /sessions/:id.
  // Exemple : DELETE /sessions/2.
  @Delete(':id')

  // Méthode permettant de supprimer une session existante.
  async remove(

    // Récupère l'identifiant de la session dans l'URL.
    @Param('id') id: string,

  ) {

    // Convertit l'identifiant reçu en nombre entier.
    const idSession = Number(id);

    // Vérifie que l'identifiant est valide.
    if (!Number.isInteger(idSession) || idSession <= 0) {

      // Retourne une erreur HTTP 400 si l'identifiant est incorrect.
      throw new BadRequestException(
        'Identifiant de session invalide.',
      );
    }

    // Recherche la session correspondant à l'identifiant.
    return this.prisma.client.orm.public.Sessions

      // Sélectionne la session à supprimer.
      .where({
        idSession,
      })

      // Supprime la session dans PostgreSQL.
      .delete();
  }

}
