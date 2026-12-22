import fs from 'node:fs/promises';
import { ApiError, GoogleGenAI } from '@google/genai';
import sharp from 'sharp';
import * as z from 'zod/v4';
import { config } from './config.js';

// Gemini reports image positions on a 0-1000 grid, whatever the image size.
const coord = z.number().describe('Position on a 0-1000 grid: x across the image width, y down the image height.');
const Detection = z.object({
  notes: z.string().describe('One or two sentences: what the drawing shows and anything uncertain.'),
  walls: z.array(
    z.object({
      x1: coord, y1: coord, x2: coord, y2: coord,
      thickness: z.number().describe('Drawn wall thickness, in the same 0-1000 units as x.'),
      kind: z.enum(['exterior', 'interior']),
    }),
  ),
  openings: z.array(z.object({ type: z.enum(['door', 'window']), x1: coord, y1: coord, x2: coord, y2: coord })),
  rooms: z.array(z.object({ name: z.string(), x: coord, y: coord })),
  reference: z
    .object({ x1: coord, y1: coord, x2: coord, y2: coord, meters: z.number(), basis: z.string() })
    .nullable()
    .describe('A span whose real length is printed on the drawing, or null when the drawing gives no dimension or scale bar.'),
});
type Detection = z.infer<typeof Detection>;

const SYSTEM = `You convert architectural floor plan images into vector wall geometry for an engineering tool. Electricians will place sockets, lights and wiring on top of your output, so geometric accuracy matters more than completeness of detail.

All coordinates are on a 0-1000 grid over the image: x = 0 is the left edge and x = 1000 the right edge; y = 0 is the top edge and y = 1000 the bottom edge.

Walls
- Report each straight wall as the centerline segment between its two ends, with its drawn thickness (in x units).
- A wall runs straight through any door or window in it: do not split the wall at openings. Report each opening separately as a segment lying on that wall's centerline, covering the width of the opening.
- Walls that meet at a corner or T-junction must share the same coordinate at the joint, so the outline closes without gaps. Horizontal walls have equal y at both ends and vertical walls equal x, unless the wall is really drawn at an angle.
- Approximate a curved wall with a few short segments.
- Mark the building envelope as exterior and everything inside as interior.
- Ignore furniture, fixtures, stairs, dimension lines, grid lines, hatching, text and the drawing frame.

Rooms
- For each enclosed room give a point well inside it and a name: the printed label if there is one, otherwise a short guess from its fixtures ("Bathroom", "Room 3").

Scale reference
- If the drawing prints a dimension along a span, or has a scale bar, report that span's two end points and its real length converted to meters, and say in "basis" what you read. If nothing on the drawing supports a number, return null instead of estimating from typical room sizes.`;

export class AiError extends Error {
  constructor(message: string, public status = 502) {
    super(message);
  }
}

function client() {
  if (!config.geminiApiKey) throw new AiError('No Gemini API key is configured. Set GEMINI_API_KEY in server/.env and restart the server.', 503);
  return new GoogleGenAI({ apiKey: config.geminiApiKey });
}

function translate(err: unknown): never {
  if (err instanceof AiError) throw err;
  if (err instanceof ApiError) {
    if (err.status === 401 || err.status === 403) throw new AiError('Gemini rejected the API key. Check GEMINI_API_KEY in server/.env.', 503);
    if (err.status === 404) throw new AiError('The selected Gemini model is not available. Pick another one in Settings.', 400);
    if (err.status === 429) throw new AiError('Gemini rate limit or quota reached. Try again later or pick another model.', 429);
    throw new AiError(`Gemini API error ${err.status}: ${err.message}`.slice(0, 400), 502);
  }
  throw new AiError('Could not reach the Gemini API: ' + (err as Error).message, 502);
}

export interface AiModel {
  id: string;
  name: string;
  description: string;
}

const NOT_FOR_VISION = /embedding|tts|audio|live|image|banana|robotics|computer-use|aqa/i;

