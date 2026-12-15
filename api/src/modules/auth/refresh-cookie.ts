import { CookieOptions, Request, Response } from 'express';

export const REFRESH_COOKIE = 'refresh_token';

/** httpOnly: JS can't read it. strict + path: only sent to /auth/* on this site. */
function cookieOptions(secure: boolean): CookieOptions {
  return { httpOnly: true, secure, sameSite: 'strict', path: '/auth' };
}

export function setRefreshCookie(
  res: Response,
  token: { value: string; expiresAt: Date },
  secure: boolean,
): void {
  res.cookie(REFRESH_COOKIE, token.value, {
    ...cookieOptions(secure),
    expires: token.expiresAt,
  });
}

export function clearRefreshCookie(res: Response, secure: boolean): void {
  res.clearCookie(REFRESH_COOKIE, cookieOptions(secure));
}

export function readRefreshCookie(req: Request): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[REFRESH_COOKIE];
  return typeof value === 'string' ? value : undefined;
}
