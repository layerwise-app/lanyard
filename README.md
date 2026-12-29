<a href="https://layerwise.app"><img src="https://layerwise.app/powered-by.png" alt="Powered by Layerwise" width="174" height="28"></a>

# Lanyard

An org chart and people directory drawn like a ship's deck plan, for companies
that have outgrown "just ask Priya". Paste a list from a spreadsheet and get a
chart in 1 minute. Every team is a room with walls, as big as the team.

- **Deck plan and tree.** See the whole company on 1 screen, zoom in until a
  room opens to its people, or press T for a classic tree.
- **Who do I ask?** Type "refund" and the plan goes dark except for the people
  who answer, each with the reason. It works with rules, not AI.
- **What if.** Move people and teams on a transparent sheet, see what would
  change, then share it, make it real on a date, or throw it away.
- **Chain of 2.** Choose any 2 people and see how they work together.

Everything works in the browser without an account. An account saves the chart
online and shares it.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm install` | Installs the packages |
| `pnpm db:migrate` | Prepares the local database |
| `pnpm dev` | Starts the app (inside Layerwise, Layerwise starts it for you) |
| `pnpm check-types`, `pnpm lint`, `pnpm test` | The checks |
| `pnpm build` | Checks types and builds for Cloudflare Workers |
| `pnpm db:generate --name <name>` | Writes a migration after a change in `src/db/schema.ts` |

## Change the name, colors, fonts, and limits

`src/lanyard.config.ts` holds the name, colors, fonts, limits, who sees which
field at first, and which parts of the app are on. The screen, pictures,
slides, and emails follow it. The same colors for CSS are in
`src/styles/design-system.css`; a test fails when the 2 files differ.

## Change the sample company

Tolliver Ferries is 3 spreadsheets in `src/sample/`. Open them in any
spreadsheet app and save them as CSV (UTF-8), or edit them as text. The
landing page, the plan, the tree, the directory, search, and the exports all
read them. If a file has a mistake, such as a team that doesn't exist, `pnpm
test` names the row.

Then open Settings in the sample and click "Reset the sample": a browser that
already moved somebody keeps its own copy until then.

### Replace a person

In `people.csv`, change the person's row. Keep the `ID`, because other rows
point to it.

| Column | What it holds |
| --- | --- |
| ID | A short word, used in the page address and in other rows |
| Name, Job title | As they should be shown |
| Team | The name of a team in `teams.csv` |
| Boss, Dotted-line boss | The ID of a person. The dotted line is for a second boss |
| Second team, Second job title | For somebody with 2 roles |
| Kind | `employee`, `seasonal`, or `contractor` |
| Portrait | A portrait ID such as `p07`, or empty for a signal flag with initials |
| Place | A place from the list at the top of `src/sample/index.ts`, which gives it a time zone |
| Working hours, Languages, Email, Mobile number | Languages are separated by semicolons |
| Start date | `2024-05-14`, or `month-04` for the 4th of this month |
| Birthday | Month and day: `05-15` |
| On leave until, Covered by | A date or `today+40`, and the ID of the person who covers |
| Ask me about | What they answer, separated by semicolons. "Who do I ask?" reads this |
| Job in their own words | 1 or 2 sentences |

For a new portrait, save a square picture as `public/portraits/<id>-96.webp`,
`-240.webp`, and `-640.webp` (the number is its width in pixels) and add its
source, author, license, and a description to `src/sample/portraits.json`.

### Add a team

Add a row to `teams.csv`: a new `ID`, the `Name`, the team it is `Part of`, the
ID of its `Lead`, and a sentence `About` it. `Floor color` is `white`,
`yellow`, `navy`, or `red`; leave it empty to take the color of the team above.
`Lead filling in since` marks a lead who only helps out. Then write the name of
the team in the `Team` column of the people who belong to it. The lead can stay
in another team.

### Open jobs

Each row of `open-jobs.csv` holds a place in the plan until somebody takes it.

## How it works

- `src/org/`: the chart itself. Teams, people, roles, reporting lines, open
  jobs, and every change to them are plain data shared by the browser, the
  server, and the tests. Each change keeps who, when, and what was there before.
- `src/draw/`: lays out and draws the plan and the tree, on screen and in files.
- `src/export/`: PDF, PNG, SVG, PowerPoint, and CSV.
- `src/app/`: the pages.
- `src/server/`: every action, in 1 object. Each checks the person's role and
  removes what they may not see before anything leaves the server.
- `src/db/schema.ts`: the tables. `drizzle/` is generated; don't edit it.
- `tests/`: the rules above, run against a real SQLite database.

Email is counted in the database and stops at 80 a day. When an email can't go
out, the action is saved anyway and the page shows the link to pass on. A sheet
planned for a day becomes real the next time somebody opens the chart on or
after that day; there are no scheduled tasks.

## Fonts

[Special Gothic and Special Gothic Expanded](https://github.com/AlistairMcCready/Special-Gothic)
by Alistair McCready, under the SIL Open Font License 1.1. The files and the
license are in `public/fonts/`. PowerPoint files use Arial, because most
computers don't have these fonts.

## Portraits

Everybody at Tolliver Ferries is made up. The portraits are stock photos of
people who have nothing to do with the company, its jobs, or the words next to
their picture. All were cropped to a square, evened out in color, and saved as
WebP in `public/portraits/`.

Licenses: [CC0](https://creativecommons.org/publicdomain/zero/1.0/),
[CC BY 2.0](https://creativecommons.org/licenses/by/2.0/), and the
[Burst license](https://www.shopify.com/stock-photos/licenses/shopify-some-rights-reserved),
which doesn't allow selling the photos or using them for another photo service.

| File | Used for | Source | Author | License |
| --- | --- | --- | --- | --- |
| p01 | Gus Tolliver | [Burst](https://www.shopify.com/stock-photos/photos/white-bearded-man-looking-to-side) | Matthew Henry | Burst license (some rights reserved) |
| p02 | Eleanor Tran | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Women_In_Tech_-_14_%2822344398360%29.jpg) | WOCinTech Chat | CC BY 2.0 |
| p03 | Tomás Reyes-Holm | [Burst](https://www.shopify.com/stock-photos/photos/portrait-of-a-young-adult-resting-their-arm-on-chair) | Tenille K Campbell | Burst license (some rights reserved) |
| p04 | Bruna Carvalho | [Burst](https://www.shopify.com/stock-photos/photos/young-woman-portrait-natural-light) | Sarah Pflug | Burst license (some rights reserved) |
| p05 | Harlan Whitcomb | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Man_in_denim_jacket_posing_%28Unsplash%29.jpg) | Brooke Cagle | CC0 1.0 |
| p06 | Ingrid Sørlie | [Burst](https://www.shopify.com/stock-photos/photos/woman-with-arms-crossed-smiling) | Pegleess Barrios | Burst license (some rights reserved) |
| p07 | Hollis Baptiste | [Burst](https://www.shopify.com/stock-photos/photos/portrait-of-store-owner-in-his-store) | Matthew Henry | Burst license (some rights reserved) |
| p08 | Simone Archambault | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Smiling_woman_by_a_window_%28Unsplash_NoRsyXmHGpI%29.jpg) | Brooke Cagle | CC0 1.0 |
| p09 | Callum Reid | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Gray-haired_man_portrait_%28Unsplash%29.jpg) | Foto Sushi | CC0 1.0 |
| p10 | Leilani Kahale | [Burst](https://www.shopify.com/stock-photos/photos/woman-in-grey-sweater-smiles-and-leans-against-a-railing) | Pegleess Barrios | Burst license (some rights reserved) |
| p11 | Santiago Vela | [Burst](https://www.shopify.com/stock-photos/photos/construction-worker-safety-gear) | Shopify Partners | CC0 1.0 |
| p12 | Solveig Aune | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Smiling_woman_with_a_phone_%28Unsplash%29.jpg) | rawpixel.com | CC0 1.0 |
| p13 | Patrick Mwangi | [Burst](https://www.shopify.com/stock-photos/photos/professional-man-portrait) | Matthew Henry | Burst license (some rights reserved) |
| p14 | Tanvi Deshmukh | [Burst](https://www.shopify.com/stock-photos/photos/local-store-owner-stands-proud) | Matthew Henry | Burst license (some rights reserved) |
| p15 | Joel Kangas | [Burst](https://www.shopify.com/stock-photos/photos/portrait-young-man-smiling) | Shopify Partners | CC0 1.0 |
| p16 | Bettina Krol | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Women_In_Tech_-_48_%2822518834462%29.jpg) | WOCinTech Chat | CC BY 2.0 |
| p17 | Devon Achterberg | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Man_vanguard_glasses_outdoors_%28Unsplash%29.jpg) | Seth Doyle | CC0 1.0 |
| p18 | Ruth Tolliver | [Burst](https://www.shopify.com/stock-photos/photos/grinning-woman) | Matthew Henry | Burst license (some rights reserved) |
| p19 | Bo Nakagawa | [Burst](https://www.shopify.com/stock-photos/photos/young-man-with-blue-eyes-portrait) | Samantha Hurley | Burst license (some rights reserved) |
| p20 | Wren Halvorsen | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Smith_Mountain_Lake_redhead_%28Unsplash%29.jpg) | Christopher Harris | CC0 1.0 |
| p21 | Omar Haddad | [Nappy](https://nappy.co/photo/pK68RmDfek2_L-YhG9Q5I) | @c0fbf559 (Nappy user) | CC0 1.0 |
| p22 | Keiko Yamashiro | [Burst](https://www.shopify.com/stock-photos/photos/smiling-office-presentation) | Sarah Pflug | Burst license (some rights reserved) |
| p23 | Tobias Lindqvist | [Burst](https://www.shopify.com/stock-photos/photos/man-in-a-grey-sweater-looks-into-the-camera) | Avelino Calvar Martinez | Burst license (some rights reserved) |
| p24 | Nell Farraday | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Laughing_in_Journey_t-shirt_%28Unsplash%29.jpg) | Brooke Cagle | CC0 1.0 |
| p25 | Marcus Bell | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Man_standing_on_street_%28Unsplash%29.jpg) | Chelsea Ferenando | CC0 1.0 |
| p26 | Priya Nair | [Burst](https://www.shopify.com/stock-photos/photos/woman-holds-her-lapels-and-looks-at-camera) | Tenille K Campbell | Burst license (some rights reserved) |
| p27 | Cooper Dahl | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Hungary_%28Unsplash_lCVP-lu0kxk%29.jpg) | Norman Toth | CC0 1.0 |
| p28 | Judith Rasmussen | [Burst](https://www.shopify.com/stock-photos/photos/woman-smiles-and-leans-on-a-large-tree) | Avelino Calvar Martinez | Burst license (some rights reserved) |
| p29 | Bernard Kowalczyk | [Burst](https://www.shopify.com/stock-photos/photos/friendly-smiling-man) | Matthew Henry | Burst license (some rights reserved) |
| p30 | Amara Diallo | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Women_In_Tech_-_76_%2822344383088%29.jpg) | WOCinTech Chat | CC BY 2.0 |
| p31 | Yusuf Demir | [Burst](https://www.shopify.com/stock-photos/photos/man-poses-in-style-at-edge-of-bed) | Matthew Henry | Burst license (some rights reserved) |
| p32 | Carla Bianchi | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Burnt_sunshine_%28Unsplash%29.jpg) | Christiana Rivers | CC0 1.0 |
| p33 | Stellan Moe | [Burst](https://www.shopify.com/stock-photos/photos/bearded-young-man) | Matthew Henry | CC0 1.0 |
| p34 | Renata Silva | [Burst](https://www.shopify.com/stock-photos/photos/a-barista-smiles-proudly-stood-in-her-cafe) | Matthew Henry | Burst license (some rights reserved) |
| p35 | Trent Abernathy | [Nappy](https://nappy.co/photo/Hx-Zcr9LU-cLHi7ysIyMm) | NappyStock | CC0 1.0 |
| p36 | Noor Rahimi | [Burst](https://www.shopify.com/stock-photos/photos/business-woman-with-arms-crossed) | Matthew Henry | Burst license (some rights reserved) |
| p37 | Andre Whitlock | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Sitting_And_Smiling_%28Unsplash%29.jpg) | Brooke Cagle | CC0 1.0 |
| p38 | Maya Okonkwo | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Women_In_Tech_-_53_%2822344625928%29.jpg) | WOCinTech Chat | CC BY 2.0 |
| p39 | Hyun-woo Park | [Burst](https://www.shopify.com/stock-photos/photos/man-in-blue-jacket) | Shopify Photos | CC0 1.0 |
| p41 | Isaiah Monroe | [Burst](https://www.shopify.com/stock-photos/photos/professional-man-smiling) | Matthew Henry | Burst license (some rights reserved) |
| p42 | Diego Fuentes | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Man_with_crossed_arms_%28Unsplash%29.jpg) | Warren Wong | CC0 1.0 |
| p43 | Vincent Okoro | [Nappy](https://nappy.co/photo/5ChqIJeCtA5-GcyU8IyIz) | NappyStock | CC0 1.0 |
