import { createFileRoute } from '@tanstack/react-router';
import { SpacePages } from '~/app/Shell';
import { pageTitle, readSearch } from '~/app/search';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/sample/$')({
  validateSearch: readSearch,
  head: ({ params }) => seo({ title: pageTitle(params._splat, `Tolliver Ferries, a sample company`), noindex: true }),
  component: () => <SpacePages path={Route.useParams()._splat ?? ''} search={Route.useSearch()} />
});
