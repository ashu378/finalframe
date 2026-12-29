import { getCurrentUser } from '@/lib/guards';
import { InputError } from '@/lib/social/campaign';
import { socialAction } from '@/lib/social/zernio';

export const maxDuration = 120;

export async function POST(request: Request) {
    const reply = (data: unknown, status = 200) =>
        Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
    if (
        request.headers.get('origin') !== new URL(request.url).origin ||
        request.headers.get('content-type')?.split(';')[0] !== 'application/json'
    )
        return reply({ error: 'Use Social studio in Final Frame.' }, 403);
    if (!(await getCurrentUser()))
        return reply(
            { error: 'Sign in to Final Frame to connect accounts. Your local draft is still here.' },
            401,
        );
    try {
        const raw = await request.text();
        if (raw.length > 36000) return reply({ error: 'This request is too large.' }, 413);
        const { key, command } = JSON.parse(raw);
        return reply(await socialAction(command, key));
    } catch (error) {
        return error instanceof InputError
            ? reply({ error: error.message }, 400)
            : reply(
                  {
                      error: 'The connection was interrupted. Check your Zernio queue and rules before retrying.',
                  },
                  502,
              );
    }
}
