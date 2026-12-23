<script>
  import { enhance } from '$app/forms';
  let { data, form } = $props();
</script>

<main>
  <small>STOCK PLANNING · LOCAL DEMO</small>
  <h1>When should we reorder?</h1>
  <p>Compare 768 reorder rules against 192 days of simulated demand for 256 items.</p>
  {#if form?.message}<p role="alert">{form.message}</p>{/if}
  {#if data.state === 'guest'}
    <form method="POST" action="?/login" {@attach enhance()}>
      <button>Sign in as a new demo user</button>
    </form>
  {:else if data.state === 'ready'}
    <form method="POST" action="?/start" {@attach enhance()}>
      <label>Demand snapshot
        <select name="snapshot">
          <option value="">Choose one</option>
          <option value="mixed">Mixed demand</option>
          <option value="sparse">Only 16 items selling</option>
        </select>
      </label>
      <button>Compare rules</button>
    </form>
  {:else}
    <p>Saved snapshot: {data.snapshot}</p>
    {#if data.state === 'uncertain'}
      <p>No receipt arrived. The demo deliberately drops the first reply.</p>
      <form method="POST" action="?/recover" {@attach enhance()}>
        <button>Recover the saved request</button>
      </form>
    {:else if data.state === 'done'}
      <p class="winner">Order {data.lot} units when stock falls to {data.trigger} or less.</p>
    {:else}
      <p>{data.state === 'running' ? 'Comparing rules.' : 'Could not verify a result.'}</p>
      <a href="/" data-sveltekit-reload>Check the same plan</a>
    {/if}
  {/if}
</main>

<style>
  main { max-width: 34rem; margin: 10vh auto; padding: 1.5rem; color: #162b31; font: 1.125rem/1.5 system-ui; }
  select, button { display: block; font: inherit; padding: .55rem .9rem; margin: .5rem 0 1rem; border-radius: .35rem; }
  button { cursor: pointer; background: #14644e; border: none; color: white; }
  .winner { border-left: .25rem solid #14644e; padding-left: 1rem; font-weight: 600; }
</style>
