type LocalRequest = { headers: { host?: string; origin?: string } };
type LocalResponse = { status(code: number): { json(value: unknown): void } };

export function isLocalHost(host: string | undefined): boolean {
  if (!host || /[@/\\?#\s]/.test(host)) return false;
  try {
    const url = new URL(`http://${host}`);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return false;
    const name = url.hostname.toLowerCase();
    return ['localhost', '127.0.0.1', '[::1]'].includes(name);
  } catch {
    return false;
  }
}

export function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  const port = process.env.WEB_PORT || '5173';
  const configured = (process.env.WEB_ORIGINS || '').split(',').map((item) => item.trim()).filter(Boolean);
  return [...configured, `http://localhost:${port}`, `http://127.0.0.1:${port}`, `http://[::1]:${port}`].includes(origin);
}

export function localAccessMiddleware(request: LocalRequest, response: LocalResponse, next: () => void) {
  if (!isLocalHost(request.headers.host) || !isAllowedOrigin(request.headers.origin)) {
    response.status(403).json({ success: false, error: { code: 'Forbidden', message: 'This API only accepts trusted local requests' } });
    return;
  }
  next();
}
