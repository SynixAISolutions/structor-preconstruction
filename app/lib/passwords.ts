// Passwords for team accounts (lib/roles): stored only as scrypt hashes with their own salt, checked in constant time.
// A division leader adds a person with a temporary password, shown once; the person changes it under Your account.
// Server only.

import { randomBytes, randomInt, scrypt as scryptCallback, timingSafeEqual, type ScryptOptions } from "node:crypto";

const scrypt = (password: string, salt: Buffer, length: number, options: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) => scryptCallback(password, salt, length, options, (error, key) => error ? reject(error) : resolve(key)));

const COST = { N: 16384, r: 8, p: 1 } as const;
const KEY_LENGTH = 64;
/** The shortest password a person may choose. */
export const PASSWORD_MIN = 10;

/** A password as stored: "scrypt$N$r$p$salt$key", base64. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, KEY_LENGTH, COST);
  return `scrypt$${COST.N}$${COST.r}$${COST.p}$${salt.toString("base64")}$${key.toString("base64")}`;
}

/** Whether a typed password is the one stored. */
export async function passwordFits(password: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, key] = stored.split("$");
  if (kind !== "scrypt" || !salt || !key) return false;
  const expected = Buffer.from(key, "base64");
  const got = await scrypt(password, Buffer.from(salt, "base64"), expected.length, { N: Number(n), r: Number(r), p: Number(p) });
  return got.length === expected.length && timingSafeEqual(got, expected);
}

/** What's wrong with a chosen password, or null. */
export function passwordProblem(password: unknown): string | null {
  if (typeof password !== "string" || password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (password.length > 200) return "Use at most 200 characters.";
  return null;
}

// Letters and digits that can't be mistaken for one another when read out or copied by hand.
const PLAIN = "abcdefghjkmnpqrstuvwxyz23456789";
/** A temporary password a division leader passes on: three groups of four, such as "kq7m-x3vd-9tfa". */
export const temporaryPassword = (): string =>
  Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => PLAIN[randomInt(PLAIN.length)]).join("")).join("-");
