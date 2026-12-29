import { randomBytes, randomInt } from "node:crypto";
import { sha } from "./http.js";

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0, O, 1 or I

/** Codes are compared without spaces, dashes or letter case. */
export const codeHash = (code: string) => sha(code.toUpperCase().replace(/[^A-Z0-9]/g, ""));

/** 80 random bits, written as XXXX-XXXX-XXXX-XXXX. */
export const newRecoveryCode = () =>
  [...randomBytes(16)].map((b, i) => (i && i % 4 === 0 ? "-" : "") + LETTERS[b % 32]).join("");

/** Short enough to copy out of an email; only valid briefly, with few tries. */
export const newEmailCode = () => String(randomInt(0, 100_000_000)).padStart(8, "0");
