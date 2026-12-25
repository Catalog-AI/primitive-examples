import { parseTrace, replay } from "../replay.mjs";
import { demoTrace } from "../scenarios.mjs";

const SLOT_LIMIT = 64;
const DEADLINE_LIMIT_MS = 86_400_000;
const VISIBLE_JOBS = 10;

const byId = (id) => document.getElementById(id);
const [slotsInput, secondsInput, timingsInput] = ['slots', 'seconds', 'timings'].map(byId);
const [minusButton, plusButton, fitButton] = ['minus', 'plus', 'fit'].map(byId);

const pending = 'Your timings changed. Click Replay timings to update the chart.';
let activeRows = null; // null until a trace is applied successfully
let usingCustom = false;
let cachedFit = null; // first fit for activeRows at one deadline
let suggestedSlots = null;

const formatSeconds = (ms) => `${ms / 1000} s`;
const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;
const showMessage = (id, text) => Object.assign(byId(id), { textContent: text, hidden: text === '' });

function make(tag, className, textContent, ...children) {
  const node = Object.assign(document.createElement(tag), { className, textContent });
  node.append(...children);
  return node;
}

// Both readers return NaN for invalid text.
function readSlots() {
  return /^([1-9]|[1-5]\d|6[0-4])$/.test(slotsInput.value) ? Number(slotsInput.value) : NaN;
}

function readDeadlineMs() {
  const [, whole, fraction = ''] = /^(0|[1-9]\d{0,4})(?:\.(\d{1,3}))?$/.exec(secondsInput.value) ?? [];
  const ms = Number(whole) * 1000 + Number(fraction.padEnd(3, '0'));
  return ms >= 1 && ms <= DEADLINE_LIMIT_MS ? ms : NaN;
}

function searchFit(deadlineMs) {
  const tooLong = activeRows.findIndex(([, runMs]) => runMs > deadlineMs);
  const last = tooLong === -1 ? Math.min(SLOT_LIMIT, activeRows.length) : 0;
  for (let slots = 1; slots <= last; slots++) {
    if (replay(activeRows, { slots, deadlineMs }).late === 0) return { deadlineMs, tooLong, first: slots };
  }
  return { deadlineMs, tooLong, first: null };
}

function showFit(note, suggestion) {
  suggestedSlots = suggestion;
  fitButton.hidden = suggestion === null;
  fitButton.textContent = suggestion === null ? '' : `Try ${plural(suggestion, 'slot')}`;
  byId('fit-note').textContent = note;
}

function renderFit(slots, deadlineMs) {
  if (cachedFit?.deadlineMs !== deadlineMs) cachedFit = searchFit(deadlineMs);
  const { tooLong, first } = cachedFit;
  let note = '';
  if (tooLong !== -1) note = `Job ${tooLong + 1} runs for ${formatSeconds(activeRows[tooLong][1])}, which is over the deadline even with no wait. Adding slots cannot fix that.`;
  else if (first === null) note = `No slot count from 1 to ${SLOT_LIMIT} meets every deadline.`;
  else if (first === slots) note = first === 1 ? 'One slot is enough.' : 'Fewer slots would miss a deadline.';
  else if (first < slots) note = `${plural(first, 'slot')} already ${first === 1 ? 'meets' : 'meet'} every deadline.`;
  else note = `Every job meets the deadline with ${plural(first, 'slot')}.`;
  showFit(note, first === slots ? null : first);
}

function makeRow(index, job, deadlineMs, axisMs) {
  const [arrivalMs, runMs] = activeRows[index];
  const late = job.totalMs > deadlineMs;
  const heading = make('th', '', `${index + 1} `, make('small', '', `+${formatSeconds(arrivalMs)}`));
  heading.scope = 'row';
  const parts = [['wait', 'width', job.waitMs], ['run', 'width', runMs], ['target', 'left', deadlineMs]];
  const track = make('div', 'track', '', ...parts.map(([name, property, ms]) => {
    const span = make('span', name, '');
    span.style[property] = `${(ms / axisMs) * 100}%`;
    return span;
  }));
  track.setAttribute('role', 'img');
  track.setAttribute('aria-label', `Wait ${formatSeconds(job.waitMs)}, run ${formatSeconds(runMs)}, target ${formatSeconds(deadlineMs)}`);
  const total = make('td', '', formatSeconds(job.totalMs));
  if (late) total.append(' ', make('small', '', `${formatSeconds(job.totalMs - deadlineMs)} late`));
  return make('tr', late ? 'late' : '', '', heading, make('td', '', '', track), total);
}

