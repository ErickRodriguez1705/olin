import { Controller, Get, HttpException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/public.decorator.js';
import { DbService } from '../../database/db.service.js';

/** Para el healthcheck de Docker y del balanceador: responde 200 solo si la base contesta. */
@Controller('health')
export class HealthController {
  constructor(private readonly db: DbService) {}

  @Public()
  @SkipThrottle()
  @Get()
  async check() {
    try {
      await this.db.pool.query('SELECT 1');
      return { status: 'ok' };
    } catch {
      throw new HttpException({ error: 'DB_UNAVAILABLE', message: 'La base de datos no responde' }, 503);
    }
  }
}
