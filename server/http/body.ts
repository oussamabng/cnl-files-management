import type { IncomingMessage, ServerResponse } from "node:http";
import { ApiError } from "./errors.ts";
import type { Json } from "./router.ts";

const MAX_JSON = 2_000_000;

export function parseObject(text: string): Json {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new ApiError(400, "Demande illisible.");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new ApiError(400, "Demande illisible.");
  return value as Json;
}

export async function readJson(req: IncomingMessage): Promise<Json> {
  const tooLarge = () => new ApiError(413, "Demande trop volumineuse.");
  // Refused before reading: stopping half-way cuts the connection, sometimes before the person receives the reason.
  if (Number(req.headers["content-length"]) > MAX_JSON) throw tooLarge();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_JSON) throw tooLarge();
    chunks.push(chunk);
  }
  return parseObject(Buffer.concat(chunks).toString("utf8") || "{}");
}

export function sendJson(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data ?? { ok: true }));
}

/** A download whose name can hold any letter (RFC 5987). */
export const disposition = (kind: "inline" | "attachment", name: string) =>
  `${kind}; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
