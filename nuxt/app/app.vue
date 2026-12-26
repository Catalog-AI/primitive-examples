<script setup>
const storageKey = "price-audit-id";
const id = ref("");
const state = ref("loading");
const busy = ref(false);
const message = ref("");

async function check() {
  const response = await fetch("/api/audits/" + encodeURIComponent(id.value));
  if (!response.ok) throw new Error("This session cannot read the audit.");
  const report = await response.json();
  state.value = report.status;
  if (report.status === "succeeded")
    message.value = `${report.compared} prices checked. ${report.changed} changed.`;
}

async function act(action) {
  if (busy.value) return;
  if (action === "start" && (state.value !== "ready" || id.value)) return;
  if (action === "recover" && (state.value !== "unconfirmed" || !id.value)) return;
  busy.value = true;
  try {
    if (action === "read") return await check();
    if (!id.value && !(await fetch("/api/session", { method: "POST" })).ok)
      throw new Error("Could not open a local session.");

    const response = await fetch("/api/audits", {
      method: "POST",
      headers: id.value ? { "x-audit-id": id.value } : {},
    });
    const receipt = await response.json();
    if (response.status === 409 && receipt.status === "reconcile") {
      state.value = "stopped";
      message.value = "The one-minute recovery window closed. Leave the original request in place.";
      return;
    }
    if (!receipt.id || (id.value && id.value !== receipt.id))
      throw new Error("Cannot confirm this audit for the current session.");
    id.value = receipt.id;
    sessionStorage.setItem(storageKey, id.value);
    if (response.status === 503 && receipt.status === "unconfirmed") {
      state.value = "unconfirmed";
    } else if (response.status === 202) {
      await check();
    } else {
      throw new Error("Recovery stopped. Check the original request before trying again.");
    }
  } catch (error) {
    state.value = "stopped";
    message.value = error?.name === "SecurityError" || error?.name === "QuotaExceededError"
      ? "The tab could not save the audit ID. Stop here and check the original session."
      : error.message;
  } finally {
    busy.value = false;
  }
}

onMounted(() => {
  try {
    id.value = sessionStorage.getItem(storageKey) || "";
  } catch {
    state.value = "stopped";
    message.value = "This demo needs session storage to recover the request after a refresh.";
    return;
  }
  if (id.value) act("read");
  else state.value = "ready";
});
</script>

<template>
  <main>
    <header>Price audit <span>Local demo</span></header>
    <h1>Check the sale feed</h1>
    <p>Compare two prices in a worker. The service will save your request and drop its first reply.</p>
    <table>
      <caption>Sample prices in USD</caption>
      <thead>
        <tr><th scope="col">Product</th><th scope="col">Catalog</th><th scope="col">Sale feed</th></tr>
      </thead>
      <tbody>
        <tr><th scope="row">Mug</th><td>$9.99</td><td>$8.99</td></tr>
        <tr><th scope="row">Bowl</th><td>$6.00</td><td>$6.00</td></tr>
      </tbody>
    </table>
    <div role="status" :aria-busy="busy">
      <template v-if="busy || state === 'loading'">Checking the request…</template>
      <template v-else-if="state === 'ready'">Keep this tab open. You’ll refresh it to recover the audit.</template>
      <template v-else-if="state === 'unconfirmed'">Reply lost. Refresh this tab to read the saved request. Within one minute, recover it with the same input and key.</template>
      <template v-else-if="state === 'queued' || state === 'running'">The worker has your request. Check again for the result.</template>
      <template v-else-if="state === 'succeeded' || state === 'stopped'">{{ message }}</template>
      <template v-else>Result unavailable. Keep the original request for review.</template>
    </div>
    <button v-if="state === 'ready'" :disabled="busy" @click="act('start')">Start price audit</button>
    <button v-else-if="state === 'unconfirmed'" :disabled="busy" @click="act('recover')">Recover this audit</button>
    <button v-else-if="state === 'queued' || state === 'running'" :disabled="busy" @click="act('read')">Check status</button>
    <footer>The worker runs on this computer. Stopping the demo clears its sample data.</footer>
  </main>
</template>

<style scoped>
:global(body) { margin: 0; background: #f7f6ef; }
main { max-width: 33rem; padding: clamp(1.2rem, 6vw, 4rem) 1.3rem; margin: auto; font: 1.05rem/1.5 system-ui; color: #19332e; }
header { display: flex; justify-content: space-between; border-top: 4px solid; padding-top: .7rem; font-weight: 650; }
header span, caption, footer { color: #485d55; font-size: .9rem; font-weight: 400; }
h1 { margin: 1.6rem 0 .7rem; font: 500 clamp(2.4rem, 8vw, 3.75rem)/1.07 Georgia, serif; letter-spacing: -.035em; }
p { margin: 0; }
table { width: 100%; margin: 2rem 0; border-collapse: collapse; font-variant-numeric: tabular-nums; }
caption { text-align: left; margin-bottom: .3rem; }
th, td { text-align: right; padding: .65rem 0; border-bottom: 1px solid #bbc6be; }
th:first-child { text-align: left; }
thead th { font-size: .9rem; border-color: currentColor; }
tbody th { font-weight: 500; }
div { font-weight: 550; }
button { font: inherit; font-weight: 600; background: #13574c; color: white; border: 0; padding: .7rem 1.2rem; border-radius: .35rem; margin-top: 1rem; cursor: pointer; }
button:hover { background: #19332e; }
button:focus-visible { outline: 3px solid #935114; outline-offset: 4px; }
button:disabled { opacity: .75; cursor: wait; }
footer { margin-top: 2rem; padding-top: 1rem; border-top: 1px dashed #9faf9f; }
</style>
