export class ApiError extends Error {
  /** status 0: the server was not reached. */
  constructor(message: string, public status: number, public code?: string) {
    super(message);
  }
}

/**
 * Requests to the API with the cookies of a login. The access cookie lasts minutes: when it has run out,
 * the request is repeated with a new one. Shared with the admin app.
 */
export function createClient(refreshUrl: string, onLoggedOut: () => void) {
  async function send(method: string, url: string, body?: unknown) {
    const init: RequestInit = { method };
    if (body instanceof FormData) init.body = body;
    else if (body !== undefined) {
      init.headers = { 'content-type': 'application/json' };
      init.body = JSON.stringify(body);
    }
    let res: Response;
    try {
      res = await fetch(url, init);
    } catch {
      throw new ApiError('The server is not reachable.', 0);
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(data?.error || `Request failed (${res.status}).`, res.status, data?.code);
    return data;
  }

  let refreshing: Promise<void> | null = null;
  /** One at a time, also between tabs: each use replaces the refresh token. */
  function refresh() {
    const run = async () => void (await send('POST', refreshUrl, {}));
    refreshing ??= (navigator.locks ? (navigator.locks.request(refreshUrl, run) as Promise<void>) : run()).finally(() => (refreshing = null));
    return refreshing;
  }

  async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
    try {
      return await send(method, url, body);
    } catch (err) {
      if (!(err instanceof ApiError) || err.code !== 'LOGIN') throw err;
    }
    try {
      await refresh();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'LOGIN') onLoggedOut();
      throw err;
    }
    return send(method, url, body);
  }

  /** Keeps the access cookie fresh while the page is open: images are loaded with it, and cannot ask for a new one. */
  function keepFresh(loggedIn: () => boolean) {
    let last = Date.now();
    const check = () => {
      if (document.hidden || !loggedIn() || Date.now() - last < 10 * 60_000) return;
      last = Date.now();
      refresh().catch((err) => {
        if (err instanceof ApiError && err.code === 'LOGIN') onLoggedOut();
        else last = 0;
      });
    };
    setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
  }
  return { request, keepFresh };
}
