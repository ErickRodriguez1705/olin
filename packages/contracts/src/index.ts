import * as z from 'zod';
import es from 'zod/v4/locales/es.js';

// Mensajes de validación en español, iguales en frontend y backend.
// Se importa solo el idioma español para no cargar todos los idiomas en el navegador.
z.config(es());

export * from './roles.js';
export * from './auth.schema.js';
export * from './dashboard.schema.js';
export * from './common.schema.js';
export * from './movements.schema.js';
export * from './products.schema.js';
export * from './alerts.schema.js';
export * from './reports.schema.js';
export * from './users.schema.js';
