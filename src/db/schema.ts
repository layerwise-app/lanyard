import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex
} from 'drizzle-orm/sqlite-core';
import type { Op } from '~/org/ops';
import type { SheetStatus } from '~/org/sheet';
import type { Leave, Meet, MemberRole, Patch, Place } from '~/org/types';

// Better Auth tables. After adding an auth plugin, run
// `pnpm run auth:generate --yes`, copy only its new tables and columns from the
// generated `auth-schema.ts` into this section, then delete that file.

export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' })
    .notNull()
    .default(false),
  image: text('image'),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .notNull()
    .$defaultFn(() => new Date()),
  role: text('role'),
  banned: integer('banned', { mode: 'boolean' }).default(false),
  banReason: text('ban_reason'),
  banExpires: integer('ban_expires', { mode: 'timestamp' })
});

export const session = sqliteTable('session', {
  id: text('id').primaryKey(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  token: text('token').notNull().unique(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  impersonatedBy: text('impersonated_by')
});

export const account = sqliteTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: integer('access_token_expires_at', {
    mode: 'timestamp'
  }),
  refreshTokenExpiresAt: integer('refresh_token_expires_at', {
    mode: 'timestamp'
  }),
  scope: text('scope'),
  password: text('password'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull()
});

export const verification = sqliteTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(
    () => new Date()
  ),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).$defaultFn(
    () => new Date()
  )
});

// Lanyard's own tables. Every chart record belongs to 1 company, and its key
// is the company plus its ID: IDs are made in the browser, so 1 company's ID
// can never reach into another's.

const inCompany = () =>
  text('company_id')
    .notNull()
    .references(() => company.id, { onDelete: 'cascade' });

export const company = sqliteTable('company', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  places: text('places', { mode: 'json' }).$type<Place[]>().notNull(),
  /** Number of the last change. Also stops 2 people saving over each other. */
  seq: integer('seq').notNull().default(0),
  /** What an upload already kept, so a repeated sign-up doesn't double it. */
  uploadKey: text('upload_key').unique(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull()
});

