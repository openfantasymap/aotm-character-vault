// A thin client for AOTM's API (/me, /characters, /parties). Errors carry a `code` the UI turns
// into words: down (no answer: AOTM is down, or does not take calls from this Foundry yet),
// timeout, unauthorized (sign in again), forbidden, not_found, server (any other error).
// Calls never send cookies: AOTM takes calls from Foundry pages with a bearer token only.

export class AotmError extends Error {
  constructor(code, message, { status = null, url = '' } = {}) {
    super(message);
    this.name = 'AotmError';
    this.code = code;
    this.status = status;
    this.url = url;
  }
}

export class AotmClient {
  /**
   * `auth`: async () => ({ token } | { devUser } | null), asked before every call.
   */
  constructor(baseUrl, { auth, fetchImpl = globalThis.fetch?.bind(globalThis), timeoutMs = 20000 } = {}) {
    this.base = String(baseUrl ?? '').trim().replace(/\/+$/, '');
    this.auth = auth;
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  async request(method, path, body) {
    const url = `${this.base}${path}`;
    const who = (await this.auth?.()) || null;
    if (!who) throw new AotmError('signin', 'not signed in', { url });
    const headers = { accept: 'application/json' };
    if (who.token) headers.authorization = `Bearer ${who.token}`;
    if (who.devUser) headers['x-dev-user'] = who.devUser;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    let res;
    try {
      res = await this.fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'omit', mode: 'cors', signal: ctrl.signal });
    } catch (err) {
      if (ctrl.signal.aborted) throw new AotmError('timeout', 'AOTM took too long', { url });
      throw new AotmError('down', `AOTM does not answer (${err?.message ?? err})`, { url });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      const code = res.status === 401 ? 'unauthorized' : res.status === 403 ? 'forbidden' : res.status === 404 ? 'not_found'
        : [502, 503, 504].includes(res.status) ? 'down' : 'server';
      let detail = '';
      try { const j = await res.json(); detail = j?.detail || j?.message || ''; } catch { /* not JSON */ }
      throw new AotmError(code, `AOTM ${res.status}${detail ? `: ${detail}` : ''}`, { status: res.status, url });
    }
    try {
      return await res.json();
    } catch {
      // A proxy that sends the web app's HTML instead of the API (a wrong address) lands here.
      throw new AotmError('not_api', 'the answer is not JSON', { status: res.status, url });
    }
  }

  me() { return this.request('GET', '/me'); }
  characters() { return this.request('GET', '/characters'); }
  character(cid) { return this.request('GET', `/characters/${encodeURIComponent(cid)}`); }
  putCharacter(cid, data) { return this.request('PUT', `/characters/${encodeURIComponent(cid)}`, data); }
  parties() { return this.request('GET', '/parties'); }
}
