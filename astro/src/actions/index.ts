import { defineAction } from "astro:actions";
import { submit } from "../lib/report.mjs";

export const server = {
  review: defineAction({
    accept: "form",
    async handler(_form, { session, locals }) {
      await submit(session, locals.jobs);
      return { checked: true };
    },
  }),
};
