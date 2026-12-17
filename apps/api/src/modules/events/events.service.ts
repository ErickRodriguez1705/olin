import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { StockEvent } from '@ik/contracts';
import pg from 'pg';
import { Subject } from 'rxjs';
import { ENV, type Env } from '../../config/env.js';
import { DbService } from '../../database/db.service.js';

const CHANNEL = 'stock_changed';

/**
 * Escucha NOTIFY stock_changed con una conexión dedicada y reparte los eventos a los navegadores (SSE).
 * Como el aviso sale de PostgreSQL, funciona igual con varias instancias de la API.
 */
@Injectable()
export class EventsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Events');
  private readonly subject = new Subject<StockEvent>();
  private client: pg.Client | null = null;
  private stopped = false;
  private retryMs = 1_000;

  readonly events$ = this.subject.asObservable();

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: DbService,
  ) {}

  async onModuleInit() {
    await this.connect();
  }

  async onModuleDestroy() {
    this.stopped = true;
    this.subject.complete();
    await this.client?.end().catch(() => undefined);
  }

  /** Publica un evento desde la API (por ejemplo, al reconocer una alerta). */
  async publish(event: StockEvent): Promise<void> {
    await this.db.pool.query('SELECT pg_notify($1, $2)', [CHANNEL, JSON.stringify(event)]);
  }

  private async connect() {
    if (this.stopped) return;
    const client = new pg.Client({ connectionString: this.env.DATABASE_URL, application_name: 'inventario-events' });
    client.on('notification', (msg) => {
      if (msg.channel !== CHANNEL || !msg.payload) return;
      try {
        const e = JSON.parse(msg.payload) as StockEvent;
        if (typeof e.productId === 'string') this.subject.next(e);
      } catch {
        /* aviso mal formado: se ignora */
      }
    });
    client.on('error', (err) => {
      this.logger.warn(`Conexión de eventos perdida: ${err.message}`);
      void client.end().catch(() => undefined);
      this.scheduleReconnect();
    });
    try {
      await client.connect();
      await client.query(`LISTEN ${CHANNEL}`);
      this.client = client;
      this.retryMs = 1_000;
    } catch (err) {
      this.logger.warn(`No se pudo escuchar eventos: ${(err as Error).message}`);
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.stopped) return;
    this.client = null;
    const wait = this.retryMs;
    this.retryMs = Math.min(this.retryMs * 2, 30_000);
    setTimeout(() => void this.connect(), wait).unref();
  }
}
