import { Outlet, createFileRoute } from '@tanstack/react-router';
import { LocalWorkspace } from '~/app/workspace';

export const Route = createFileRoute('/sample')({
  component: () => (
    <LocalWorkspace which='sample' base='/sample'>
      <Outlet />
    </LocalWorkspace>
  )
});
