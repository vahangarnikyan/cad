import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

// The cost is stored with each hash, so it can be raised later without locking anybody out.
const COST = { N: process.env.VITEST ? 2 ** 10 : 2 ** 16, r: 8, p: 2 };

const derive = (password: string, salt: Buffer, { N, r, p }: typeof COST) =>
  new Promise<Buffer>((resolve, reject) => scrypt(password.normalize('NFKC'), salt, 32, { N, r, p, maxmem: 256 * N * r }, (err, key) => (err ? reject(err) : resolve(key))));

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, COST);
  return ['scrypt', COST.N, COST.r, COST.p, salt.toString('base64'), key.toString('base64')].join('$');
}

const nobody = hashPassword(randomBytes(16).toString('hex'));
/** Takes as long without a hash as with one, so that the time does not tell whether there is an account. */
export async function checkPassword(password: string, hash: string | null | undefined) {
  const [, N, r, p, salt, key] = (hash ?? (await nobody)).split('$');
  const wanted = Buffer.from(key, 'base64');
  const same = timingSafeEqual(await derive(password, Buffer.from(salt, 'base64'), { N: Number(N), r: Number(r), p: Number(p) }), wanted);
  return same && !!hash;
}
