# Ledger

One line per agent lane of the restart, newest last. Tokens are the harness's totals for the
agent (cache reads included, so they show volume, not the bill). The lead adds a line when a
lane's result is known and reads the table every Saturday (`working.md`, rule 7).

| Date | Lane | Tier | Tokens | Minutes | Result |
| --- | --- | --- | --- | --- | --- |
| 2026-12-10 | Engine bridge into app-core (#202) | builder | 249K | 15 | First CI green. Review found one blocker (a cache name shared with the old app) and one fragile test; fixed in the same lane. |
| 2026-12-10 | Review of the engine bridge | builder | 41K | 1 | One blocker, two smaller findings, all real. |
| 2026-12-10 | Viewer and motion core into app-core (#203) | builder | 315K | 15 | 233 tests green locally. Nine engine-rendered geometry tests not ported yet. |
| 2026-12-10 | Three layout directions, working page | builder | 310K | 18 | With the owner. |
| 2026-12-10 | Claude Code documentation facts for the agent setup | reader | 118K | 1 | Used for `working.md` and the agent files. |
| 2026-12-10 | Glass engine prototype (own WebGL engine, GLS-28) | builder | 354K | 33 | Works; cost on a real GPU not measured yet. Feeds the side rail screen. |
| 2026-12-10 | Review of the viewer and motion core | builder | 68K | 2 | No blocker; search and landing not moved, one dropped test, no way to forget positions. Sent back. |
| 2026-12-10 | Restart memory: decisions, roadmap, features, handoff (#204) | builder | 129K | 12 | Merged. Roadmap translation not checked line by line. |
| 2026-12-10 | Preview deploy at `next/` with a build stamp | builder | 149K | 21 | Old service worker proved harmless in a local stand-in for Pages. The workflow itself first runs on merge. |

Lanes run earlier on 2026-12-10 (scaffold #201, brand lab, feature table, glass study and spike,
port plan, decisions docs) were not recorded per lane.
