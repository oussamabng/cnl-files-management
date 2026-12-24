// Starts a real server on a free port, with its data in a temporary folder.
import { mkdtempSync, rmSync } from "node:fs";
import { Agent, type IncomingHttpHeaders, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../../server/app.ts";
import { loadConfig } from "../../server/config.ts";
import { createLogger } from "../../server/logger.ts";

export const temp = () => mkdtempSync(join(tmpdir(), "cnl-drive-test-"));
export const ADMIN = {
  firstName: "Amina",
  lastName: "Benali",
  email: "a.benali",
  password: "Trois-mots-rares",
  org: "Direction test",
};
export const PASSWORD = "Olivier-Nuage-42";

// biome-ignore lint/suspicious/noExplicitAny: the tests read many different answers
export type Any = any;
export type Answer = { status: number; data: Any; headers: IncomingHttpHeaders };
type Options = { headers?: Record<string, string>; raw?: boolean };

/** Keeps its connections open between requests, as browsers do. */
const agent = new Agent({ keepAlive: true });

export function send(url: string, method: string, headers: Record<string, string>, body?: string | Buffer): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const length = body === undefined ? {} : { "content-length": String(Buffer.byteLength(body)) };
    const r = request(url, { method, headers: { ...headers, ...length }, agent }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c) => chunks.push(c));
      res.on("error", reject);
      res.on("end", () => {
        const all = Buffer.concat(chunks);
        const json = res.headers["content-type"]?.startsWith("application/json");
        resolve({ status: res.statusCode ?? 0, headers: res.headers, data: json ? JSON.parse(all.toString()) : all });
      });
    });
    r.on("error", reject);
    r.end(body);
  });
}

export async function start(dir = temp(), env: Record<string, string> = {}, webDir = join(dir, "web")) {
  const config = {
    ...loadConfig({ CNL_DATA_DIR: dir, CNL_HOST: "127.0.0.1", CNL_PORT: "0", ...env }, "test", webDir),
    background: false,
  };
  const server = await startServer(config, createLogger(null));
  const url = `http://127.0.0.1:${server.port}`;

  /** Someone in front of their browser, with their own session. */
  function person() {
    let cookie = "";
    async function call(method: string, path: string, body?: unknown, options: Options = {}): Promise<Answer> {
      const headers = { "x-cnl-drive": "1", cookie, ...options.headers };
      const content = options.raw ? (body as string | Buffer) : body === undefined ? undefined : JSON.stringify(body);
      const answer = await send(url + path, method, headers, content);
      const set = answer.headers["set-cookie"]?.[0];
      if (set) cookie = set.split(";")[0] ?? "";
      return answer;
    }
    async function ok(method: string, path: string, body?: unknown, options?: Options): Promise<Any> {
      const { status, data } = await call(method, path, body, options);
      if (status >= 300) throw new Error(`${method} ${path} → ${status} ${JSON.stringify(data)}`);
      return data;
    }
    const add = (meta: { name: string } & Record<string, unknown>, content: string | Buffer = `contenu ${meta.name}`) =>
      call("POST", "/api/files", content, { raw: true, headers: { "x-document": encodeURIComponent(JSON.stringify(meta)) } });
    async function job(path: string, body: unknown = {}, options?: Options): Promise<Any> {
      const { id } = await ok("POST", path, body, options);
      for (;;) {
        const j = await ok("GET", `/api/jobs/${id}`);
        if (j.state !== "running") return j;
        await new Promise((r) => setTimeout(r, 15));
      }
    }
    return {
      call,
      ok,
      add,
      job,
      cookie: (value = cookie) => {
        cookie = value;
        return value;
      },
    };
  }

  const me = person();
  return {
    ...server,
    ...me,
    db: server.app.db,
    dir,
    url,
    person,
    setup: () => me.ok("POST", "/api/setup", { ...ADMIN, code: server.setupCode }),
    /** Creates a role and an account that has already chosen its password, then signs in. */
    async colleague(login: string, permissions: string[]) {
      const role = await me.ok("POST", "/api/roles", { name: `Rôle ${login}`, permissions });
      const { id } = await me.ok("POST", "/api/users", {
        email: login,
        firstName: "P",
        lastName: "Q",
        password: PASSWORD,
        roleIds: [role.id],
      });
      server.app.db.prepare("UPDATE users SET must_change_password = 0 WHERE id = ?").run(id);
      const them = person();
      await them.ok("POST", "/api/login", { email: login, password: PASSWORD });
      return { ...them, id: id as string, roleId: role.id as string };
    },
    async end() {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
export type Server = Awaited<ReturnType<typeof start>>;

/** Runs a test with a new, installed server, and always closes it. */
export const withServer = (work: (a: Server) => Promise<void>, env?: Record<string, string>) => async () => {
  const a = await start(undefined, env);
  try {
    await a.setup();
    await work(a);
  } finally {
    await a.end();
  }
};