function renderResults(slots, deadlineMs) {
  const { count, late, maxTotalMs, schedule } = replay(activeRows, { slots, deadlineMs });
  const worst = schedule.findIndex((job) => job.totalMs === maxTotalMs);
  const ties = schedule.filter((job) => job.totalMs === maxTotalMs).length - 1;
  const onTime = count === 1 ? '1 of 1 on time' : `All ${count} on time`;
  byId('verdict').textContent = late ? `${late} of ${count} late` : onTime;
  const tied = ties ? `, tied with ${plural(ties, 'other job')}` : '';
  const outcome = late ? `missed the deadline by ${formatSeconds(maxTotalMs - deadlineMs)}` : 'met the deadline';
  byId('explain').textContent = `Job ${worst + 1} took ${formatSeconds(maxTotalMs)}${tied}. It waited ${formatSeconds(schedule[worst].waitMs)}, ran for ${formatSeconds(activeRows[worst][1])} and ${outcome}.`;
  const shown = Array.from({ length: Math.min(count, VISIBLE_JOBS) }, (_, index) => index);
  const addWorst = worst >= VISIBLE_JOBS;
  if (addWorst) shown[VISIBLE_JOBS - 1] = worst;
  const extra = addWorst ? `, plus job ${worst + 1}, which had the longest total time` : '';
  const excerpt = `Showing the first ${addWorst ? VISIBLE_JOBS - 1 : VISIBLE_JOBS} of ${count} jobs${extra}.`;
  byId('excerpt').textContent = count > VISIBLE_JOBS ? excerpt : '';
  const axisMs = Math.max(deadlineMs, maxTotalMs) * 1.03;
  byId('schedule').replaceChildren(...shown.map((index) => makeRow(index, schedule[index], deadlineMs, axisMs)));
  renderFit(slots, deadlineMs);
}

function refresh() {
  const slots = readSlots();
  const deadlineMs = readDeadlineMs();
  const problems = [];
  if (!slots) problems.push(`Enter a whole number of slots from 1 to ${SLOT_LIMIT}.`);
  if (!deadlineMs) problems.push('Enter a deadline from 0.001 to 86400 seconds, with up to 3 decimal places.');
  showMessage('error', problems.join(' '));
  slotsInput.setAttribute('aria-invalid', String(!slots));
  secondsInput.setAttribute('aria-invalid', String(!deadlineMs));
  minusButton.disabled = !(slots > 1);
  plusButton.disabled = !(slots < SLOT_LIMIT);
  const ready = activeRows !== null && problems.length === 0;
  if (ready) renderResults(slots, deadlineMs);
  else showFit('', null);
  byId('results').hidden = !ready;
  const sample = ready && !usingCustom;
  byId('agent').hidden = !sample;
  // Once each job can start immediately, more slots cannot improve the example.
  byId('agent-prompt').textContent = sample
    ? `Call compare_worker_counts with source "example", deadlineMs ${deadlineMs} and maxWorkers ${Math.max(slots, activeRows.length)}. Leave out jobs. How many reports miss the deadline with ${plural(slots, 'worker')}? What’s the smallest count that finishes all six on time, if one exists?`
    : '';
}

function setTrace(rows, custom, message = '') {
  activeRows = rows;
  usingCustom = custom;
  cachedFit = null;
  byId('data-name').textContent = custom ? 'Your timings' : 'Six example reports';
  timingsInput.setAttribute('aria-invalid', String(custom && !rows && message !== pending));
  byId('intro').hidden = custom;
  showMessage('trace-error', message);
  refresh();
}

function useSample() {
  slotsInput.value = '2';
  secondsInput.value = '60';
  setTrace(parseTrace(demoTrace), false);
}

function useCustom() {
  let rows = null;
  let message = '';
  try {
    rows = parseTrace(timingsInput.value);
  } catch (error) {
    // Parser messages name the line and rule but never repeat the input.
    const match = /^line (\d+): (.+)$/.exec(error.message);
    const reason = match ? `On line ${match[1]}, ${match[2]}` : `The ${error.message}`;
    message = `${reason}. Give each job one line with its arrival and run time in milliseconds, such as 0,45000.`;
  }
  setTrace(rows, true, message);
  if (rows && !byId('results').hidden) byId('verdict').focus();
}

function chooseSlots(slots) {
  if (!(slots >= 1 && slots <= SLOT_LIMIT)) return;
  slotsInput.value = String(slots);
  refresh();
}

slotsInput.addEventListener('input', refresh);
secondsInput.addEventListener('input', refresh);
minusButton.addEventListener('click', () => chooseSlots(readSlots() - 1));
plusButton.addEventListener('click', () => chooseSlots(readSlots() + 1));
fitButton.addEventListener('click', () => {
  chooseSlots(suggestedSlots);
  byId('verdict').focus();
});
byId('use-sample').addEventListener('click', useSample);
byId('use-custom').addEventListener('click', useCustom);
timingsInput.addEventListener('input', () => usingCustom && setTrace(null, true, pending));

useSample();
byId('interactive').hidden = false;
