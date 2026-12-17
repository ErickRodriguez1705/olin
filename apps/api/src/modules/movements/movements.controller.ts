import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import {
  CreateMovementBatchSchema,
  CreateMovementSchema,
  ListLimitQuerySchema,
  MovementListQuerySchema,
  type CreateMovement,
  type CreateMovementBatch,
  type MovementDetail,
  type MovementListQuery,
  type MovementRow,
  type Page,
} from '@ik/contracts';
import type { Request } from 'express';
import { Can } from '../../common/decorators/can.decorator.js';
import { IdempotencyKey } from '../../common/decorators/idempotency-key.decorator.js';
import { UuidParam } from '../../common/pipes/uuid-param.pipe.js';
import { ZodPipe } from '../../common/pipes/zod.pipe.js';
import { MovementsService } from './movements.service.js';

@Controller('movements')
export class MovementsController {
  constructor(private readonly movements: MovementsService) {}

  /** Historial con filtros, del más nuevo al más antiguo, paginado por cursor. */
  @Can('movement.view')
  @Get()
  list(@Query(new ZodPipe(MovementListQuerySchema)) q: MovementListQuery): Promise<Page<MovementRow>> {
    return this.movements.list(q);
  }

  /** Últimos movimientos por fecha del hecho (widget del Dashboard). */
  @Can('movement.view')
  @Get('recent')
  recent(@Query(new ZodPipe(ListLimitQuerySchema)) q: { limit: number }): Promise<MovementRow[]> {
    return this.movements.recent(q.limit);
  }

  @Can('movement.view')
  @Get(':id')
  detail(@Param('id', UuidParam) id: string): Promise<MovementDetail> {
    return this.movements.detail(id);
  }

  @Can('movement.create')
  @Post()
  @HttpCode(201)
  create(
    @Body(new ZodPipe(CreateMovementSchema)) dto: CreateMovement,
    @IdempotencyKey() key: string | null,
    @Req() req: Request,
  ): Promise<MovementDetail> {
    return this.movements.create(dto, req, key);
  }

  /** Documento con varias líneas: se registran todas o ninguna. */
  @Can('movement.create')
  @Post('batch')
  @HttpCode(201)
  createBatch(
    @Body(new ZodPipe(CreateMovementBatchSchema)) dto: CreateMovementBatch,
    @IdempotencyKey() key: string | null,
    @Req() req: Request,
  ): Promise<{ items: MovementRow[] }> {
    return this.movements.createBatch(dto, req, key);
  }
}
