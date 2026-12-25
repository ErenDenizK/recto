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
| 2026-12-10 | Viewer and motion follow-up after review (#203) | builder | 353K | 12 | Merged. 325 tests; the nine PDFium geometry tests restored. The agent's total includes the first pass. |
| 2026-12-10 | Workspace and files core (#206) | builder | 286K | 26 | Merged after four review fixes in the same lane. |
| 2026-12-10 | Review of the workspace core | builder | 97K | 2 | No blocker; three real defects and a missing reset, all fixed. |
| 2026-12-10 | Saved-signature core (#207) | builder | 236K | 34 | Merged. Not reviewed independently; the lead checked storage names and ran the suite. |
| 2026-12-10 | Ink core (#208) | builder | 352K | 37 | Merged. 150 of 231 old tests ported. |
| 2026-12-10 | Review of the ink core | builder | 112K | 2 | "No formula changed" holds, file by file. Four unported pieces the maker had not named; see README. |
| 2026-12-10 | Side rail screen with glass, one proportion system | builder | 165K | 40 | With the owner. 436 of 436 measured checks. Glass costs about five times a plain frame on software GL. |
| 2026-12-10 | Text-editing core (#210) | builder | 534K | 58 | Merged after review. Replace-all was written new: the old app had only Find; the lead's brief was wrong about that. |
| 2026-12-10 | Review of the text-editing core | builder | 77K | 3 | No blocker; eight fixes, all made. |
| 2026-12-10 | Frame page: optical calibration and three grounds | builder | 342K | 24 | With the owner. Glass drawn 0.5 px inside its box; one shadow recipe. |
| 2026-12-10 | Pages core (#213) | builder | 90K | 43 | Merged. 78 tests. Not reviewed independently. |
| 2026-12-10 | Annotations core (#214) | builder | 262K | 63 | Merged after review: three small fixes. |
| 2026-12-10 | Review of the annotations core | builder | 125K | 3 | No blocker. Traced the close-then-undo race by hand: correct. |
| 2026-12-10 | Session and save core (#215) | builder | 398K | 65 | Merged after review: one blocker and four fixes. |
| 2026-12-10 | Review of the session and save core | builder | 92K | 2 | Blocker: a restored document with changes could come back as saved. No test had caught it. |
| 2026-12-10 | Reader surface (#216) | builder | 160K | 54 | Merged. Looked at by the lead; checked live on the preview. |
| 2026-12-10 | Design foundation (#217) | builder | 349K | 83 | Merged. 495 measured checks. The lead resolved the merge with the reader. |
| 2026-12-10 | Search core (#218) | builder | 304K | 41 | Merged after a second pass on ligature text. |
| 2026-12-10 | Join of the cores (#219) | builder | 439K | 58 | Merged after review. Found that text edits were never recorded or replayed: three lanes green alone, broken together. |
| 2026-12-10 | Review of the join | builder | 102K | 3 | No blocker. Showed the whole-session test did not prove the restore replay; fixed. |
| 2026-12-10 | Image core (#221), preview slot (#222), fold (#223), forget everything (#224), session write cost (#226) | builder | not recorded | n/a | All merged; the preview slot and the session change were reviewed. Per-lane totals were lost when the lead's context was summarised. |
| 2026-12-10 | First real screen, open and read (#227) | builder | about 1.5M over three rounds | n/a | Waits for the owner. Round one missed the approved prototype because the brief did not name it: about 600K wasted, the lead's mistake (PRC-44). |
| 2026-12-11 | Frame after the owner's notes (#230) | builder | 168K | 70 | Merged. Wordmark on the name's baseline, glass at its box, pointer response, sky, password card. |
| 2026-12-11 | Pages mode (#231) | builder | 199K | n/a | Merged. Stopped once for budget and resumed. Finger drag and a real tablet not proven. |
| 2026-12-11 | Edit mode and text editing (#232) | builder | 266K | n/a | Merged. Found export broken, no restore, and the cover losing its background on edit. |
| 2026-12-11 | Cover edit: cause and refusal (#233) | builder | 263K | 30 | Merged. Cause inside PDFium's writer (text clips). Not reviewed; the lead read the diff. |
| 2026-12-11 | Save, session at launch, more menu (#234) | builder | 355K | 55 | Merged. Found the loss of a change made just before a reload. |
| 2026-12-11 | Loose ends of the step (#235) | builder | 302K | 56 | Merged. The "download" file name was the lead's test machine, not the app. |
| 2026-12-11 | Write at leaving (#236) | builder | 279K | 71 | Merged after review and one fix. |
| 2026-12-11 | Review of the write at leaving | builder | 85K | 5 | One blocker, reproduced: a leave write could name a source already swept. |
| 2026-12-11 | Find (#237) | builder | 319K | 42 | Merged. |
| 2026-12-11 | Known flaws of the interface (#239) | builder | 304K | 58 | Merged. Edit note to the bottom band, one refusal line per page, find searches again, the name-block test reads frame time. |
| 2026-12-11 | Session flaws (#240) and its review | builder | 241K + 124K | n/a | Merged. Takeover at restore, write after 0.1 s of quiet (PF-31). The lost reload change was not reproduced. |
| 2026-12-11 | Image tool (#241) | builder | 365K | 52 | Merged. The lead formatted a spec with the wrong formatter and had to redo it. |
| 2026-12-11 | Links and print (#242) | builder | 339K | 58 | Merged. Print as page images after measuring (PF-32). |
| 2026-12-12 | Sign tool (#243) | builder | 89K (after a context summary) | 50 | Merged. Typed face not shipped; marker left for the next lane. |
| 2026-12-12 | Pen, highlighter, eraser (#244) | builder | 307K | 64 | Merged. First-stroke stall found, cause left open. |
| 2026-12-12 | Text style probe | builder | 258K | 23 | No code. Colour and synthetic bold and slant are truthful; size is not. |
| 2026-12-12 | Select and text box (#245), its review and CI fix | builder | 504K + 60K + 180K | 110 | Merged. CI was red on a text measure that passed locally: CI hints text. Found from an evidence line printed by the test. |
| 2026-12-12 | Second round of flaws (#246) | builder | 83K (after a context summary) | 76 | Merged. Pen stall cause found by trace: glass fade plus canvas setup. |
| 2026-12-12 | Shapes (#247) | builder | 247K | 27 | Merged. |
| 2026-12-12 | Paragraph style (#248) and its review | builder | 333K + 78K | 53 | Merged after two review fixes. The maker stopped after the engine thinking time was up; resumed for the interface. |
| 2026-12-12 | Build line in the more menu (#252) | builder | 153K | 40 | Merged. Stopped once to ask for two shared menu files. |
| 2026-12-12 | Move the thing itself (#253) and two reviews | builder | 786K + 142K | 321 | Merged after four rounds. Reviews found a missed shared form (silent loss) and a kept snapshot; a nudge race was a product bug. |
| 2026-12-12 | Mode motion, pages flight, scroll bars (#251) | builder | 917K | 367 | Merged after three rounds. CI red twice: an old frame-step limit stretched every motion on a slow machine; the smoke job outgrew 15 minutes. |
| 2026-12-12 | Scroll ways prototype (#254) | builder | 82K | 32 | Prototype only; the owner chooses. |
| 2026-12-12 | Signature face (#255) | builder | 256K | 85 | Merged. A cut last stroke found and fixed in the core. |
| 2026-12-12 | First stroke on CI (#256) | builder | 229K | 120 | Cause found by evidence printed on CI after five local conditions failed to reproduce it; the lead's first reading was wrong. |
| 2026-12-18 | Two audits of the live build, frame by frame | builder | not recorded | n/r | 24 items, then 14 fixed, 2 partly, 6 not; one item was the audit's own error (a late screenshot). |
| 2026-12-18 | Marks and pieces feel (#257) | builder | not recorded | n/r | Merged. First CI run died at checkout; rerun green. |
| 2026-12-18 | Popups and states (#258) | builder | not recorded | n/r | Merged after one fix by the lead: new colour transitions still ran at a stroke's press. |
| 2026-12-18 | Edit mode answers (#259) | builder | not recorded | n/r | Merged after a second round; a hover refusal was dropped. |
| 2026-12-18 | Pages mode feel (#260) | builder | not recorded | n/r | Merged first time. |
| 2026-12-18 | Glass cost in software (#261) | builder | not recorded | n/r | Merged on the third CI run; held once by the lead until the new path was kept off real GPUs. Its new test proves nothing on CI. |
| 2026-12-18 | Loose ends (#262) | builder | not recorded | n/r | Merged on a rerun: the old first-stroke test failed three of three. |
| 2026-12-19 | Arriving and zooming (#263) | builder | 247K | 181 | CI red once: the glass's per-group canvases of #261 did not fade, seen only after merging develop. Landed through #264; its own second run fell on the first-stroke test. |
| 2026-12-19 | The selection's answer (#264) | builder | 202K | 124 | Ten repeats of its own test found a one-frame flash; fixed in the lane. |
| 2026-12-19 | Frame pieces (#265) | builder | 139K | 145 | Stopped at a time check with repeats not run; the lead's smoke found two older specs behind the new rules and one flaky new test, loosened and recorded. |
| 2026-12-25 | The whole restart, measured | all | see PRC-51 | n/a | From the usage records, 149 conversations: agents 86 % of the spend, the lead 14 %; a third of all went into contexts written again after a wait. Lines by hand end here. |
| 2026-12-22 | Package 1: eraser, lasso, shapes, paints | lead | | | Written in one line by the lead (PRC-48); tokens not read per package. |

Lanes run earlier on 2026-12-10 (scaffold #201, brand lab, feature table, glass study and spike,
port plan, decisions docs) were not recorded per lane.
