import { Injectable, NotFoundException, PipeTransform } from '@nestjs/common';
import { isUuid } from '../util/uuid.js';

/** Un id con formato inválido responde 404, igual que uno que no existe: no da pistas. */
@Injectable()
export class UuidParam implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!isUuid(value)) throw new NotFoundException({ error: 'NOT_FOUND', message: 'No existe' });
    return value.toLowerCase();
  }
}
