# BlueKnot backlog

The work ahead, in order. This is a living list: steps are added, changed and dropped as we learn. `ROADMAP.md` has the bigger stages, `ARCHITECTURE.md` explains how things work.

**Starting a fresh session:** say "do the next backlog item".

## Where we are

Version 0.3.0. Two doubled ropes with three knots lie on a cylinder, drawn from saved steps. Rope thickness is adjustable. A solver can pull a section open, but it is **not connected to the screen yet**.

## Next: pull a section with the mouse (0.4.0)

The first real test of whether the interaction feels good. Roadmap stage 2, increment 3.

- [ ] Grab a rope section by pressing on it, with some tolerance around thin rope. Dragging elsewhere still rotates the view.
- [ ] While dragging, the section follows the pointer over the surface, using `settle()` from the last shown position.
- [ ] On release, store the pull as a step and settle again from the state before the drag. Check that nothing visibly jumps.
- [ ] Show which section can be grabbed, and show when it is taut.
- [ ] Mirror switch: the same pull on the other side.
- [ ] A reset button, until undo exists.
- [ ] Changing the thickness keeps the pulls.
- [ ] Works with mouse and pen. Touch should not be blocked, but is tuned later.

To solve on the way: the tie format has `pull` only for a hooked rope's node. A direct pull needs to name the rope, the two nodes around the section and the place along it, as `Pull` in `src/solver/settle.ts` does. Update `ARCHITECTURE.md` when decided.

Done when the user has tried it and said how it feels. **Stop for review.**

## After that

Order may change after the feel test.

1. **Tune the feel.** Round the sharp corner at the held point. Try softer following near the limit. Adjust the starting slack.
2. **Hooked rope** (0.5.0). A third rope hooks around a section and does the pulling. Its loose part follows softly, which needs the solver's live mode with gravity.
3. **Lock, slack and tightness.** Lock a finished section, show the remaining slack, adjust tightness.
4. **Undo and replay.** Both must give the same result.
5. **Save and load.** In the browser, plus export and import as a file.
6. **Sliding knots.** Try them against fixed knots and compare the feel. Needs grip and movable nodes in the solver.
7. **Feel review.** Decide: continue, tune more, or change the approach.

## Later

- Wrapping around the object, crossings, environment hooks
- Block and plate, then globe and two joined globes
- First tablet and touch test
- Realistic rope: twist, fibres, better light
- Torso, guided patterns, mannequin

## Questions for the user

- Default rope thickness: 6 mm now, about 10 mm suggested.
- Rope colour: blue for contrast now. Natural jute instead?
- Is the simple three-turn knot good enough for the prototype?
- Should a pulled rope push its neighbour aside, instead of stopping at it?

## Small things

- The rope thickness is not remembered after a reload.
- The "graphics system stopped" message has never been triggered in a test.
- Not tested yet: Firefox, Safari, touch.
- Knot tests cover two doubled ropes on one cylinder size. Add cases for new shapes.

## Good to know

- GitHub's test machines have no graphics card. WebGPU tests run on Windows and WebGL 2 tests on Linux, because only those combinations work there.
- If the local app stays empty after a change to `vite.config.ts`, restart the dev server.

## Done

- 0.3.0: solver for pulled sections, version shown in the corner
- 0.2.0: two ropes with knots, adjustable thickness
- 0.1.0: project setup, cylinder, tests, publishing
