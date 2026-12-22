import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
export const serverRoot = path.resolve(here, '..');
dotenv.config({ path: path.join(serverRoot, '.env'), quiet: true });

export const config = {
  port: Number(process.env.PORT || 3053),
  databaseUrl: process.env.DATABASE_URL?.trim() || '',
  pgliteDir: path.join(serverRoot, '.pgdata'),
  uploadDir: path.join(serverRoot, 'uploads'),
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || '',
};
