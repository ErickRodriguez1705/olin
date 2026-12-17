import { HttpErrorResponse } from '@angular/common/http';

/** Formato único de error del backend: { statusCode, error, message, requestId, issues? } */
export interface ApiError {
  statusCode: number;
  error: string;
  message: string;
  requestId?: string;
  issues?: { path: string; message: string }[];
}

export function toApiError(err: unknown): ApiError {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) {
      return { statusCode: 0, error: 'NETWORK', message: 'No hay conexión con el servidor' };
    }
    const body = err.error as Partial<ApiError> | null;
    if (body && typeof body === 'object' && typeof body.message === 'string') {
      return { statusCode: err.status, error: body.error ?? 'HTTP_ERROR', message: body.message, requestId: body.requestId, issues: body.issues };
    }
    return { statusCode: err.status, error: 'HTTP_ERROR', message: 'Ocurrió un error inesperado' };
  }
  return { statusCode: 0, error: 'UNKNOWN', message: 'Ocurrió un error inesperado' };
}