/** Gemini models that can read an image and answer with text, newest names first. */
export async function listModels(): Promise<AiModel[]> {
  const ai = client();
  const out: AiModel[] = [];
  try {
    const pager = await ai.models.list({ config: { pageSize: 200 } });
    for await (const m of pager) {
      const id = (m.name ?? '').replace(/^models\//, '');
      if (!id.startsWith('gemini') || NOT_FOR_VISION.test(id)) continue;
      if (m.supportedActions && !m.supportedActions.includes('generateContent')) continue;
      out.push({ id, name: m.displayName || id, description: m.description ?? '' });
    }
  } catch (err) {
    translate(err);
  }
  return out.sort((a, b) => b.id.localeCompare(a.id, undefined, { numeric: true }));
}

export interface DetectionResult {
  notes: string;
  walls: { x1: number; y1: number; x2: number; y2: number; thickness: number; kind: 'exterior' | 'interior' }[];
  openings: { type: 'door' | 'window'; x1: number; y1: number; x2: number; y2: number }[];
  rooms: { name: string; x: number; y: number }[];
  metersPerUnit: number | null;
  scaleBasis: string;
  model: string;
}

const MAX_EDGE = 3072;

export async function detectWalls(filePath: string, model: string): Promise<DetectionResult> {
  const ai = client();
  const original = await fs.readFile(filePath);
  const meta = await sharp(original).metadata();
  const width = meta.width!;
  const height = meta.height!;
  const png = await sharp(original)
    .resize(MAX_EDGE, MAX_EDGE, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .png()
    .toBuffer();

  let text: string | undefined;
  try {
    const response = await ai.models.generateContent({
      model,
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType: 'image/png', data: png.toString('base64') } },
            { text: 'Extract the walls, openings, rooms and scale reference from this floor plan.' },
          ],
        },
      ],
      config: {
        systemInstruction: SYSTEM,
        responseMimeType: 'application/json',
        responseJsonSchema: z.toJSONSchema(Detection),
      },
    });
    if (response.promptFeedback?.blockReason) throw new AiError('Gemini declined to process this image.', 422);
    if (response.candidates?.[0]?.finishReason === 'MAX_TOKENS') {
      throw new AiError('The plan is too detailed for one pass: the model ran out of output room. Try a model with a larger output limit.', 422);
    }
    text = response.text;
  } catch (err) {
    translate(err);
  }

  let parsed: Detection;
  try {
    parsed = Detection.parse(JSON.parse(text ?? ''));
  } catch {
    throw new AiError('The model returned geometry that could not be read. Try again or pick a stronger model in Settings.', 502);
  }

  const r1 = (v: number) => Math.round(v * 10) / 10;
  const px = (v: number) => (Math.min(Math.max(v, 0), 1000) / 1000) * width;
  const py = (v: number) => (Math.min(Math.max(v, 0), 1000) / 1000) * height;

  const walls = parsed.walls
    .map((w) => ({ x1: px(w.x1), y1: py(w.y1), x2: px(w.x2), y2: py(w.y2), thickness: Math.max((w.thickness / 1000) * width, 2), kind: w.kind }))
    .filter((w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > 2);

  // Straighten walls that are within ~1.5 degrees of an axis.
  for (const w of walls) {
    const dx = Math.abs(w.x2 - w.x1);
    const dy = Math.abs(w.y2 - w.y1);
    if (dy < dx * 0.026) w.y1 = w.y2 = (w.y1 + w.y2) / 2;
    else if (dx < dy * 0.026) w.x1 = w.x2 = (w.x1 + w.x2) / 2;
    w.x1 = r1(w.x1); w.y1 = r1(w.y1); w.x2 = r1(w.x2); w.y2 = r1(w.y2); w.thickness = r1(w.thickness);
  }

  let metersPerUnit: number | null = null;
  const ref = parsed.reference;
  if (ref && ref.meters > 0) {
    const span = Math.hypot(px(ref.x2) - px(ref.x1), py(ref.y2) - py(ref.y1));
    if (span > 5) metersPerUnit = ref.meters / span;
  }

  return {
    notes: parsed.notes,
    walls,
    openings: parsed.openings.map((o) => ({ type: o.type, x1: r1(px(o.x1)), y1: r1(py(o.y1)), x2: r1(px(o.x2)), y2: r1(py(o.y2)) })),
    rooms: parsed.rooms.map((r) => ({ name: r.name, x: r1(px(r.x)), y: r1(py(r.y)) })),
    metersPerUnit,
    scaleBasis: ref?.basis ?? 'No dimension or scale bar found on the drawing.',
    model,
  };
}
