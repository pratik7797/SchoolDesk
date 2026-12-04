import { Pool, types } from 'pg';

// Keep DATE columns as plain YYYY-MM-DD text, so time zones cannot shift them by a day.
types.setTypeParser(1082, (value: string) => value);

export const pool = new Pool({ connectionString: process.env.DATABASE_URL });
