import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';

interface PgError {
  code?: string;
  hint?: string;
  message?: string;
}

/** Respuesta de error con un único formato: { statusCode, error, message, requestId, issues? } */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Error');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: Record<string, unknown> = { error: 'INTERNAL', message: 'Ocurrió un error inesperado' };

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const r = exception.getResponse();
      body = typeof r === 'string' ? { error: 'HTTP_ERROR', message: r } : { error: 'HTTP_ERROR', ...(r as object) };
      delete body['statusCode'];
    } else if (isPgError(exception)) {
      const mapped = mapPgError(exception);
      status = mapped.status;
      body = mapped.body;
      if (status >= 500) this.logger.error(exception.message);
    } else {
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    }

    res.status(status).json({ statusCode: status, ...body, requestId: req.requestId });
  }
}

function isPgError(e: unknown): e is PgError {
  return typeof e === 'object' && e !== null && typeof (e as PgError).code === 'string' && (e as PgError).code!.length === 5;
}

/** Traduce los errores que lanza fn_register_movement y las restricciones del esquema. */
export function mapPgError(e: PgError): { status: number; body: Record<string, unknown> } {
  if (e.hint === 'INSUFFICIENT_STOCK') {
    return { status: 409, body: { error: 'INSUFFICIENT_STOCK', message: e.message } };
  }
  switch (e.code) {
    case '42501':
      return { status: 403, body: { error: 'FORBIDDEN', message: e.message } };
    case '23505':
      return { status: 409, body: { error: 'DUPLICATE', message: 'El registro ya existe' } };
    case '23503':
      return { status: 422, body: { error: 'INVALID_REFERENCE', message: e.message } };
    case '23514':
      return { status: 422, body: { error: 'RULE_VIOLATION', message: e.message } };
    case '23001':
      return { status: 409, body: { error: 'IMMUTABLE', message: e.message } };
    case 'P0002':
      return { status: 404, body: { error: 'NOT_FOUND', message: e.message } };
    default:
      return { status: 500, body: { error: 'INTERNAL', message: 'Ocurrió un error inesperado' } };
  }
}
