// worker/db.ts
import { Pool, PoolClient, QueryResult, QueryResultRow } from "pg";
import dotenv from "dotenv";

// Load environment variables
dotenv.config();

const {
  PGHOST = "localhost",
  PGPORT = "5433",
  PGDATABASE = "cronify",
  PGUSER = "postgres",
  PGPASSWORD = "postgres",
  PGSSL = "disable",
} = process.env;

export const pool = new Pool({
  host: PGHOST,
  port: Number(PGPORT),
  database: PGDATABASE,
  user: PGUSER,
  password: PGPASSWORD,
  ssl: PGSSL !== "disable" ? { rejectUnauthorized: false } : undefined,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

export async function withClient<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

export async function query<T extends QueryResultRow = any>(
  text: string,
  params?: any[]
): Promise<QueryResult<T>> {
  return pool.query(text, params);
}

process.on("SIGINT", async () => {
  await pool.end();
  process.exit(0);
});
