import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { FastifyRequest } from 'fastify';
import sharp from 'sharp';
import { config } from './config.js';
import { HttpError } from './errors.js';

const IMAGE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/** Stores an uploaded image (EXIF rotation applied) and returns its name and size. */
export async function storeImage(req: FastifyRequest) {
  const part = await req.file();
  if (!part) throw new HttpError(400, 'No file uploaded.');
  const ext = IMAGE_TYPES[part.mimetype];
  if (!ext) throw new HttpError(415, 'Upload a PNG, JPEG or WebP image (PDFs are converted in the browser).');
  const input = await part.toBuffer();
  let out: Buffer;
  let info: { width: number; height: number };
  try {
    ({ data: out, info } = await sharp(input).rotate().toBuffer({ resolveWithObject: true }));
  } catch {
    throw new HttpError(400, 'The file could not be read as an image.');
  }
  const name = `${randomUUID()}.${ext}`;
  await fs.mkdir(config.uploadDir, { recursive: true });
  await fs.writeFile(path.join(config.uploadDir, name), out);
  return { name, width: info.width, height: info.height };
}

export async function deleteFiles(names: (string | null | undefined)[]) {
  for (const name of names) if (name) await fs.rm(path.join(config.uploadDir, path.basename(name)), { force: true });
}
