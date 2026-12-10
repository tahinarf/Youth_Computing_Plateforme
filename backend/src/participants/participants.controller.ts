
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
} from '@nestjs/common';

import { Temporal } from '@js-temporal/polyfill';
import { PrismaService } from '../prisma/prisma.service.js';

@Controller('participants')
export class ParticipantsController {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  // ---------------------------------------------------------
  // Conversion de la date de naissance.
  // Accepte dateNaissance et date_naissance.
  // ---------------------------------------------------------
  private convertDateNaissance(
    data: Record<string, unknown>,
  ): void {
    const dateKeys = ['dateNaissance', 'date_naissance'];

    for (const key of dateKeys) {
      if (
        Object.prototype.hasOwnProperty.call(data, key) &&
        data[key] !== null &&
        data[key] !== undefined &&
        data[key] !== ''
      ) {
        try {
          data[key] = Temporal.PlainDate.from(
            String(data[key]),
          );
        } catch {
          throw new BadRequestException(
            'Date de naissance invalide. Format attendu : AAAA-MM-JJ.',
          );
        }
      }
    }
  }

  // ---------------------------------------------------------
  // GET /participants
  // Récupérer tous les participants.
  // ---------------------------------------------------------
  @Get()
  async findAll() {
    return this.prisma.client.orm.public.Participant.all();
  }

  // ---------------------------------------------------------
  // GET /participants/:id
  // Récupérer un participant par son identifiant.
  // ---------------------------------------------------------
  @Get(':id')
  async findOne(
    @Param('id') id: string,
  ) {
    const idParticipant = Number(id);

    if (!Number.isInteger(idParticipant) || idParticipant <= 0) {
      throw new BadRequestException(
        'Identifiant du participant invalide.',
      );
    }

    const participants = await this.prisma.client.orm.public.Participant
      .where({
        idParticipant,
      })
      .all();

    return participants[0] ?? null;
  }

  // ---------------------------------------------------------
  // POST /participants
  // Ajouter un nouveau participant.
  // ---------------------------------------------------------
  @Post()
  async create(
    @Body()
    data: Parameters<
      typeof this.prisma.client.orm.public.Participant.create
    >[0],
  ) {
    // Préparer les données pour la conversion.
    const mutableData = data as unknown as Record<string, unknown>;

    // Convertir la date de naissance en Temporal.PlainDate.
    this.convertDateNaissance(mutableData);

    // Créer le participant dans PostgreSQL.
    return this.prisma.client.orm.public.Participant.create(data);
  }

  // ---------------------------------------------------------
  // PUT /participants/:id
  // Modifier un participant existant.
  // ---------------------------------------------------------
  @Put(':id')
  async update(
    @Param('id') id: string,
    @Body() data: Record<string, unknown>,
  ) {
    const idParticipant = Number(id);

    if (!Number.isInteger(idParticipant) || idParticipant <= 0) {
      throw new BadRequestException(
        'Identifiant du participant invalide.',
      );
    }

    // Convertir la date si elle est présente.
    this.convertDateNaissance(data);

    // Modifier le participant dans PostgreSQL.
    return this.prisma.client.orm.public.Participant
      .where({
        idParticipant,
      })
      .update(data);
  }

  // ---------------------------------------------------------
  // DELETE /participants/:id
  // Supprimer un participant.
  // ---------------------------------------------------------
  @Delete(':id')
  async remove(
    @Param('id') id: string,
  ) {
    const idParticipant = Number(id);

    if (!Number.isInteger(idParticipant) || idParticipant <= 0) {
      throw new BadRequestException(
        'Identifiant du participant invalide.',
      );
    }

    return this.prisma.client.orm.public.Participant
      .where({
        idParticipant,
      })
      .delete();
  }
}
