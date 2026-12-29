import { createFileRoute } from '@tanstack/react-router';
import { SpacePages } from '~/app/Shell';
import { readSearch } from '~/app/search';

export const Route = createFileRoute('/dashboard/$companyId/$')({
  validateSearch: readSearch,
  component: () => <SpacePages path={Route.useParams()._splat ?? ''} search={Route.useSearch()} />
});
