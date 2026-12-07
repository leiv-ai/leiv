# Instrukser for KI-agenter som jobber i dette repoet

- Dette er Leiv, en norsk harness for KI-agenter (TypeScript, Node som angitt i package.json, React-grensesnitt i `ui/`).
- Alt brukerrettet innhold skal være på norsk. Koden bruker norske identifikatorer uten æøå. Se CONTRIBUTING.md.
- Kjør `npm run sjekk` og `npm test` etter endringer. Bygg med `npm run bygg`.
- Når du henter eller tilpasser noe andre har laget, dokumenter opphavet i samme endring. Følg «Gjenbruk fra andre» i CONTRIBUTING.md. Dette gjelder også små kodeutdrag og ikoner.
- `SYSTEM_PROMPT.md` er hovedinstruksen agentene i Leiv får. Plassholdere i `{krøllparentes}` fylles ut i `src/agent/systemprompt.ts`.
- Nye verktøy legges i `src/agent/verktoy.ts` (definisjon og utføring). Skal de også være tilgjengelige for Claude Code eller Codex, legges navnet inn i `NORSKE` i `src/mcp.ts`.
- Lovhenvisninger i ferdigheter og kurs skal kontrolleres mot Lovdata (`node dist/cli.js lov vis <lov> <§>`).
- Alt brukerrettet innhold (kurs, filmer, ferdigheter, dokumentasjon og tekster i grensesnittet) skal språkvaskes med NB Borealis før det publiseres: `npm run sprakvask`. Porten er test/kurs-sprakvask.test.ts.
