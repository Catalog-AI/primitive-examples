import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ForecastPanel } from './forecast-panel';

const path = '/api/forecasts/r1';
const complete = {
  status: 'succeeded',
  result: { trials: 1_000_000, stockouts: 64236, totalShortfall: 946868 },
};

async function scenario(canSubmit: boolean) {
  TestBed.configureTestingModule({
    imports: [ForecastPanel],
    providers: [provideHttpClient(), provideHttpClientTesting()],
  });
  const fixture = TestBed.createComponent(ForecastPanel);
  const http = TestBed.inject(HttpTestingController);
  const el: HTMLElement = fixture.nativeElement;
  function session(value: { canSubmit: boolean } | null) {
    fixture.componentRef.setInput('session', value);
    fixture.detectChanges();
  }
  session({ canSubmit });
  await fixture.whenStable();
  fixture.detectChanges();
  http.expectNone(path);
  function buttons() {
    return Array.from(el.querySelectorAll('button'));
  }
  function click(label: string) {
    const button = buttons().find((b) => b.textContent?.includes(label));
    expect(button).toBeDefined();
    button!.click();
    fixture.detectChanges();
  }
  function request(method: 'POST' | 'GET') {
    click(method === 'POST' ? 'Submit' : 'Check');
    const item = http.expectOne({ method, url: path });
    expect(item.request.body).toBeNull();
    expect(item.request.transferCache).toBe(false);
    expect(item.request.cache).toBe('no-store');
    expect(item.request.timeout).toBe(10_000);
    return item;
  }
  return { el, fixture, http, session, buttons, request };
}

it('checks after a lost reply, then clears the result on sign-out', async () => {
  const { el, fixture, http, session, buttons, request } = await scenario(true);
  const post = request('POST');
  expect(buttons().every((b) => b.disabled)).toBe(true);
  post.error(new ProgressEvent('error'));
  fixture.detectChanges();
  expect(buttons().length).toBe(1);
  request('GET').flush({ status: 'pending' }, { status: 202, statusText: 'Accepted' });
  fixture.detectChanges();
  expect(el.textContent).toContain('Saved');
  expect(el.textContent).not.toContain('64,236');
  request('GET').flush(complete);
  fixture.detectChanges();
  expect(el.textContent).toContain('64,236');
  expect(el.textContent).toContain('946,868');
  expect(buttons().length).toBe(0);
  session(null);
  expect(el.textContent).not.toContain('64,236');
  expect(el.textContent).not.toContain('946,868');
  expect(buttons().length).toBe(0);
  http.verify();
});

it('cancels on an account change and on destroy', async () => {
  const { fixture, http, session, request, buttons } = await scenario(false);
  expect(buttons().length).toBe(1);
  const before = request('GET');
  session({ canSubmit: false });
  expect(before.cancelled).toBe(true);
  const next = request('GET');
  fixture.destroy();
  expect(next.cancelled).toBe(true);
  http.verify();
});

for (const status of [404, 409, 422, 503])
  it('does not resubmit after ' + status, async () => {
    const { fixture, http, request, buttons, el } = await scenario(true);
    request('GET').flush(null, { status, statusText: 'No result' });
    fixture.detectChanges();
    expect(el.textContent).not.toContain('Submit');
    expect(el.textContent).not.toContain('complete');
    expect(buttons().length).toBe(status === 503 ? 1 : 0);
    http.verify();
  });

for (const result of [
  null,
  {},
  { ...complete.result, stockouts: 1.5 },
  { ...complete.result, trials: 100 },
  { ...complete.result, stockouts: 1, totalShortfall: 601 },
  { ...complete.result, stockouts: 0 },
  { ...complete.result, totalShortfall: 100 },
  { ...complete.result, stockouts: '3000' },
]) {
  it('keeps invalid results out of the view ' + JSON.stringify(result), async () => {
    const { fixture, request, http, buttons, el } = await scenario(false);
    request('GET').flush({ status: 'succeeded', result });
    fixture.detectChanges();
    expect(el.querySelector('dl')).toBeNull();
    expect(el.textContent).not.toContain('complete');
    expect(buttons().length).toBe(1);
    http.verify();
  });
}
