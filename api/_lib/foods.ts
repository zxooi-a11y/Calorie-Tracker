import { query } from "./db.js";

/**
 * SQL for "this row of `foods` is one the user may see": their own, or a built-in food they have not
 * replaced with their own copy. `n` is the number of the query parameter holding the user's id.
 */
export const visibleTo = (n: number) =>
  `(foods.owner_id = $${n} OR (foods.owner_id IS NULL AND foods.source IN ('kkm', 'ofc', 'cofid', 'subway')
    AND NOT EXISTS (SELECT 1 FROM foods mine WHERE mine.owner_id = $${n} AND mine.base_id = foods.id)))`;

/** The food this id means to this user (their edited copy, if they have one), or undefined. */
export async function findFood(id: number, userId: number) {
  const [food] = await query(
    `SELECT * FROM foods WHERE (base_id = $1 AND owner_id = $2)
       OR (id = $1 AND (owner_id = $2 OR (owner_id IS NULL AND source IN ('kkm', 'ofc', 'cofid', 'subway'))))
     ORDER BY coalesce(base_id = $1, false) DESC LIMIT 1`,
    [Math.trunc(id) || 0, userId],
  );
  return food;
}
