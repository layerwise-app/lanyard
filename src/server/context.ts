import { env } from 'cloudflare:workers';
import { getRequest } from '@tanstack/react-start/server';
import { db } from '~/db';
import { auth } from '~/lib/auth';
import type { Ctx } from './service';

/** The real database, email, storage, and signed-in user of this request. */
export async function requestContext(): Promise<Ctx> {
  const request = getRequest();
  const session = await auth.api.getSession({ headers: request.headers });
  const user = session?.user;
  return {
    db,
    user: user && !user.banned ? { id: user.id, name: user.name, email: user.email, emailVerified: user.emailVerified } : null,
    email: env.EMAIL,
    storage: env.STORAGE,
    origin: env.BETTER_AUTH_URL || new URL(request.url).origin,
    now: new Date()
  };
}