export const member = sqliteTable(
  'member',
  {
    id: text('id').primaryKey(),
    companyId: inCompany(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role').$type<MemberRole>().notNull(),
    /** The person in the chart who this account belongs to, or ''. */
    personId: text('person_id').notNull().default(''),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull()
  },
  (t) => [
    uniqueIndex('member_company_user_idx').on(t.companyId, t.userId),
    index('member_user_idx').on(t.userId)
  ]
);

export const person = sqliteTable(
  'person',
  {
    companyId: inCompany(),
    id: text('id').notNull(),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    job: text('job').notNull(),
    ask: text('ask', { mode: 'json' }).$type<string[]>().notNull(),
    place: text('place').notNull(),
    hours: text('hours').notNull(),
    start: text('start').notNull(),
    languages: text('languages', { mode: 'json' }).$type<string[]>().notNull(),
    email: text('email').notNull(),
    phone: text('phone').notNull(),
    birthday: text('birthday').notNull(),
    leave: text('leave', { mode: 'json' }).$type<Leave>(),
    employeeId: text('employee_id').notNull(),
    photo: text('photo').notNull(),
    photoAlt: text('photo_alt').notNull(),
    meet: text('meet', { mode: 'json' }).$type<Meet[]>().notNull()
  },
  (t) => [primaryKey({ columns: [t.companyId, t.id] })]
);

export const team = sqliteTable(
  'team',
  {
    companyId: inCompany(),
    id: text('id').notNull(),
    name: text('name').notNull(),
    parentId: text('parent_id').notNull(),
    leadId: text('lead_id').notNull(),
    about: text('about').notNull(),
    order: integer('sort_order').notNull(),
    floor: text('floor').notNull(),
    interim: text('interim').notNull()
  },
  (t) => [primaryKey({ columns: [t.companyId, t.id] })]
);

export const role = sqliteTable(
  'role',
  {
    companyId: inCompany(),
    id: text('id').notNull(),
    teamId: text('team_id').notNull(),
    title: text('title').notNull()
  },
  (t) => [primaryKey({ columns: [t.companyId, t.id] })]
);

/** Who holds which role. 1 person can hold 2, and 1 role can have 9 people. */
export const seat = sqliteTable(
  'seat',
  {
    companyId: inCompany(),
    id: text('id').notNull(),
    roleId: text('role_id').notNull(),
    personId: text('person_id').notNull(),
    main: integer('main', { mode: 'boolean' }).notNull(),
    order: integer('sort_order').notNull()
  },
  (t) => [primaryKey({ columns: [t.companyId, t.id] })]
);

export const openJob = sqliteTable(
  'open_job',
  {
    companyId: inCompany(),
    id: text('id').notNull(),
    teamId: text('team_id').notNull(),
    title: text('title').notNull(),
    note: text('note').notNull(),
    since: text('since').notNull(),
    order: integer('sort_order').notNull()
  },
  (t) => [primaryKey({ columns: [t.companyId, t.id] })]
);

export const reportingLine = sqliteTable(
  'reporting_line',
  {
    companyId: inCompany(),
    id: text('id').notNull(),
    from: text('from_id').notNull(),
    to: text('to_id').notNull(),
    kind: text('kind').notNull(),
    note: text('note').notNull()
  },
  (t) => [
    primaryKey({ columns: [t.companyId, t.id] }),
    // The database itself refuses a second main boss.
    uniqueIndex('reporting_line_main_idx')
      .on(t.companyId, t.from)
      .where(sql`${t.kind} = 'main'`)
  ]
);

export const fieldLevel = sqliteTable(
  'field_level',
  {
    companyId: inCompany(),
    id: text('id').notNull(),
    level: text('level').notNull()
  },
  (t) => [primaryKey({ columns: [t.companyId, t.id] })]
);

/** Who changed what, when, and what was there before. Big imports take several
 * rows with the same number. */
export const change = sqliteTable(
  'change',
  {
    companyId: inCompany(),
    seq: integer('seq').notNull(),
    part: integer('part').notNull(),
    id: text('id').notNull(),
    /** ISO time, so days compare as text. */
    at: text('at').notNull(),
    byId: text('by_id').notNull(),
    by: text('by_name').notNull(),
    say: text('say').notNull(),
    patches: text('patches', { mode: 'json' }).$type<Patch[]>().notNull(),
    undoes: text('undoes').notNull().default(''),
    undoneBy: text('undone_by').notNull().default('')
  },
  (t) => [
    primaryKey({ columns: [t.companyId, t.seq, t.part] }),
    index('change_company_at_idx').on(t.companyId, t.at)
  ]
);

export const sheet = sqliteTable(
  'sheet',
  {
    id: text('id').primaryKey(),
    companyId: inCompany(),
    name: text('name').notNull(),
    note: text('note').notNull(),
    byId: text('by_id').notNull(),
    by: text('by_name').notNull(),
    status: text('status').$type<SheetStatus>().notNull(),
    realOn: text('real_on').notNull().default(''),
    /** Admin who chose the day. */
    plannedBy: text('planned_by').notNull().default(''),
    held: text('held').notNull().default(''),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull()
  },
  (t) => [index('sheet_company_idx').on(t.companyId, t.status)]
);

export const sheetChange = sqliteTable(
  'sheet_change',
  {
    sheetId: text('sheet_id')
      .notNull()
      .references(() => sheet.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    order: integer('sort_order').notNull(),
    op: text('op', { mode: 'json' }).$type<Op>().notNull()
  },
  (t) => [primaryKey({ columns: [t.sheetId, t.id] })]
);

export const sheetShare = sqliteTable(
  'sheet_share',
  {
    sheetId: text('sheet_id')
      .notNull()
      .references(() => sheet.id, { onDelete: 'cascade' }),
    memberId: text('member_id')
      .notNull()
      .references(() => member.id, { onDelete: 'cascade' })
  },
  (t) => [primaryKey({ columns: [t.sheetId, t.memberId] })]
);

/** A link for outsiders. */
export const link = sqliteTable(
  'link',
  {
    id: text('id').primaryKey(),
    companyId: inCompany(),
    /** 128 random bits. */
    token: text('token').notNull().unique(),
    name: text('name').notNull(),
    teams: text('teams', { mode: 'json' }).$type<string[]>().notNull(),
    on: integer('is_on', { mode: 'boolean' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull()
  },
  (t) => [index('link_company_idx').on(t.companyId)]
);

export const invitation = sqliteTable(
  'invitation',
  {
    id: text('id').primaryKey(),
    companyId: inCompany(),
    /** Only a hash is kept, so a copy of the database opens nothing. */
    tokenHash: text('token_hash').notNull().unique(),
    email: text('email').notNull(),
    role: text('role').$type<MemberRole>().notNull(),
    personId: text('person_id').notNull().default(''),
    byName: text('by_name').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
    usedAt: integer('used_at', { mode: 'timestamp' })
  },
  (t) => [index('invitation_company_idx').on(t.companyId)]
);

/** Emails sent per day, for the daily limit. */
export const emailDay = sqliteTable('email_day', {
  day: text('day').primaryKey(),
  count: integer('count').notNull()
});
