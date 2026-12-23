// GitHub REST/GraphQL client behind an injectable fetch.
//  - One request in flight per client (GitHub advises against concurrent requests).
//  - Reads x-ratelimit-*, retry-after and GraphQL `rateLimit`; stops early below a safety margin.
//  - Never sleeps or retries: it throws a typed GitHubError and the sync job decides when to retry.
//  - The token lives only in this closure and the Authorization header; errors never contain it.

export interface HeadersLike {
  get(name: string): string | null;
}
export interface ResponseLike {
  status: number;
  headers: HeadersLike;
  json(): Promise<unknown>;
}
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<ResponseLike>;

export type GitHubErrorCode = 'AUTH_FAILED' | 'RATE_LIMITED' | 'UNAVAILABLE' | 'BAD_RESPONSE';

export class GitHubError extends Error {
  constructor(
    readonly code: GitHubErrorCode,
    message: string,
    readonly status: number | null = null,
    /** Earliest time a retry makes sense, when GitHub told us. */
    readonly retryAt: Date | null = null,
  ) {
    super(message);
    this.name = 'GitHubError';
  }
}

export interface RateLimitInfo {
  remaining: number;
  resetAt: Date;
}

export interface GitHubClientOptions {
  fetch: FetchLike;
  token: string;
  now?: () => Date;
  baseUrl?: string;
  userAgent?: string;
  /** Stop before the primary limit is exhausted. */
  minRemaining?: number;
}

export interface RestResult {
  status: number;
  body: unknown;
  etag: string | null;
}

const DEFAULT_MIN_REMAINING = 25;

export class GitHubClient {
  private readonly opts: Required<Omit<GitHubClientOptions, 'token'>>;
  private readonly token: string;
  private chain: Promise<unknown> = Promise.resolve();
  private limit: RateLimitInfo | null = null;
  /** Requests actually sent; tests assert sequential behavior with it. */
  inFlight = 0;
  maxInFlight = 0;
  requestCount = 0;

  constructor(options: GitHubClientOptions) {
    if (!options.token) throw new GitHubError('AUTH_FAILED', 'missing access token');
    this.token = options.token;
    this.opts = {
      fetch: options.fetch,
      now: options.now ?? (() => new Date()),
      baseUrl: options.baseUrl ?? 'https://api.github.com',
      userAgent: options.userAgent ?? 'commitopia-github-sync',
      minRemaining: options.minRemaining ?? DEFAULT_MIN_REMAINING,
    };
  }

  get rateLimit(): RateLimitInfo | null {
    return this.limit;
  }

