import { Module } from '@nestjs/common';
import { KardexController } from './kardex.controller.js';
import { MovementsController } from './movements.controller.js';
import { MovementsService } from './movements.service.js';

@Module({ controllers: [MovementsController, KardexController], providers: [MovementsService], exports: [MovementsService] })
export class MovementsModule {}
