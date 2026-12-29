import { Outlet, createFileRoute } from '@tanstack/react-router';
import { LocalWorkspace } from '~/app/workspace';

export const Route = createFileRoute('/chart')({
  component: () => (
    <LocalWorkspace which='mine' base='/chart'>
      <Outlet />
    </LocalWorkspace>
  )
});
