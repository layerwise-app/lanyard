import { createFileRoute } from '@tanstack/react-router';
import { OrgError } from '~/org/types';
import { requestContext } from '~/server/context';
import { service } from '~/server/service';

/** Portraits are private: every request is checked, and only the asking
 * browser may keep a copy. */
export const Route = createFileRoute('/api/photo/$companyId/$')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        try {
          const file = await service.readPhoto(await requestContext(), { companyId: params.companyId, photo: params._splat ?? '' });
          if (!file) return new Response('Not found', { status: 404 });
          return new Response(file.body, {
            headers: { 'content-type': file.contentType || 'image/webp', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'", 'x-robots-tag': 'noindex' }
          });
        } catch (error) {
          if (error instanceof OrgError) return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
          throw error;
        }
      }
    }
  }
});
