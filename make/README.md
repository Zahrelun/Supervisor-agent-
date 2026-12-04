# make/

Reference blueprints for the Make.com scenarios built for this project. This branch contains local safety edits that require separate review before import. Blueprints here are reference copies with connection IDs replaced by placeholders. They contain no credentials.

| File | Make scenario id | Schedule | State |
|---|---|---|---|
| `lead-finder.blueprint.json` | 7177018 | Daily 08:00 | Built, inactive, never run |
| `viral-content-engine.blueprint.json` | 7193742 | Every 15 minutes | Built, inactive, never run |

Make team: "My Team" (id 2270454), organization "U see it LLC".

## Connections each scenario needs (the owner signs in to these inside Make)

- Lead Finder: Reddit, Google Sheets, Zoho Mail (admin@useeitllc.com). Claude's `simpleTextPrompt` needs no connection. The blueprint fixes the action to Zoho `createDraft` and both addresses to the internal reviewer. OAuth authorization includes sending capability, so the module boundary is required. The regression suite rejects other Zoho actions and dynamic recipient or operation mapping. The engine has no Make mail dispatcher.
- Viral Content Engine: Zoho Mail, Anysite and Google Sheets. The local blueprint omits the Buffer queue module. Map the spreadsheet to an owner-approved review destination before use.

## Rules

- Do not paste real connection IDs, tokens or webhook URLs into this folder.
- If a blueprint changes in Make, re-export it here and note the change in HANDOFF.md.
- Keep scenarios inactive until BLOCKERS.md B-003 is cleared and a test run is recorded in TEST_RESULTS.md.
