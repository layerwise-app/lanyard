import { createFileRoute } from '@tanstack/react-router';
import { SpacePages } from '~/app/Shell';
import { pageTitle, readSearch } from '~/app/search';
import { config } from '~/lanyard.config';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/chart/$')({
  validateSearch: readSearch,
  head: ({ params }) => seo({ title: pageTitle(params._splat, `Your chart in ${config.name}`), noindex: true }),
  component: () => <SpacePages path={Route.useParams()._splat ?? ''} search={Route.useSearch()} />
});
