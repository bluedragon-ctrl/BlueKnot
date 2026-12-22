# BlueKnot backlog

The work ahead, in order. This is a living list: steps are added, changed and dropped as we learn. `ROADMAP.md` has the bigger stages, `ARCHITECTURE.md` explains how things work.

**Starting a fresh session:** say "do the next backlog item".

## Where we are

Version 0.5.0. Two doubled ropes with three knots lie on a cylinder. Sections between knots can be pulled open with the mouse, optionally mirrored. A third, red rope can be wrapped around the object by dragging its yellow end, over other ropes or, with Shift, under them. The controls are described in `ARCHITECTURE.md`, section 8.

**Waiting for the user's feel test of 0.5.0.** Ask how it felt before starting the next item, and note the answers here.

## Next: tune the feel (0.5.x)

Order and content depend on the feel test. Likely points:

- [ ] Let rope slide through the held point. Now it stays at the same place along the rope, so pulling up or down goes taut early.
- [ ] Round the sharp corner at the held point.
- [ ] Try softer following near the limit. Adjust the starting slack.
- [ ] Wraps laid partly over each other should slide side by side instead of riding on top.
- [ ] Decide between Space, the right button and automatic turning at the edge for rotating while holding a rope.
- [ ] Click a crossing to swap over and under afterwards.
- [ ] Light the side facing the camera. The back of the object is dark while wrapping.

## After that

Order may change after the feel test.

1. **Hooked rope** (0.6.0). Passing under a section and back over it exists; now the wrapped rope hooks around a section and does the pulling. Its loose part follows softly, which needs the solver's live mode with gravity. Rope off the surface moves parallel to the screen. Add a depth key only if turning the view is not enough.
2. **Lock, slack and tightness.** Lock a finished section, show the remaining slack, adjust tightness. Pinning could be a click with another button while holding, as in Marvelous Designer.
3. **Undo and replay.** Both must give the same result. A wrap or a mirrored pull is one step already.
4. **Save and load.** In the browser, plus export and import as a file.
5. **Sliding knots.** Try them against fixed knots and compare the feel. Needs grip and movable nodes in the solver.
6. **Feel review.** Decide: continue, tune more, or change the approach.

## Later

- Wrapping that holds the ropes underneath, environment hooks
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
- Not tested yet: Firefox, Safari, touch, pen.
- A wrapped rope does not hold the ropes under it. They can still be pulled, and the wrap rises over them.
- Knot tests cover two doubled ropes on one cylinder size. Add cases for new shapes.

## Good to know

- GitHub's test machines have no graphics card. WebGPU tests run on Windows and WebGL 2 tests on Linux, because only those combinations work there.
- If the local app stays empty after a change to `vite.config.ts`, restart the dev server.

## Done

- 0.5.0: passing under ropes with Shift
- 0.4.0: pulling and wrapping with the mouse
- 0.3.0: solver for pulled sections, version shown in the corner
- 0.2.0: two ropes with knots, adjustable thickness
- 0.1.0: project setup, cylinder, tests, publishing
