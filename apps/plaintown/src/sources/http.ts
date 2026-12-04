// Fetching with a time limit. Every source goes through here, so tests can
// hand in a pretend fetch.

export type Fetcher = (url: string, init?: { headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export const defaultFetch: Fetcher = (url, init) => fetch(url, init);

export class SourceError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

export async function getText(fetcher: Fetcher, url: string, timeoutMs = 15_000, headers?: Record<string, string>): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SourceError('It took too long to answer.')), timeoutMs);
  });
  try {
    const res = await Promise.race([fetcher(url, headers ? { headers } : undefined), timeout]);
    if (!res.ok) throw new SourceError(res.status === 404 ? 'Nothing is at that address.' : res.status === 401 || res.status === 403 ? 'The site refused the request.' : `The site answered with an error (${res.status}).`, res.status);
    return await res.text();
  } catch (e) {
    if (e instanceof SourceError) throw e;
    throw new SourceError('Could not reach it. Check the connection or the address.');
  } finally {
    if (timer) clearTimeout(timer);
  }
}
