# make/

Exports of the Make.com scenarios built for this project. Blueprints here are reference copies with connection IDs replaced by placeholders. They contain no credentials.

| File | Make scenario id | Schedule | State |
|---|---|---|---|
| `lead-finder.blueprint.json` | 7177018 | Daily 08:00 | Built, inactive, never run |
| `viral-content-engine.blueprint.json` | 7193742 | Every 15 minutes | Built, inactive, never run |

Make team: "My Team" (id 2270454), organization "U see it LLC".

## Connections each scenario needs (the owner signs in to these inside Make)

- Lead Finder: Reddit, Google Sheets, Zoho Mail (admin@useeitllc.com). Claude's `simpleTextPrompt` needs no connection.
- Viral Content Engine: Zoho Mail, Anysite, Buffer (a Buffer connection already exists in the account), Google Sheets. Choose the Buffer profiles and the spreadsheet inside Make.

## Rules

- Do not paste real connection IDs, tokens or webhook URLs into this folder.
- If a blueprint changes in Make, re-export it here and note the change in HANDOFF.md.
- Keep scenarios inactive until BLOCKERS.md B-003 is cleared and a test run is recorded in TEST_RESULTS.md.
