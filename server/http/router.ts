import type { IncomingMessage, ServerResponse } from "node:http";
import type { Permission } from "../../shared/permissions.ts";
import type { SessionUser } from "../security/access.ts";
import { ApiError } from "./errors.ts";

export type Json = Record<string, unknown>;
export type Ctx = {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  params: Record<string, string>;
  /** Address of the computer that asks. */
  ip: string;
  /** Null only on "public" routes. */
  user: SessionUser | null;
  json: () => Promise<Json>;
};
type Handler = (c: Ctx) => unknown;
/** "public": no login. "user": any logged-in person. "super": super administrators. Otherwise the required right. */
export type Access = "public" | "user" | "super" | Permission;
export type Route = { method: string; pattern: RegExp; keys: string[]; access: Access; handler: Handler };

/** Every route must state who may use it: there is no default. */
export class Router {
  private readonly routes: Route[] = [];

  on(method: "GET" | "POST" | "PUT" | "DELETE", path: string, access: Access, handler: Handler): void {
    const keys: string[] = [];
    const source = path.replace(/:(\w+)/g, (_, key: string) => {
      keys.push(key);
      return "([^/]+)";
    });
    this.routes.push({ method, pattern: new RegExp(`^${source}$`), keys, access, handler });
  }

  find(method: string, path: string): { route: Route; params: Record<string, string> } | null {
    for (const route of this.routes) {
      const match = route.method === method ? route.pattern.exec(path) : null;
      if (match) return { route, params: Object.fromEntries(route.keys.map((key, i) => [key, decode(match[i + 1] ?? "")])) };
    }
    return null;
  }
}

export function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    throw new ApiError(400, "Adresse illisible.");
  }
}
