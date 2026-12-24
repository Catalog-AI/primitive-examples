import { DecimalPipe } from '@angular/common';
import { HttpClient, HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { afterNextRender, Component, inject, Input, signal } from '@angular/core';
import type { OnDestroy } from '@angular/core';
import type { Subscription } from 'rxjs';

const path = '/api/forecasts/r1';
type Access = { readonly canSubmit: boolean };
type Result = { stockouts: number; totalShortfall: number };
type View = { phase: 'new' | 'check' | 'busy' | 'stop'; message: string; result?: Result };

const hidden: View = { phase: 'stop', message: 'Sign in to check your forecast.' };
const unknown: View = {
  phase: 'check',
  message: 'No reply confirmed. Check the saved forecast before doing anything else.',
};

function readForecast(response: HttpResponse<unknown>): View {
  const body = response.body as { status?: string; result?: Result & { trials: number } } | null;
  if (response.status === 202 && body?.status === 'pending') {
    return { phase: 'check', message: 'Saved. Check again after the worker finishes.' };
  }
  if (
    response.status === 200 &&
    body?.status === 'succeeded' &&
    body.result?.trials === 1_000_000
  ) {
    const { stockouts, totalShortfall } = body.result;
    if (
      Number.isInteger(stockouts) &&
      stockouts >= 0 &&
      stockouts <= 1_000_000 &&
      Number.isInteger(totalShortfall) &&
      totalShortfall >= stockouts &&
      totalShortfall <= stockouts * 600
    ) {
      return {
        phase: 'stop',
        message: 'Forecast complete.',
        result: { stockouts, totalShortfall },
      };
    }
  }
  return unknown;
}

@Component({
  selector: 'app-forecast-panel',
  imports: [DecimalPipe],
  template: `
    <section aria-label="Stock forecast">
      <h2>Stock forecast</h2>
      <p>Plan r1 · 1,000,000 simulated months</p>
      <p role="status" #notice tabindex="-1">{{ view().message }}</p>
      @if (view().result; as result) {
        <dl>
          <dt>Months out of stock</dt>
          <dd>{{ result.stockouts | number }}</dd>
          <dt>Total units short</dt>
          <dd>{{ result.totalShortfall | number }}</dd>
        </dl>
      }
      @if (view().phase === 'new') {
        <button type="button" (click)="send('POST'); notice.focus()">Submit approved plan</button>
      }
      @if (view().phase !== 'stop') {
        <button
          type="button"
          [disabled]="view().phase === 'busy'"
          (click)="send('GET'); notice.focus()"
        >
          Check saved forecast
        </button>
      }
    </section>
  `,
})
export class ForecastPanel implements OnDestroy {
  private readonly http = inject(HttpClient);
  protected readonly view = signal<View>(hidden);
  private access: Access | null = null;
  private ready = false;
  private pending?: Subscription;

  // Pass a fresh object on account or permission changes. Never send it to the server.
  @Input({ required: true })
  set session(value: Access | null) {
    this.pending?.unsubscribe();
    this.access = value;
    if (this.ready) this.start();
  }

  constructor() {
    afterNextRender(() => {
      this.ready = true;
      this.start();
    });
  }

  ngOnDestroy() {
    this.pending?.unsubscribe();
  }

  private start() {
    if (!this.access) this.view.set(hidden);
    else if (this.access.canSubmit)
      this.view.set({
        phase: 'new',
        message: 'Submit only once for a new plan. After a lost reply, check instead.',
      });
    else this.view.set({ phase: 'check', message: 'Check the saved forecast for this plan.' });
  }

  protected send(method: 'GET' | 'POST') {
    const phase = this.view().phase;
    if (phase !== 'new' && !(phase === 'check' && method === 'GET')) return;
    this.view.set({ phase: 'busy', message: method === 'POST' ? 'Submitting…' : 'Checking…' });
    this.pending = this.http
      .request<unknown>(method, path, {
        observe: 'response',
        transferCache: false,
        cache: 'no-store',
        timeout: 10_000,
      })
      .subscribe({
        next: (response) => this.view.set(readForecast(response)),
        error: (error: unknown) => {
          const status = error instanceof HttpErrorResponse ? error.status : 0;
          if (status === 409)
            this.view.set({ phase: 'stop', message: 'Plan changed. Check the original revision.' });
          else if (status === 422)
            this.view.set({
              phase: 'stop',
              message: 'Check the stock value and approve a corrected revision.',
            });
          else if (status === 404)
            this.view.set({
              phase: 'stop',
              message: 'Check the signed-in account and plan access.',
            });
          else if (method === 'GET' && status === 503)
            this.view.set({
              phase: 'check',
              message: 'No receipt confirmed. Check the account and original queue.',
            });
          else this.view.set(unknown);
        },
      });
  }
}
