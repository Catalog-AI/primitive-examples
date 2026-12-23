import { hash, randomUUID } from "node:crypto";
import { store } from "../utils/audit";

// A synthetic session for loopback tests. Use your app's authenticated session in production.
export default defineEventHandler((event) => {
  const token = randomUUID();
  store(db => db.prepare("INSERT INTO sessions (owner) VALUES (?)").run(hash("sha256", token)));
  setCookie(event, "audit_session", token, { httpOnly: true, sameSite: "strict", path: "/" });
  return { ready: true };
});
