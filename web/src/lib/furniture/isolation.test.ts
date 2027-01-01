import { describe, expect, it } from 'vitest';
import type { Model } from './kit/model';

/** A model only knows the kit, and the rest of the app knows no model: that is what makes it possible to bring in others later. */
const models = import.meta.glob<Model>('./models/*/index.ts', { eager: true, import: 'default' });
const inModels = import.meta.glob<string>('./models/**/*.ts', { eager: true, query: '?raw', import: 'default' });
const inKit = import.meta.glob<string>('./kit/*.ts', { eager: true, query: '?raw', import: 'default' });
const inApp = import.meta.glob<string>(['../../**/*.{ts,vue}', '!../../**/*.test.ts', '!./models/**'], { eager: true, query: '?raw', import: 'default' });
/** Everything that is imported, also only for its types or while running. */
const importsOf = (code: string) => [...code.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
const folderOf = (path: string) => path.split('/')[2];

describe('a model', () => {
  it('has a folder with its name', () => {
    expect(Object.keys(models).length).toBeGreaterThan(8);
    for (const [path, model] of Object.entries(models)) expect(model.id).toBe(folderOf(path));
  });
  it.each(Object.entries(inModels))('uses nothing but the kit and its own folder: %s', (_, code) => {
    expect(importsOf(code)).toContain('../../kit');
    expect(importsOf(code).filter((x) => x !== '../../kit' && !/^\.\/[^.]/.test(x))).toEqual([]);
  });
});
it.each(Object.entries(inKit))('the kit uses only itself, and types: %s', (_, code) => {
  expect(importsOf(code).filter((x) => !/^\.\/[^./]+$/.test(x) && x !== '../../../types')).toEqual([]);
  expect(code).not.toMatch(/^(import|export) (?!type\b)[^\n]*\.\.\/types'/m);
});
it('no model is mentioned by its name in the app', () => {
  const ids = Object.values(models).map((m) => m.id);
  const named = new RegExp(`['"\`](${ids.join('|')})['"\`]`);
  expect(Object.keys(inApp).length).toBeGreaterThan(50);
  expect(Object.entries(inApp).filter(([, code]) => named.test(code)).map(([path]) => path)).toEqual([]);
});
