// The front door: every request passes here, and every general protection is here.
import { randomBytes } from "node:crypto";
import { createServer as createHttp, type IncomingMessage, type ServerResponse } from "node:http";
import { createServer as createHttps } from "node:https";
import { type AddressInfo, isIP } from "node:net";
import type { App } from "../app.ts";
import { ownNames } from "../config.ts";
import type { SessionUser } from "../security/access.ts";
import { readJson, sendJson } from "./body.ts";
import { ApiError, codeOf } from "./errors.ts";
import type { Access, Router } from "./router.ts";
import { staticFiles } from "./static.ts";

/** Another website can send a form here, but no website can add this header without our permission. */
const CLIENT_HEADER = "x-cnl-drive";
/** Until the password is changed, only these are possible. */
const PASSWORD_ROUTES = new Set(["/api/me/password", "/api/logout", "/api/state"]);
const IDLE = 120_000;

export function createHttpServer(app: App, router: Router) {
  const { config } = app;
  const names = new Set([...ownNames(), ...config.allowedHosts]);
  const web = staticFiles(config.webDir);

  /** A name we don't know could be a website that points to this server to read its pages (DNS rebinding). */
  function hostAllowed(header: string | undefined): boolean {
    const host = (header ?? "")
      .toLowerCase()
      .replace(/:\d+$/, "")
      .replace(/^\[|\]$/g, "");
    return isIP(host) > 0 || names.has(host);
  }

  /** Browsers say which site a request comes from: only our own pages may change something. */
  function sameOrigin(req: IncomingMessage): boolean {
    const site = req.headers["sec-fetch-site"];
    if (site && site !== "same-origin" && site !== "none") return false;
    const { origin } = req.headers;
    return !origin || origin === `${config.tls ? "https" : "http"}://${req.headers.host}`;
  }

  function setHeaders(res: ServerResponse) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Permissions-Policy", "camera=(), geolocation=(), microphone=()");
    if (config.tls) res.setHeader("Strict-Transport-Security", "max-age=31536000");
  }

  function authorize(user: SessionUser | null, access: Access, path: string): void {
    if (access === "public") return;
    if (!user) throw new ApiError(401, "Votre session est terminée. Connectez-vous à nouveau.");
    if (user.mustChangePassword && !PASSWORD_ROUTES.has(path))
      throw new ApiError(403, "Choisissez d'abord un nouveau mot de passe.", "PASSWORD_CHANGE_REQUIRED");
    const allowed = access === "user" || (access === "super" ? user.superAdmin : user.permissions.includes(access));
    if (!allowed) throw new ApiError(403, "Votre rôle ne permet pas de faire cela.");
  }

  async function answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!hostAllowed(req.headers.host)) throw new ApiError(403, "Adresse refusée.");
    const method = req.method ?? "GET";
    let url: URL;
    try {
      url = new URL(`http://cnl-drive${req.url?.startsWith("/") ? req.url : "/"}`);
    } catch {
      throw new ApiError(400, "Adresse illisible.");
    }
    if (!url.pathname.startsWith("/api/")) {
      if (method !== "GET" && method !== "HEAD") throw new ApiError(405, "Demande refusée.");
      return web(url.pathname, res);
    }
    const found = router.find(method, url.pathname);
    if (!found) throw new ApiError(404, "Page introuvable.");
    if (method !== "GET" && (req.headers[CLIENT_HEADER] !== "1" || !sameOrigin(req))) throw new ApiError(403, "Demande refusée.");
    const user = app.sessions.user(req.headers.cookie);
    authorize(user, found.route.access, url.pathname);
    const ip = (req.socket.remoteAddress ?? "").replace(/^::ffff:/, "");
    const result = await found.route.handler({ req, res, url, params: found.params, ip, user, json: () => readJson(req) });
    if (!res.headersSent) sendJson(res, 200, result);
  }

  function fail(res: ServerResponse, e: unknown) {
    if (e instanceof ApiError) {
      if (res.headersSent) return void res.destroy();
      return sendJson(res, e.status, { error: e.message, code: e.code });
    }
    if (codeOf(e) === "ERR_STREAM_PREMATURE_CLOSE" || codeOf(e) === "ECONNRESET") return void res.destroy(); // the person left
    // The cause stays on the server; the reference lets support find it in the log.
    const reference = randomBytes(4).toString("hex");
    app.log.error("request", e, { reference });
    if (res.headersSent) return void res.destroy();
    if (codeOf(e) === "ENOSPC") return sendJson(res, 507, { error: "Il n'y a plus assez de place sur le disque du serveur." });
    sendJson(res, 500, { error: `Une erreur s'est produite. Recommencez. (Référence : ${reference})` });
  }

  const handle = (req: IncomingMessage, res: ServerResponse) => {
    setHeaders(res);
    answer(req, res).catch((e) => fail(res, e));
  };
  // The description of a document travels in a header, and accents take more room there: 64 KB instead of 16.
  // No limit on the whole request, because a large file on a slow network takes long, but a silent connection is closed.
  const limits = { maxHeaderSize: 65_536, headersTimeout: 30_000, requestTimeout: 0, keepAliveTimeout: IDLE };
  const server = config.tls
    ? createHttps({ ...limits, ...config.tls, minVersion: "TLSv1.2" }, handle)
    : createHttp(limits, handle);
  server.setTimeout(IDLE);

  return {
    listen: () =>
      new Promise<number>((resolve, reject) => {
        server.once("error", reject);
        server.listen(config.port, config.host, () => {
          server.off("error", reject);
          server.on("error", (e) => app.log.error("server", e));
          resolve((server.address() as AddressInfo).port);
        });
      }),
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
