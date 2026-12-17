import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { routes } from './app.routes';
import { apiInterceptor } from './core/http/api.interceptor';
import { extraInterceptors, extraRouterFeatures } from '../environments/environment';

// Angular 22 no usa zone.js por defecto: la detección de cambios va por signals.
export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withFetch(), withInterceptors([apiInterceptor, ...extraInterceptors])),
    provideRouter(routes, withComponentInputBinding(), ...extraRouterFeatures),
  ],
};
