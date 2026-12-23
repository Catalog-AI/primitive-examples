import { fail, redirect } from '@sveltejs/kit';
import { owner, plan, read, reserve, signIn, submit } from '../lib/server/reorder.js';

export async function load({ cookies, setHeaders }) {
  setHeaders({ 'cache-control': 'private, no-store' });
  const user = owner(cookies);
  if (!user) return { state: 'guest' };
  const row = plan(user);
  return row ? { snapshot: row.snapshot, ...await read(row) } : { state: 'ready' };
}

export const actions = {
  login({ cookies }) {
    signIn(cookies);
    redirect(303, '/');
  },

  async start({ cookies, request }) {
    const user = owner(cookies);
    if (!user) return fail(401, { message: 'Sign in first.' });
    const snapshot = (await request.formData()).get('snapshot');
    if (snapshot !== 'mixed' && snapshot !== 'sparse') {
      return fail(422, { message: 'Choose a demand snapshot.' });
    }
    const row = reserve(user, snapshot);
    if (row) {
      await submit(row);
    } else if (plan(user).snapshot !== snapshot) {
      return fail(409, { message: 'Another tab saved a different snapshot. Your original plan is unchanged.' });
    }
    redirect(303, '/');
  },

  async recover({ cookies }) {
    const user = owner(cookies);
    const row = user && plan(user);
    if (!row) return fail(404, { message: 'No saved plan for this session.' });
    await submit(row);
    redirect(303, '/');
  }
};
