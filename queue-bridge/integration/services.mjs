// Real stores, disposable containers. Never read DATABASE_URL or REDIS_URL.
// Pull the two documented images explicitly before running this offline test.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const docker = (...args) =>
  execFileSync("docker", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 30_000,
  }).trim();

export async function startServices() {
  const endpoint =
    process.env.DOCKER_HOST ||
    docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}");
  if (!endpoint.startsWith("unix://") && !endpoint.startsWith("npipe://")) {
    throw new Error("Use a local Docker socket for this disposable test");
  }
  const network = "plan-bridge-" + randomUUID();
  const password = randomUUID();
  const ids = [];
  const cleanup = () => {
    process.off("exit", cleanup);
    const errors = [];
    for (const id of ids.splice(0)) {
      try {
        docker("rm", "-f", "-v", id);
      } catch (error) {
        if (!error.stderr?.includes("No such container")) errors.push(error);
      }
    }
    docker("network", "rm", network);
    if (errors.length)
      throw new AggregateError(errors, "Container cleanup failed");
  };
  const run = (port, ...args) => {
    const id = docker(
      "run",
      "--detach",
      "--rm",
      "--pull=never",
      "--network",
      network,
      "--publish",
      "127.0.0.1::" + port,
      ...args,
    );
    ids.push(id);
    const binding = docker("port", id, String(port));
    if (!/^127\.0\.0\.1:\d+$/.test(binding))
      throw new Error("Expected a disposable loopback binding");
    return { id, port: Number(binding.split(":")[1]) };
  };

  docker("network", "create", network);
  process.once("exit", cleanup);
  try {
    const pg = run(
      5432,
      "-e",
      "POSTGRES_PASSWORD=" + password,
      "postgres:17-alpine",
    );
    const redis = run(
      6379,
      "redis:7.4-alpine",
      "redis-server",
      "--requirepass",
      password,
      "--save",
      "",
    );
    const deadline = Date.now() + 30_000;
    for (;;) {
      try {
        docker(
          "exec",
          pg.id,
          "pg_isready",
          "-h",
          "127.0.0.1",
          "-U",
          "postgres",
        );
        if (
          docker(
            "exec",
            "-e",
            "REDISCLI_AUTH=" + password,
            redis.id,
            "redis-cli",
            "ping",
          ) === "PONG"
        )
          break;
      } catch {
        /* starting */
      }
      if (Date.now() >= deadline)
        throw new Error("Local container startup timed out");
      await sleep(250);
    }
    return {
      database: {
        host: "127.0.0.1",
        port: pg.port,
        password,
        database: "postgres",
        user: "postgres",
        ssl: false,
        connectionTimeoutMillis: 3000,
        statement_timeout: 5000,
      },
      connection: {
        host: "127.0.0.1",
        port: redis.port,
        password,
        maxRetriesPerRequest: null,
      },
      cleanup,
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}
