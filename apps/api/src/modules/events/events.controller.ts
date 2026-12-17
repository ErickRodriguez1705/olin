import { Controller, MessageEvent, Sse } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { interval, map, merge, Observable, takeUntil, timer } from 'rxjs';
import { Can } from '../../common/decorators/can.decorator.js';
import { EventsService } from './events.service.js';

const HEARTBEAT_MS = 25_000;
// El navegador reconecta solo; al reconectar se vuelve a validar la sesión.
const MAX_STREAM_MS = 10 * 60_000;

@Controller('events')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  /** Canal SSE: avisa cuando cambia el stock o una alerta, para refrescar sin sondear. */
  @Can('dashboard.view')
  @SkipThrottle()
  @Sse()
  stream(): Observable<MessageEvent> {
    const data$ = this.events.events$.pipe(map((e) => ({ type: 'stock', data: e }) as MessageEvent));
    const ping$ = interval(HEARTBEAT_MS).pipe(map(() => ({ type: 'ping', data: {} }) as MessageEvent));
    return merge(data$, ping$).pipe(takeUntil(timer(MAX_STREAM_MS)));
  }
}
