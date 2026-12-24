// Checks of everything that comes from the network. Nothing reaches the database without passing here.

import { BAD_NAME_CHARS, validDate } from "../shared/cote.ts";
import { passwordProblem } from "../shared/password-policy.ts";
import { ApiError } from "./http/errors.ts";

export function text(value: unknown, label: string, max = 200): string {
  const s = typeof value === "string" ? value.normalize("NFC").replace(/\s+/g, " ").trim() : "";
  if (!s) throw new ApiError(400, `${label} est obligatoire.`);
  if (s.length > max) throw new ApiError(400, `${label} est trop long (${max} caractères au maximum).`);
  return s;
}

export function optional(value: unknown, label: string, max: number): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const s = value.normalize("NFC").trim();
  if (s.length > max) throw new ApiError(400, `${label} est trop long (${max} caractères au maximum).`);
  return s;
}

/** An identifier, or null when nothing is chosen. */
export const optionalId = (value: unknown) => optional(value, "L'identifiant", 100);

export function idList(value: unknown, max = 1000): string[] {
  const list = Array.isArray(value) ? [...new Set(value.filter((x): x is string => typeof x === "string"))] : [];
  if (list.length > max) throw new ApiError(400, `Choisissez ${max} éléments au maximum.`);
  return list;
}

export function someIds(value: unknown): string[] {
  const list = idList(value);
  if (!list.length) throw new ApiError(400, "Aucun fichier choisi.");
  return list;
}

export function isoDate(value: unknown): string | null {
  if (!value) return null;
  const m = typeof value === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  if (!m || !validDate(m[1] ?? "", m[2] ?? "", m[3] ?? "")) throw new ApiError(400, "La date n'est pas valable.");
  return m[0];
}

export function documentName(value: unknown): string {
  const name = text(value, "Le nom du document");
  if (BAD_NAME_CHARS.test(name)) throw new ApiError(400, 'Le nom ne peut pas contenir ces caractères : \\ / : * ? " < > |');
  return name;
}

/** A new password. `about`: what must not be in it (name, login). */
export function newPassword(value: unknown, about: string[]): string {
  const password = typeof value === "string" ? value : "";
  const problem = passwordProblem(password, about);
  if (problem) throw new ApiError(400, problem);
  return password;
}

/** Whole number from an address (?limit=20), kept between two bounds. */
export function bounded(value: string | null, fallback: number, min: number, max: number): number {
  const n = value === null ? Number.NaN : Number(value);
  return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : fallback;
}
