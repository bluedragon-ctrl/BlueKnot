# BlueKnot

Web app for simulating decorative rope tying around 3D objects. Start with `docs/BACKLOG.md`: it says where we are and what comes next. Read `docs/ARCHITECTURE.md` before changing the model, solver or tie format, and `docs/ROADMAP.md` for the bigger stages.

## Working with the user

- The user has a technical and design background and does not edit the code. Discuss architecture and behaviour in plain language.
- Work one roadmap stage at a time and stop for review where it says so.
- If something works badly, say so plainly and propose alternatives. Do not hide it with special cases.
- After each increment, say what to try and what to look for.

## Problem reports

When the user mentions a report, run `npm run report`, and look at the picture it saves in `reports/`. Compare the marked place with the findings listed. Say when the replay differs from what the user saw.

## Backlog

- Without another request, propose the item under "Next" in `docs/BACKLOG.md`.
- Update the backlog in the same pull request as the work: tick or move finished items, correct "Where we are", and make the following item the new "Next" with enough detail to start from a fresh session.
- Add new ideas, problems and open questions as they appear. Remove questions once answered.

## Commands

Needs Node 26. Run `npm install` once first.

| Command | Purpose |
|---|---|
| `npm run dev` | Start the app locally |
| `npm run test:quick` | Tests without a browser, with doubled ropes only, about two minutes |
| `npm test` | All tests without a browser, with every mix of single and doubled ropes |
| `npm run test:browser` | Browser tests in the installed Chrome: all with WebGPU, the drawing ones also with WebGL 2 |
| `npm run check` | Type check, lint and format check |
| `npm run format` | Fix formatting |
| `npm run report` | Replay the newest problem report in Downloads, or `-- <file>` |
| `npm run knots` | Tie classical knots, tighten them twice and check the result. `-- --pictures` saves pictures in `reports/knots` |
| `npm run ropes3d` | Tighten the same knots once and measure the 3D solver on the way. See `docs/ROPES3D.md` |
| `npm run build` | Production build |

Before each commit, run `npm run check` and `npm run test:quick`. GitHub runs all the tests; run `npm test` first when a change concerns rope widths or single ropes.

## Rules for the code

- `src/model`, `src/shapes` and `src/solver` must not use the DOM, Three.js, `src/render` or `src/ui`.
- Rendering only reads solver output. It never changes rope positions.
- The solver uses fixed time steps, with no random numbers, clock time, or `Math.sin`/`Math.cos` style functions inside steps.
- Over/under order comes from crossing data, never from positions.
- Ties store user decisions and surface positions, never calculated 3D points.
- Changes to the tie format need a version update once files have been saved by users.
- Rope thickness is adjustable. Test every knot, and anything else whose shape depends on the rope, at `ROPE_THICKNESS` min, mid and max. New knots go in the `knots` list in `src/shapes/knots.ts`, which the tests cover automatically.
- Solver bugs get a failing test first, then a fix.
- Do not loosen a test tolerance to make a test pass without explaining why.
- Units: centimetres, Y up. `u` on a cylinder is in turns, not radians.
- Ask before adding a runtime dependency. The planned one is `three`.

## Versions

The app shows its version and commit code in the bottom right corner. `dev` means the local dev server.

The version in `package.json` has three parts. Raise it once in every pull request that changes the app, with `npm version <part> --no-git-tag-version`:

- **major**: stays 0 during the prototype. 1.0.0 is the first version the user calls ready. After that, for changes that break saved ties
- **minor**: a new feature or prototype increment
- **patch**: fixes and small improvements

Changes to documents or tests alone do not need a new version.

## Git

- Small commits, one runnable increment each.
- Work on a branch and open a pull request. Every push to `main` is tested and published to GitHub Pages.
