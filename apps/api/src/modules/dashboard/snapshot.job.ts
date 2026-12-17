import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ENV, type Env } from '../../config/env.js';
import { DbService } from '../../database/db.service.js';

/**
 * Guarda el saldo de cierre de cada día para el gráfico de 30 días.
 * Corre a las 23:59 de Lima y, al arrancar, rellena los días que falten
 * (por ejemplo, si el servidor estuvo apagado).
 */
@Injectable()
export class SnapshotJob implements OnApplicationBootstrap {
  private readonly logger = new Logger('SnapshotJob');

  constructor(
    private readonly db: DbService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async onApplicationBootstrap() {
    if (this.env.NODE_ENV === 'test') return;
    try {
      const missing = await this.db.one<{ missing: number }>(
        `SELECT count(*)::int AS missing
           FROM generate_series((now() AT TIME ZONE $1)::date - 30, (now() AT TIME ZONE $1)::date - 1, interval '1 day') d
          WHERE NOT EXISTS (SELECT 1 FROM stock_daily_snapshots s WHERE s.snapshot_date = d::date)
            AND EXISTS (SELECT 1 FROM stock_movements m WHERE m.occurred_at < (d::date + 1) AT TIME ZONE $1)`,
        [this.env.TZ_BUSINESS],
      );
      if (missing && missing.missing > 0) {
        await this.db.query('SELECT fn_backfill_snapshots(30)');
        this.logger.log(`Se completaron ${missing.missing} días de saldo de cierre`);
      }
    } catch (err) {
      this.logger.error(`No se pudo completar el saldo de cierre: ${(err as Error).message}`);
    }
  }

  @Cron('59 23 * * *', { timeZone: 'America/Lima', name: 'daily-snapshot' })
  async takeDaily() {
    await this.db.query(`SELECT fn_take_daily_snapshot((now() AT TIME ZONE $1)::date)`, [this.env.TZ_BUSINESS]);
    this.logger.log('Saldo de cierre del día guardado');
  }
}
