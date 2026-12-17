import type { HttpInterceptorFn } from '@angular/common/http';
import { withHashLocation, type RouterFeatures } from '@angular/router';
import { demoInterceptor } from './demo-api';

/** Build de demostración (ng build -c demo): sin backend, responde con datos de ejemplo. */
export const extraInterceptors: HttpInterceptorFn[] = [demoInterceptor];
export const extraRouterFeatures: RouterFeatures[] = [withHashLocation()];
export const liveEventsEnabled = false;
export const isDemo = true;
