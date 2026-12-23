/**
 * For `just reset` and `just q`: prints nook's data folder, or runs one read-only query on its index.
 */
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { INDEX_FILE, nookDataFolder } from "./backup/backup.ts";

const [query] = process.argv.slice(2);
const folder = nookDataFolder();
if (query === undefined) {
  console.log(folder);
} else {
  const db = new DatabaseSync(join(folder, INDEX_FILE), { readOnly: true });
  for (const row of db.prepare(query).iterate()) console.log(JSON.stringify(row));
  db.close();
}
