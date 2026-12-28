import { connect } from "./connect.mjs";

let db: ReturnType<typeof connect> | undefined;

export async function query<T = any>(text: string, params: unknown[] = []): Promise<T[]> {
  db ??= connect(process.env.DATABASE_URL!);
  return (await db).query(text, params);
}
