import type { Request } from 'express';

/** The authenticated principal attached to a request by an auth guard. */
export interface RequestPrincipal {
  userId: string;
  email: string;
}

// Express 5 types a parameter as possibly a list, which only wildcard routes produce.
export interface AuthedRequest extends Request<Record<string, string>> {
  user?: RequestPrincipal;
}