  /** Executes a GraphQL document. Throws GitHubError; returns `data`. */
  async graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    const res = await this.send('POST', '/graphql', JSON.stringify({ query, variables }));
    const body = res.body;
    if (!isRecord(body)) throw new GitHubError('BAD_RESPONSE', 'GraphQL response is not an object', res.status);
    const errors = body.errors;
    if (Array.isArray(errors) && errors.length > 0) {
      const first = isRecord(errors[0]) ? errors[0] : {};
      if (first.type === 'RATE_LIMITED') {
        throw new GitHubError('RATE_LIMITED', 'GraphQL rate limit exceeded', res.status, this.limit?.resetAt ?? this.fallbackRetry());
      }
      if (first.type === 'FORBIDDEN' || first.type === 'INSUFFICIENT_SCOPES') {
        throw new GitHubError('AUTH_FAILED', 'GitHub refused the token for this query', res.status);
      }
      // The message can quote the query; keep only the typed code, never raw text.
      throw new GitHubError('BAD_RESPONSE', `GraphQL error: ${typeof first.type === 'string' ? first.type : 'unknown'}`, res.status);
    }
    const data = body.data;
    if (!isRecord(data)) throw new GitHubError('BAD_RESPONSE', 'GraphQL response has no data', res.status);
    const rl = data.rateLimit;
    if (isRecord(rl) && typeof rl.remaining === 'number' && typeof rl.resetAt === 'string') {
      const resetAt = new Date(rl.resetAt);
      if (!Number.isNaN(resetAt.getTime())) this.limit = { remaining: rl.remaining, resetAt };
    }
    return data as T;
  }

  /** REST GET with optional ETag. A 304 returns status 304 and a null body and costs no rate limit. */
  rest(path: string, options: { etag?: string | null } = {}): Promise<RestResult> {
    return this.send('GET', path, undefined, options.etag ?? null);
  }

  private send(method: string, path: string, body?: string, etag: string | null = null): Promise<RestResult> {
    // Serialize: each request starts only after the previous one settled.
    const run = this.chain.then(() => this.sendNow(method, path, body, etag));
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async sendNow(method: string, path: string, body: string | undefined, etag: string | null): Promise<RestResult> {
    const now = this.opts.now();
    if (this.limit && this.limit.remaining < this.opts.minRemaining && this.limit.resetAt > now) {
      throw new GitHubError('RATE_LIMITED', 'primary rate limit nearly exhausted; waiting for reset', null, this.limit.resetAt);
    }
    const headers: Record<string, string> = {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${this.token}`,
      'user-agent': this.opts.userAgent,
      'x-github-api-version': '2022-11-28',
    };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (etag) headers['if-none-match'] = etag;

    this.inFlight += 1;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    this.requestCount += 1;
    let res: ResponseLike;
    try {
      res = await this.opts.fetch(`${this.opts.baseUrl}${path}`, { method, headers, ...(body !== undefined ? { body } : {}) });
    } catch {
      // Never forward the underlying error text: it can carry request details.
      throw new GitHubError('UNAVAILABLE', 'network error contacting GitHub');
    } finally {
      this.inFlight -= 1;
    }

    this.readRateHeaders(res.headers);
    const status = res.status;
    if (status === 304) return { status, body: null, etag };
    if (status === 401) throw new GitHubError('AUTH_FAILED', 'GitHub rejected the access token', status);
    if (status === 403 || status === 429) {
      const retryAt = this.retryAtFrom(res.headers);
      const remaining = res.headers.get('x-ratelimit-remaining');
      if (retryAt || remaining === '0' || status === 429) {
        throw new GitHubError('RATE_LIMITED', 'GitHub rate limit', status, retryAt ?? this.fallbackRetry());
      }
      throw new GitHubError('AUTH_FAILED', 'GitHub forbade the request', status);
    }
    if (status >= 500) throw new GitHubError('UNAVAILABLE', `GitHub returned ${status}`, status);
    if (status < 200 || status >= 300) throw new GitHubError('BAD_RESPONSE', `unexpected status ${status}`, status);
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      throw new GitHubError('BAD_RESPONSE', 'response body is not JSON', status);
    }
    return { status, body: json, etag: res.headers.get('etag') };
  }

  private readRateHeaders(h: HeadersLike): void {
    const remaining = Number(h.get('x-ratelimit-remaining'));
    const reset = Number(h.get('x-ratelimit-reset'));
    if (h.get('x-ratelimit-remaining') !== null && Number.isFinite(remaining) && Number.isFinite(reset)) {
      this.limit = { remaining, resetAt: new Date(reset * 1000) };
    }
  }

  /** `retry-after` (seconds) wins over `x-ratelimit-reset` when GitHub sends both. */
  private retryAtFrom(h: HeadersLike): Date | null {
    const ra = h.get('retry-after');
    if (ra !== null && Number.isFinite(Number(ra))) return new Date(this.opts.now().getTime() + Number(ra) * 1000);
    if (h.get('x-ratelimit-remaining') === '0') {
      const reset = Number(h.get('x-ratelimit-reset'));
      if (Number.isFinite(reset)) return new Date(reset * 1000);
    }
    return null;
  }

  /** GitHub: with no header, wait at least a minute on a secondary limit. */
  private fallbackRetry(): Date {
    return new Date(this.opts.now().getTime() + 60_000);
  }
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
