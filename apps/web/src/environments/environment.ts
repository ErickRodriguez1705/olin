import type { HttpInterceptorFn } from '@angular/common/http';
import type { RouterFeatures } from '@angular/router';

/** Build normal: habla con la API real a través de /api. */
export const extraInterceptors: HttpInterceptorFn[] = [];
export const extraRouterFeatures: RouterFeatures[] = [];
/** Eventos en vivo por SSE (/api/events). La demo no tiene servidor y usa solo recargas periódicas. */
export const liveEventsEnabled = true;
export const isDemo = false;
