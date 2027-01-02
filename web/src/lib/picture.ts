import type { Pt3 } from '../types';

/** A shape as triangles with a color, their corners going around as in space/stairs. */
export interface Shade {
  color: string;
  /** Without it, one does not see through. */
  opacity?: number;
  triangles: [Pt3, Pt3, Pt3][];
}
const unit = ({ x, y, z }: Pt3): Pt3 => {
  const long = Math.hypot(x, y, z);
  return { x: x / long, y: y / long, z: z / long };
};
const dot = (a: Pt3, b: Pt3) => a.x * b.x + a.y * b.y + a.z * b.z;

/**
 * Draws a small picture, as large as fits. from: towards the one who looks. Triangle by triangle, keeping what is nearest at
 * every point: the 3D view is only loaded when it is opened. frame: what it shows, when seen right from in front: from 0 to
 * so far to the right and up, whatever there is.
 */
export function drawPicture(canvas: HTMLCanvasElement | undefined, shapes: Shade[], from: Pt3, frame?: { width: number; height: number }) {
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return;
  const [w, h] = [canvas.width, canvas.height];
  const eye = unit(from);
  /** To the right and up on the picture. */
  const right = unit({ x: eye.y, y: -eye.x, z: 0 });
  const up = unit({ x: -eye.x * eye.z, y: -eye.y * eye.z, z: eye.x ** 2 + eye.y ** 2 });
  // What one sees through comes last, over what is behind it.
  const faces = [...shapes].sort((a, b) => Number(!!a.opacity) - Number(!!b.opacity)).flatMap((shape) => {
    const color = [1, 3, 5].map((i) => parseInt(shape.color.slice(i, i + 2), 16));
    return shape.triangles.flatMap(([a, b, c]) => {
      const [u, v] = [{ x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }, { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z }];
      // On the plan y goes the other way than in space, so this is turned around.
      const normal = unit({ x: u.z * v.y - u.y * v.z, y: u.x * v.z - u.z * v.x, z: u.y * v.x - u.x * v.y });
      if (dot(normal, eye) <= 0) return [];
      const light = (frame ? 0.95 : 0.62) + 0.3 * Math.max(0, normal.z) + 0.16 * Math.abs(normal.x);
      return [{ at: [a, b, c].map((p) => ({ x: dot(p, right), y: -dot(p, up), z: dot(p, eye) })), color: color.map((x) => Math.min(255, x * light)), opacity: shape.opacity }];
    });
  });
  let [x1, x2, y1, y2] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const f of faces) for (const p of f.at) [x1, x2, y1, y2] = [Math.min(x1, p.x), Math.max(x2, p.x), Math.min(y1, p.y), Math.max(y2, p.y)];
  if (frame) [x1, x2, y1, y2] = [0, frame.width, -frame.height, 0];
  const k = Math.min(w / (x2 - x1), h / (y2 - y1)) * (frame ? 1 : 0.98);
  const [left, top] = [(w - (x2 - x1) * k) / 2 - x1 * k, (h - (y2 - y1) * k) / 2 - y1 * k];
  const image = ctx.createImageData(w, h);
  const near = new Float32Array(w * h).fill(-Infinity);
  for (const { at, color, opacity } of faces) {
    const [a, b, c] = at.map((p) => ({ x: p.x * k + left, y: p.y * k + top, z: p.z }));
    const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (Math.abs(area) < 1e-6) continue;
    const [fromY, toY] = [Math.max(0, Math.floor(Math.min(a.y, b.y, c.y))), Math.min(h - 1, Math.ceil(Math.max(a.y, b.y, c.y)))];
    const [fromX, toX] = [Math.max(0, Math.floor(Math.min(a.x, b.x, c.x))), Math.min(w - 1, Math.ceil(Math.max(a.x, b.x, c.x)))];
    for (let y = fromY; y <= toY; y++) {
      for (let x = fromX; x <= toX; x++) {
        const s = ((x - a.x) * (c.y - a.y) - (y - a.y) * (c.x - a.x)) / area;
        const t = ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / area;
        if (s < 0 || t < 0 || s + t > 1) continue;
        const z = a.z + (b.z - a.z) * s + (c.z - a.z) * t;
        const i = y * w + x;
        if (z <= near[i]) continue;
        if (opacity) {
          const [under, alpha] = [image.data.subarray(i * 4, i * 4 + 4), image.data[i * 4 + 3] / 255];
          const all = opacity + alpha * (1 - opacity);
          image.data.set([...color.map((x, n) => (x * opacity + under[n] * alpha * (1 - opacity)) / all), all * 255], i * 4);
          continue;
        }
        near[i] = z;
        image.data.set([color[0], color[1], color[2], 255], i * 4);
      }
    }
  }
  ctx.putImageData(image, 0, 0);
}
