// Passwords are kept only as slow, salted fingerprints (scrypt, from Node itself).
// The previous versions used bcrypt: those are still accepted, and converted at the next login.
import { randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";

/** OWASP's equivalent setting for scrypt: 32 MB and three passes for each try. */
const COST = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const LENGTH = 32;
const PREFIX = `scrypt$${COST.N}$${COST.r}$${COST.p}$`;

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize("NFC"), salt, LENGTH, COST, (e, key) => (e ? reject(e) : resolve(key))),
  );

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${PREFIX}${salt.toString("base64url")}$${(await derive(password, salt)).toString("base64url")}`;
}

const SCRYPT = /^scrypt\$32768\$8\$3\$([\w-]{22})\$([\w-]{43})$/;
const BCRYPT = /^\$2[abxy]\$(0\d|1[0-4])\$[./A-Za-z0-9]{53}$/;

/** Only these two forms are accepted, with bounded costs, including in an imported backup. */
export const isKnownHash = (hash: string) => SCRYPT.test(hash) || BCRYPT.test(hash);
export const isOutdatedHash = (hash: string) => !SCRYPT.test(hash);

export async function checkPassword(password: string, hash: string): Promise<boolean> {
  const m = SCRYPT.exec(hash);
  if (m?.[1] && m[2])
    return timingSafeEqual(await derive(password, Buffer.from(m[1], "base64url")), Buffer.from(m[2], "base64url"));
  return BCRYPT.test(hash) && bcrypt.compare(password, hash);
}

/** Compared when the login does not exist, so that the answer takes the same time. */
export const NOBODY = `${PREFIX}${"A".repeat(22)}$${"A".repeat(43)}`;

/** Easy to read aloud and to copy by hand: no 0/O, 1/l/i. About 58 bits. */
export function temporaryPassword(): string {
  const letters = "abcdefghjkmnpqrstuvwxyz23456789";
  const group = () => Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join("");
  return `${group()}-${group()}-${group()}`;
}
