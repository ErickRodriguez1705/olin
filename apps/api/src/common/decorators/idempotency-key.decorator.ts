import { createParamDecorator, ExecutionContext, UnprocessableEntityException } from '@nestjs/common';
import type { Request } from 'express';
import { isUuid } from '../util/uuid.js';

/** Encabezado Idempotency-Key opcional; si viene, debe ser un UUID. */
export const IdempotencyKey = createParamDecorator((_: unknown, ctx: ExecutionContext): string | null => {
  const value = ctx.switchToHttp().getRequest<Request>().header('idempotency-key');
  if (value === undefined || value === '') return null;
  if (!isUuid(value)) {
    throw new UnprocessableEntityException({ error: 'VALIDATION_FAILED', message: 'Idempotency-Key debe ser un UUID' });
  }
  return value.toLowerCase();
});
