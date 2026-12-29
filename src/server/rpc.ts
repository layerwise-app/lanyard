import { createServerFn } from '@tanstack/react-start';
import { OrgError } from '~/org/types';
import type { Action, Ctx, Service } from './service';

type Reply = { ok: true; json: string } | { ok: false; code: string; message: string };

/** Runs 1 action. Each action checks who is asking by itself. Only messages
 * written for people leave the server. */
async function answer(action: string, input: unknown): Promise<Reply> {
  const [{ service }, { requestContext }] = await Promise.all([import('./service'), import('./context')]);
  try {
    // Pictures are read through /api/photo, which can stream them.
    if (!Object.hasOwn(service, action) || action === 'readPhoto')
      throw new OrgError('action', 'Lanyard doesn’t know this action.');
    const run = service[action as Action] as (ctx: Ctx, input: unknown) => Promise<unknown>;
    return { ok: true, json: JSON.stringify((await run(await requestContext(), input ?? {})) ?? null) };
  } catch (error) {
    if (error instanceof OrgError) return { ok: false, code: error.code, message: error.message };
    console.error(`[lanyard] ${action}`, error);
    return { ok: false, code: 'server', message: 'Something went wrong on our side. Nothing was changed. Try again.' };
  }
}

const send = createServerFn({ method: 'POST' })
  .validator((data: { action: string; json: string }) => ({ action: String(data?.action), json: String(data?.json ?? '{}') }))
  .handler(({ data }) => {
    let input: unknown;
    try {
      input = JSON.parse(data.json);
    } catch {
      return { ok: false as const, code: 'input', message: 'This request can’t be read.' };
    }
    return answer(data.action === 'putPhoto' ? '' : data.action, input);
  });

const sendPhoto = createServerFn({ method: 'POST' })
  .validator((data: unknown) => {
    if (!(data instanceof FormData)) throw new Error('Choose a picture.');
    return { companyId: String(data.get('companyId')), personId: String(data.get('personId')), alt: String(data.get('alt') ?? ''), file: data.get('file') as Blob };
  })
  .handler(({ data }) => answer('putPhoto', data));

function open<T>(reply: Reply): T {
  if (reply.ok) return JSON.parse(reply.json) as T;
  throw new OrgError(reply.code, reply.message);
}

export type Result<A extends Action> = Awaited<ReturnType<Service[A]>>;

/** Calls 1 service action, from a loader or from the browser. */
export async function call<A extends Exclude<Action, 'readPhoto' | 'putPhoto'>>(action: A, input: Parameters<Service[A]>[1]): Promise<Result<A>> {
  let reply: Reply;
  try {
    reply = await send({ data: { action, json: JSON.stringify(input) } });
  } catch (error) {
    if (error instanceof OrgError) throw error;
    throw new OrgError('offline', 'Lanyard can’t be reached. Check your connection and try again.');
  }
  return open<Result<A>>(reply) as Result<A>;
}

export async function uploadPhoto(input: { companyId: string; personId: string; alt: string; file: Blob }): Promise<Result<'putPhoto'>> {
  const form = new FormData();
  for (const [key, value] of Object.entries(input)) form.set(key, value);
  return open(await sendPhoto({ data: form as never }));
}
