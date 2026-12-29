import type { FieldKey, Level } from '~/org/types';

/** Name, colors, fonts, limits, and which parts are on. Change them here and
 * the screen, the exports, and the emails follow. */
export const config = {
  name: 'Lanyard',
  tagline: 'An org chart and people directory drawn like a deck plan.',

  /** Flat colors, used in the app, the pictures, the slides, and the emails.
   * `styles/design-system.css` holds the same values for CSS. */
  colors: {
    navy: '#0b1f3f',
    white: '#ffffff',
    yellow: '#ffc61a',
    red: '#cf2318',
    /** Small text on white. */
    slate: '#46536b',
    /** Quiet lines and disabled edges. */
    line: '#b9c1ce',
    /** The page around the ship. */
    fog: '#eef1f5'
  },

  fonts: {
    /** Names and headings. */
    display: 'Special Gothic Expanded',
    /** Everything else. */
    body: 'Special Gothic',
    /** Slides open on computers without these fonts, so they use this one. */
    slides: 'Arial'
  },

  limits: {
    people: 2000,
    importBytes: 5 * 1024 * 1024,
    photoBytes: 10 * 1024 * 1024,
    photoPixels: 640,
    /** A manager with more direct reports than this is pointed out. */
    reports: 12,
    emailsPerDay: 80,
    invitationDays: 7,
    changesShown: 200,
    text: { name: 80, title: 100, team: 60, job: 600, phrase: 60 }
  },

  /** Who sees each field until an admin changes it. */
  levels: {
    photo: 'everyone',
    job: 'everyone',
    ask: 'everyone',
    place: 'everyone',
    hours: 'everyone',
    start: 'everyone',
    languages: 'everyone',
    email: 'everyone',
    phone: 'managers',
    birthday: 'managers',
    leave: 'managers',
    employeeId: 'admins'
  } satisfies Record<FieldKey, Level>,

  /** Parts of the app. Turn 1 off and its tab and pages go away. */
  parts: {
    ask: true,
    chain: true,
    sheets: true,
    newHere: true,
    history: true,
    outsideLinks: true,
    templates: true
  }
};
