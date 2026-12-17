import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router, Routes, withComponentInputBinding } from '@angular/router';
import type { SessionUser } from '@ik/contracts';
import { AuthStore } from '../app/core/auth/auth.store';
import { apiInterceptor } from '../app/core/http/api.interceptor';

export const ADMIN: SessionUser = { id: '00000000-0000-4000-8000-000000000001', email: 'admin@inventario.local', fullName: 'Ana Torres', role: 'ADMIN' };
export const OPERATOR: SessionUser = { ...ADMIN, id: '00000000-0000-4000-8000-000000000002', fullName: 'Luis Rojas', role: 'OPERATOR' };
export const AUDITOR: SessionUser = { ...ADMIN, id: '00000000-0000-4000-8000-000000000003', fullName: 'Rosa Vega', role: 'AUDITOR' };

/** Monta una página con HttpTestingController y un usuario ya en sesión. */
export async function mount<T>(cmp: Type<T>, opts: { user?: SessionUser; url?: string; routes?: Routes; inputs?: Record<string, unknown> } = {}) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([{ path: '**', component: cmp }, ...(opts.routes ?? [])], withComponentInputBinding()),
      provideHttpClient(withInterceptors([apiInterceptor])),
      provideHttpClientTesting(),
    ],
  });
  TestBed.inject(AuthStore).setUser(opts.user ?? ADMIN);
  const http = TestBed.inject(HttpTestingController);
  const router = TestBed.inject(Router);
  if (opts.url) await router.navigateByUrl(opts.url);
  const fixture = TestBed.createComponent(cmp);
  for (const [k, v] of Object.entries(opts.inputs ?? {})) fixture.componentRef.setInput(k, v);
  fixture.detectChanges();
  await settle(fixture);
  return { fixture, http, el: fixture.nativeElement as HTMLElement, cmp: fixture.componentInstance };
}

/** Deja correr efectos, recursos y promesas. No usa whenStable porque las peticiones abiertas cuentan como pendientes. */
export async function settle(fixture: ComponentFixture<unknown>, rounds = 4) {
  for (let i = 0; i < rounds; i++) {
    TestBed.tick();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
  }
}

export function type(el: HTMLElement, selector: string, value: string) {
  const input = el.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
  if (!input) throw new Error(`No existe ${selector}`);
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

export function click(el: HTMLElement, selector: string, text?: string) {
  const nodes = Array.from(el.querySelectorAll<HTMLElement>(selector));
  const node = text ? nodes.find((n) => n.textContent?.trim().includes(text)) : nodes[0];
  if (!node) throw new Error(`No existe ${selector}${text ? ' con texto ' + text : ''}`);
  node.click();
}

export function text(el: HTMLElement) {
  return (el.textContent ?? '').replace(/\s+/g, ' ');
}
