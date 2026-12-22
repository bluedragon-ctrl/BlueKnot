# BlueKnot backlog

The work ahead, in order. This is a living list: steps are added, changed and dropped as we learn. `ROADMAP.md` has the bigger stages, `ARCHITECTURE.md` explains how things work.

**Starting a fresh session:** say "do the next backlog item".

## Where we are

Version 0.5.0. Two doubled ropes with three knots lie on a cylinder. Sections between knots can be pulled open with the mouse, optionally mirrored. A third, red rope can be wrapped around the object by dragging its yellow end, over other ropes or, with Shift, under them. The controls are described in `ARCHITECTURE.md`, section 8.

The user tried it and found that knots and wraps around other ropes can practically be tied by hand, but the rope then needs tightening. Detailed feedback on the feel is still open: Space or right button, Shift and Space together, following the hand.

## Next: tighten the loose rope (0.6.0)

A **Tighten** button that makes the red rope as short as possible. First of three steps towards tight hand-tied knots.

- [ ] Press and hold: the rope shortens gradually and stops on release. A short click takes out a little slack.
- [ ] The fixed start and the yellow end stay where they are. The spare length goes back to the loose end, and the display shows it.
- [ ] Over and under never change. A hook or a turn around another rope stays and becomes snug. A loop that only lies on top holds nothing and slides away.
- [ ] Ropes stop each other sideways, for the red rope against blue ropes, knots and its own turns. Partly overlapping wraps then lie side by side instead of riding on top.
- [ ] The blue ropes stay still in this step.
- [ ] Saved as its own step, with how much was tightened, never the resulting points. Add it to the tie format in `ARCHITECTURE.md`.
- [ ] Dragging the end again after tightening continues from the tightened rope.
- [ ] Tests at all three thicknesses: a wrap gets shorter, a hook stays hooked, a loop on top slides off, ropes do not cut into each other, repeated runs give the same result, nothing jumps on release.

To solve on the way: wrapped rope is laid geometrically today (`route.ts`), with full grip. Tightening needs it to slide, so it has to become part of the solver. Consecutive crossings with the same rope tell what may slide off: both over or both under can disappear together, one over and one under cannot.

Done when the user has tried it on a wrap, a hook and a hand-tied knot. **Stop for review.** A small knot will probably look neat but not fully tight, because ropes lie in layers on the surface. See the third step below.

## After that

Order may change after each review.

1. **Blue ropes give way.** Tightening or dragging a hooked red rope pulls the blue section open. Replaces the planned hooked rope. Rope off the surface, with gravity, only if still needed. Add a depth key only if turning the view is not enough.
2. **Judge hand-tied knots.** If they do not get tight enough, choose: recognise common knots and swap in a ready-made tight shape, or simulate ropes fully in 3D, which is much more work and may jitter.
3. **Tune the feel.**
   - Let rope slide through the held point. Now it stays at the same place along the rope, so pulling up or down goes taut early.
   - Round the sharp corner at the held point.
   - Try softer following near the limit. Adjust the starting slack.
   - Decide between Space, the right button and automatic turning at the edge.
   - Click a crossing to swap over and under afterwards.
   - Light the side facing the camera. The back of the object is dark while wrapping.
4. **Lock, slack and tightness.** Lock a finished section, show the remaining slack, adjust tightness. Pinning could be a click with another button while holding, as in Marvelous Designer.
5. **Undo and replay.** Both must give the same result. A wrap or a mirrored pull is one step already.
6. **Save and load.** In the browser, plus export and import as a file.
7. **Sliding knots.** Try them against fixed knots and compare the feel. Needs grip and movable nodes in the solver.
8. **Feel review.** Decide: continue, tune more, or change the approach.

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
