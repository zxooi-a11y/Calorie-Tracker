import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export const hashPassword = (password: string, salt = randomBytes(16).toString("hex")) =>
  `${salt}:${scryptSync(password, salt, 32).toString("hex")}`;

const NOBODY = hashPassword(randomBytes(16).toString("hex"));

/** With no stored hash this still does the work, so timing does not reveal which usernames exist. */
export function passwordMatches(password: string, stored: string | undefined) {
  const expected = stored ?? NOBODY;
  const got = hashPassword(password, expected.split(":")[0]);
  return timingSafeEqual(Buffer.from(got), Buffer.from(expected)) && stored !== undefined;
}

export function checkNewPassword(password: string): string | null {
  return password.length < 8 ? "Use at least 8 characters." : password.length > 200 ? "That password is too long." : null;
}
