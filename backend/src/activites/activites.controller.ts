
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

@Controller('activites')
export class ActivitesController {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  // Convertit les dates et les heures, en camelCase ou snake_case.
  private convertTemporalFields(data: Record<string, unknown>): void {
    // Champs de date.
    const dateFields = ['dateDebut', 'date_debut', 'dateFin', 'date_fin'];

    for (const key of dateFields) {
      if (
        Object.prototype.hasOwnProperty.call(data, key) &&
        data[key] !== null &&
        data[key] !== undefined &&
        data[key] !== ''
      ) {
        try {
          data[key] = Temporal.PlainDate.from(String(data[key]));
        } catch {
          throw new BadRequestException(
            `La date du champ ${key} est invalide. Format attendu : AAAA-MM-JJ.`,
          );
        }
      }
    }

    // Champs d'heure.
    const timeFields = ['heureDebut', 'heure_debut', 'heureFin', 'heure_fin'];

    for (const key of timeFields) {
      if (
        Object.prototype.hasOwnProperty.call(data, key) &&
        data[key] !== null &&
        data[key] !== undefined &&
        data[key] !== ''
      ) {
        try {
          data[key] = Temporal.PlainTime.from(String(data[key]));
        } catch {
          throw new BadRequestException(
            `L'heure du champ ${key} est invalide. Format attendu : HH:MM.`,
          );
        }
      }
    }
  }

  // GET /activites : liste de toutes les activités.
  @Get()
  async findAll() {
    return this.prisma.client.orm.public.Activite.all();
  }

  // GET /activites/:id : détail d'une activité.
  @Get(':id')
  async findOne(@Param('id') id: string) {
    const idActivite = Number(id);

    if (!Number.isInteger(idActivite) || idActivite <= 0) {
      throw new BadRequestException('Identifiant d’activité invalide.');
    }

    const activites = await this.prisma.client.orm.public.Activite
      .where({ idActivite })
      .all();

    return activites[0] ?? null;
  }

  // POST /activites : création d'une activité.
  @Post()
  async create(
    @Body()
    data: Parameters<
      typeof this.prisma.client.orm.public.Activite.create
    >[0],
  ) {
    const mutableData = data as unknown as Record<string, unknown>;

    // Conversion avant transmission à Prisma.
    this.convertTemporalFields(mutableData);

    return this.prisma.client.orm.public.Activite.create(data);
  }

  // PUT /activites/:id : modification d'une activité.
  @Put(':id')
  async update(
    @Param('id') id: string,
    @Body() data: Record<string, unknown>,
  ) {
    const idActivite = Number(id);

    if (!Number.isInteger(idActivite) || idActivite <= 0) {
      throw new BadRequestException('Identifiant d’activité invalide.');
    }

    // Conversion des dates et des heures avant la modification.
    this.convertTemporalFields(data);

    return this.prisma.client.orm.public.Activite
      .where({ idActivite })
      .update(data);
  }

  // DELETE /activites/:id : suppression d'une activité.
  @Delete(':id')
  async remove(@Param('id') id: string) {
    const idActivite = Number(id);

    if (!Number.isInteger(idActivite) || idActivite <= 0) {
      throw new BadRequestException('Identifiant d’activité invalide.');
    }

    return this.prisma.client.orm.public.Activite
      .where({ idActivite })
      .delete();
  }
}
