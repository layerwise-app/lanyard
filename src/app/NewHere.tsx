import { Face } from '~/components/Face';
import { Button } from '~/components/ui/button';
import { sayDay, today } from '~/org/dates';
import { indexOf } from '~/org/query';
import { firstName, plural } from '~/org/text';
import { Page, SpaceLink } from './bits';
import { MeetList } from './PersonPage';
import { useSpace } from './workspace';

const monthName = (month: string) => new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-15T00:00:00Z`));

/** Who started this month, and who they should meet first. */
export function NewHere() {
  const space = useSpace();
  const { chart } = space;
  const index = indexOf(chart);
  const now = today(chart.company.company?.places[0]?.tz);
  const month = now.slice(0, 7);
  const all = Object.values(chart.person).filter((person) => person.start);
  const list = all.filter((person) => person.start.startsWith(month)).sort((a, b) => a.start.localeCompare(b.start));
  const before = all.filter((person) => person.start < `${month}-01`).sort((a, b) => b.start.localeCompare(a.start)).slice(0, 6);
  return (
    <Page title='New here' about={list.length ? `${plural(list.length, 'person', 'people')} started in ${monthName(month)}. Say hello.` : `Nobody has started in ${monthName(month)} so far.`}>
      <div className='flex flex-col gap-14'>
        {list.map((person) => {
          const boss = index.nameOf(index.managerOf(person.id));
          return (
            <article key={person.id} className='grid gap-x-8 gap-y-6 border-t-2 border-navy pt-6 md:grid-cols-[15rem_1fr]'>
              <Face person={person} base={space.photoBase} pixels={240} className='w-full max-md:max-w-56' alt={person.photo ? person.photoAlt || `Portrait of ${person.name}` : ''} />
              <div className='min-w-0'>
                <h2 className='display-2 break-words'><SpaceLink to={`people/${person.id}`} className='underline-offset-4 hover:underline'>{person.name}</SpaceLink></h2>
                <p className='mt-2 text-lg'><strong className='font-semibold'>{index.titleOf(person.id)}</strong>, {index.teamOf(person.id)?.name}. {person.start > now ? 'Starts' : 'Started'} {sayDay(person.start)}.</p>
                {person.job ? <p className='mt-3 text-lg text-pretty'>“{person.job}”</p> : null}
                <h3 className='mt-6 mb-2 font-sans text-base font-semibold'>{person.meet.length ? `People ${firstName(person.name)} should meet${boss ? `, chosen by ${boss}` : ''}` : ''}</h3>
                {person.meet.length ? <MeetList id={person.id} /> : (
                  <div className='flex flex-wrap items-center gap-4'>
                    <p className='text-slate'>{boss || 'Their manager'} hasn’t written a list of people to meet yet.</p>
                    {space.can({ op: 'editPerson', id: person.id, set: { meet: [] } }) ? <Button asChild size='sm' look='line'><SpaceLink to={`people/${person.id}`}>Write it on their page</SpaceLink></Button> : null}
                  </div>
                )}
              </div>
            </article>
          );
        })}
        {before.length ? (
          <section>
            <h2 className='display-3 mb-3'>Started before that</h2>
            <ul>
              {before.map((person) => (
                <li key={person.id} className='border-t border-line last:border-b'>
                  <SpaceLink to={`people/${person.id}`} className='flex items-center gap-4 py-2 hover:bg-fog'>
                    <Face person={person} base={space.photoBase} className='size-12' />
                    <span><strong className='font-display font-normal'>{person.name}</strong><span className='block text-[15px] text-slate'>{index.titleOf(person.id)}, since {sayDay(person.start)}</span></span>
                  </SpaceLink>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {!all.length ? <p className='max-w-xl text-lg text-slate'>Lanyard fills this page from start dates. Add a “Start date” column to your list, or write the date on somebody’s page.</p> : null}
      </div>
    </Page>
  );
}
