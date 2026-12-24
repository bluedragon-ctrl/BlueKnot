# BlueKnot backlog

The work ahead, in order. This is a living list: steps are added, changed and dropped as we learn. `ROADMAP.md` has the bigger stages, `ARCHITECTURE.md` explains how things work.

**Starting a fresh session:** say "do the next backlog item".

## Where we are

Version 0.18.1. Two ropes with three knots lie on a cylinder. Sections between knots can be pulled open with the mouse, optionally mirrored. A third, red rope can be wrapped around the object by dragging its yellow end, over other ropes or, with Shift, under them. Any other part of it can be dragged too, for example to open a loop before passing the end through. It passes over other ropes too, or under them with Shift, which makes slipped knots possible. The "Stop at ropes" switch turns that off for shaping. Holding **Tighten** or T takes the slack out of it, except where it is pinned. It does so with real strands in 3D, and so does moving a part. In the "Pins and locks" mode, a click on the red rope pins that place, dragging along it pins a stretch, and a check beside each of its knots locks the knot. Tightened around a blue section, it pulls that section open. **Clean up** or C rounds its sharp bends and moves strands apart that are inside each other, without taking slack out. The blue ropes and the red one can each be single or doubled. The controls are described in `ARCHITECTURE.md`, section 8.

**Waiting for the user's review of faster tightening (0.18.1).** To try:

- Tie knots with doubled 4 mm rope and hold Tighten. The wait is shorter, by about 40% in the measurements. A single knot can still take as long as before, when it happens to need more rounds.
- Hook the red rope around a blue one and tighten. The blue rope gives way as before, also after it has lain still for a while.
- Tie a slipped knot with doubled 16 mm rope and click Tighten several times. The loop stays. Before, the second press could pull it out.
- Judge whether tight knots look as good as before. They differ in detail, and older problem reports replay slightly differently.

**Waiting for the user's review of cleaning up the ropes (0.18.0).** To try:

- Lay a clove hitch or a cow hitch with 10 or 16 mm rope, close together, and do not tighten it. Press C, or click "Clean up". Strands that were drawn inside each other lie side by side, and corners get round. The rope stays as loose as it was.
- Tighten a knot, drag rope beside it into the knot, and press C.
- Press C again. It says that nothing needed cleaning up.
- Pin a place or lock a knot first. It stays where it is.
- Judge whether the rope moves too far from where it was laid, mostly with 16 mm rope.
- Judge whether it leaves places alone that look wrong. Report those with R, before cleaning up.

Known weak points of cleaning up:

- Where the end was laid back up towards its own hook, it can fail, as the blue ropes roll over each other. It then says that it could not do it without changing the knot, and nothing changes. In 5 of 30 such cases, with doubled red rope.
- Thick rope needs room, so parts of it can move up to 4 cm.
- With pinned or locked rope there is only one attempt, not two, so more places can stay as they are.
- Most take less than a second, and the slowest measured took under 2 seconds, with doubled 4 mm rope.
- It only judges and cleans the red rope and what touches it. Blue sections that nothing holds are left alone.
- There is no undo yet. Only Reset takes it back.

**Waiting for the user's review of the "Pins and locks" mode (0.17.0).** To try:

- Tie a knot or a hook, and click "Pins and locks" or press P. A panel and a dark frame show that the mode is on, and the mouse is a pin over the red rope.
- Point at the check beside the knot. The rope it would lock lights up. Click it, and hold Tighten. The knot keeps its shape, also while still loose.
- Pin places and stretches as before. This only works in the mode now.
- Leave the mode with Done or P. Locked rope stays a little lighter. Move rope right beside the knot: the knot stays. Try to move the knot itself: it says that it is locked.
- Judge whether the checks belong to the right knots, and whether the mode is noticed easily enough.

**Waiting for the user's review of pulling the blue ropes with the yellow end (0.16.0).** To try:

- Hook the red rope around the blue ropes, and click Tighten until it touches them. Then drag the yellow end away. The blue ropes open, and the red one gets no longer.
- Drag on. Once a blue rope is stretched, more red rope is laid in the same drag.
- Judge whether the end follows the hand well. It lags behind when the blue ropes cannot follow, mostly with 4 mm rope.
- Drag back along the rope. That picks it up, and does not close the blue ropes until the hook itself is undone.

**Waiting for the user's review of moving the red rope in 3D (0.15.0).** To try:

- Tighten a knot, then drag a part of it. Only rope near the hand moves, and the rest of the knot stays tight. Before, it opened and lay flat where it was touched.
- Drag the side of a loop over the blue ropes, and again with Shift. Tie a slipped knot that way.
- The "Go under" switch is gone. Shift does it.
- Take the red rope beside the blue ropes, near a knot of theirs, and move it slowly. This is where it still looks worst.
- Judge whether the rope follows the hand well, compared with before.

**Waiting for the user's review of tightening only in 3D (0.14.0).** To try:

- The "Ropes in 3D" switch and the shortcut 3 are gone. Tightening looks and works as it did with the switch on.
- Tighten a hook around the blue ropes, then drag the yellow end on. More rope is laid, and the blue ropes stay as they are.
- Lay the end under the edge of a blue rope with Shift, without going across, and tighten. Take the end again without Shift: it stays under. Before, it went over.

**Waiting for the user's review of fixes to tightening in 3D (0.13.1).** To try:

- With "Single blue ropes" on and 4 mm rope, tie a cow hitch around the object and hold Tighten. The blue ropes stay where they are. Before, a section could be flung across the object, up to three times its length.
- Hold Tighten on thin knots. Doubled 4 mm rope takes about half as long.
- Tighten a knot, choose another thickness, and go back. Going back is immediate.
- Judge whether tight knots look as before. They are not quite the same, point for point.

**Waiting for the user's review of tightening in 3D (0.13.0).** To try:

- Tie any knot, also with 16 mm rope, and hold Tighten.
- Change the thickness or single and doubled ropes with a tight knot. "Working out the ropes" shows for a few seconds.
- Hook the red rope around the blue ropes, tighten, and take the end back around. The blue ropes close again.
- After tightening, lay more rope or move a part, and tighten again.
- Judge how tight knots look, and whether waiting for thin rope is bearable.

Known weak points of tightening in 3D:

- Knots do not lock by themselves. The user can lock them since 0.17.0. The loop of a slipped knot is held, as before.
- Thin rope is slow. A doubled 4 mm clove hitch takes 7 seconds, a 10 mm overhand knot 5. Very few knots stop after 5,000 rounds before they are quite tight.
- Another thickness works every Tighten press out again, so the wait grows with each press. A tie stores the presses, not where the rope ended up.
- The first second or so of a press shows the rope making room for itself, and nothing gets tighter yet.
- Rope drawn with the end lies flat on the surface until the next press.
- Sections of one blue rope do not push each other. A loose one can go through its neighbour right beside a knot, mostly with single blue ropes.
- A place the user pulled before tightening stays where it is, so a hook close to it can hardly open the section.
- The held loop of a slipped knot, and pinned rope, keep their bends as drawn. These can be pinched. In a small loop of doubled 4 mm rope, strands were up to 77% inside each other. At 10 mm and thicker it was at most 10%.
- Tightened a second time, a reef knot of single 4 mm red rope can get a bend as sharp as 0.47 thicknesses, and 0.42 after further presses. Below 0.5 it is pinched. The first press leaves it at 0.8 or more.
- With 4 mm rope, a tightened hook can roll the two blue ropes over each other, so that they swap sides at that place. Nothing cuts in, and the knot is right.
- Doubled 16 mm red rope hooked around one doubled blue rope, close under a knot, is drawn deep inside that knot. Tightening leaves it 54% in. It was the only one of 16 combinations. The test in `givingWay.test.ts` leaves it out.

**Waiting for the user's review of knots that stay tied (0.12.3).** To try:

- With 4 mm rope, tie a large figure-eight beside the blue ropes. Hold Tighten until it stops, let go, and hold it again. The knot stays. Before, it came undone.
- Tie any other knot and click Tighten many times.
- Tie a reef knot around the object, or a cow hitch around the blue ropes, and tighten twice.
- Judge from the pictures in `KNOTS.md` whether tight knots look as bad to you as the measurements say.

**Report problem** (or R) saves what is on screen as a file, with everything done since the last reset. `npm run report` replays it and says where ropes cut into each other or lie in the wrong order. See `ARCHITECTURE.md`, section 9.

**Waiting for the user's review of ropes beside knots (0.12.1).** To try:

- With 10 mm rope, bring the red rope down on the right. Pass it with Shift at a slant under both blue ropes, between the upper two knots, and hold Tighten. The blue ropes rise by one strand where the red one passes. Before, they shot up beside the knot.
- Pass over a knot while holding Shift, and report it. The replay no longer calls that a wrong order.

**Waiting for the user's review of pinning the red rope (0.12.0).** To try:

- Lay a loop, press P, click its far end and hold Tighten. The loop stays, and the rest gets tight. Click the pin to remove it, and tighten again.
- Switch "Pins and locks" on, or press P, and drag along the loop of a slipped knot. Then tighten. The loop keeps its shape and size.
- Drag a pinned place by hand. The pin moves along.
- Pin a place behind a hook and drag the yellow end away. The blue ropes stay closed.
- Judge whether a click is a good way to pin, or happens by accident.
- Judge whether pinned rope should also hold while rope beside it is moved by hand. It gives way to the hand now.

**Waiting for the user's review of single ropes (0.11.0).** To try:

- Switch "Single blue ropes" and "Single red rope" on and off, also with ropes already tied. The tie stays, and lies as if it had been tied that way.
- Tie a hook, a hitch and an overhand knot with a single red rope, and tighten. Compare 4, 6 and 16 mm.
- Mix them: a single red rope around doubled blue ropes, and the other way round.
- Pull a loop under the blue ropes, let go, and pull it back out. This could leave the rope hooked before.
- Judge whether Reset should also go back to doubled ropes, as it does now. The thickness stays.

**Waiting for the user's review of pulling a loop over or under (0.10.0).** To try:

- Drag the side of the red rope across the blue ropes, and again with Shift. Press or release Shift between the two blue ropes, after opening them.
- Tie a slipped overhand knot: lay a loop as for an overhand knot. Instead of passing the end through, take the rope a little before the end. Drag it under the first side of the loop with Shift, then over the other side without it. Hold Tighten. The knot closes and the loop stays.
- Drag that loop back out and tighten again. The knot comes undone.
- Switch "Stop at ropes" on and shape a loop next to other ropes.
- Judge whether crossing by default is right, or whether stopping should be.

**Waiting for the user's review of problem reports (0.9.0).** To try:

- When ropes merge or pass through each other, let go, press R, click the place and save. Then tell Claude that there is a new report.
- For something seen only while dragging, let go or press Esc and report at once. The last drag is included.

Known weak points of drawing and moving:

- Turns narrower than about 6 cm cannot be drawn with the yellow end, as the rope follows behind it and cuts corners.
- A blue section taken close to a knot can be pulled past that knot, and then goes right through the next section. Blue ropes only stop at neighbours between the same two knots.
- Pushing red rope towards its nearby end curls it up, because the end does not move. Moving back along straight rope picks it up instead, but not where another rope crosses it.
- The last 6 cm of the red rope cannot be pinned with a click, as that is where its end is taken.
- Moved beside the blue ropes, a loop around them can get a small fold, which Clean up takes out. In 640 varied moves it happened in 11, and in 5 with the older way. Mostly with single blue ropes, or taken a little before them.
- Loose rope of 13 mm or thicker, moved in a loop around the blue ropes, can still sink into other strands, up to completely. Moves that made strands clearly sink deeper went from 54 to 33 of 400 with loose rope, and from 36 to none of 240 with tight rope.
- One tight case is left out of `moving3D.test.ts`: single 16 mm red rope around doubled blue ropes gets caught on a blue knot, and sinks 79% into it.
- Thick doubled rope stops a little further from its own first part than before.
- Taken right beside a place where the red rope crosses itself, a loop may not form with thick rope. The crossing slides past the hand instead. In tests with a small loop this happened in 2 of 24 cases, at 10 and 16 mm.
- In tight knots, a pull can leave a pinched bend with 10 mm rope or thicker.
- Pulling a loop out close to the corner of another loop, one side of it can slide around that corner. It is then not a slipped knot. Pull through the middle.
- A loop pulled through another loop of the red rope is always held when tightening, also where real rope would slip.
- A choice of over or under in one drag is remembered by its place along the other rope. After choosing much thicker rope, a pull can meet ropes it did not meet before, and stops there.
- Where a pulled-out loop leaves the rest of the rope, the bends can look a little wavy.
- A locked knot stays in place. It cannot be moved as a whole, and blue rope inside it can still be pulled away by hand.
- Two knots of the red rope close together get one check. A knot whose halves lie apart can get two, such as a loosely drawn knot around the blue ropes, or a cow hitch around the object in 10 mm rope.
- Moving red rope back into its own tight knot can push strands up to 100% inside each other, locked or not. Clean up puts that right.
- Moving a part of the red rope never moves blue rope, even where it is hooked. Tightening and dragging the end do.
- Dragging the end only pulls right after tightening. Once more rope was laid, tighten again first. After Tighten has gone as far as it can, a blue rope is stretched, so the end only lays rope.
- Laying doubled red rope back up towards its own hook can leave strands 30 to 90% inside each other. In 240 varied drags of a hooked end this happened in 12, all in that direction, after the end had changed from pulling to laying. 0.15.0 does it too, up to 58% in three of these drags. While pulling, strands were never more than 25% inside each other.
- Sections pulled by hand still look pointed where they are held. The bend is limited, but most pulls are gentler than the limit. A larger limit for looks is possible.
- Pulling a hooked section by hand afterwards ignores the hook. The red rope stays, and only its height adapts.

Detailed feedback on the feel is still open: Space or right button, Shift and Space together, following the hand, and the tightening speed (25 cm per second, 2 cm for a click).

## Retiring the older way

Decided by the user on 23 December 2026: ropes in 3D stay, and the older way goes, in two steps.

1. [x] **Tightening works only in 3D** (0.14.0). The "Ropes in 3D" switch and the older tightening are gone, with dragging the end to pull blue ropes, which only the older way did. Tests tighten in 3D.
2. [ ] **The rest goes once 3D has replaced it.**
   - [x] `dragPart.ts` and `movePart.ts` (0.15.0). Parts of the red rope are moved in 3D. `passing.ts` stays, much shorter, as it remembers the choice of over or under.
   - [ ] `settle.ts`, `sections.ts` and most of `stackRopes.ts`, when the blue ropes work in 3D too. Until then, stacking also says what is over and under where the 3D solver starts.

## Next: knots that lock

Stop here for the user's reviews of 0.16.0 to 0.18.1, and any problem reports in Downloads. What is left needs the user's answer first.

What is left of the second step of `ROPES3D.md`. Moving a part works in 3D since 0.15.0 (`move3d.ts`).

- [x] Dragging the end pulls hooked blue ropes again (0.16.0). Decided by the user on 24 December 2026.
- [x] Lock knots with a check beside them, in a mode for pins and locks (0.17.0). Suggested by the user on 24 December 2026, instead of knots that lock by themselves.
- [ ] Move a locked knot as a whole, by its own rope. `Ropes.lock` keeps the shape of a knot, tested by `npm run ropes3d:locked`, but not yet while it moves. Decide after the user's review of locks that stay.
- [x] Speed: blue rope that does not move rests (0.18.1). Knots may turn out slightly different in detail for it, decided by the user on 24 December 2026.
- [ ] More speed, if the user still finds thin rope slow: a better rule for when a knot is tight, then fewer points where red rope is straight. See `ROPES3D.md`.
- [ ] **Stop for review.**

Decided by the user:

- The exact length of a rope does not matter. There is no strict measuring or limit, so do not chase small differences.
- Speed is something to improve, and no reason to give up on this. `ROPES3D.md` lists what to try, in order.
- Tight knots may lock. That stands for most of what friction does.
- Rope will have to run through free space, as later objects are not simple cylinders.

## Rope problems

Found in a review of the rope code. Not planned into a version yet. The first three should go away with ropes in 3D, so they are not worth fixing before.

1. **Knots that are drawn but not tightened yet can sink into the ropes under them** (`stackRopes.ts`). Tight ones no longer do, as they are worked out in 3D.
   - The cause: ropes can lie on each other in a circle, and each point has only one height above the surface.
   - Cow and munter hitches of doubled 16 mm rope are drawn with the red rope right through a blue one. The first press of Tighten puts that right.

2. **Blue sections pass through each other around a knot** (`findNeighbours` in `sections.ts`). To see it: with 6 mm rope, take the left rope just above the middle knot and pull it down past the knot. Up to 99% of a strand overlapped in tests, at 4 to 10 mm.
   - [ ] Stop a pulled section at the knots at its ends, and at the sections beyond them.
3. **A choice of under ends too early on a shallow crossing** (`SAME_CROSSING` in `stackRopes.ts`). It counts for 10 places along the path. A doubled 16 mm rope crossing under itself at about 20 degrees lies over again further along, and cuts in by 70%.
   - [ ] Follow each contact from its crossing instead. Only removing the limit was tried, and caused other overlaps.

## After that

Order may change after each review.

1. **Pull one strand of a doubled rope.** Take a single strand between two knots and open it away from its partner. A doubled rope is one band in the solver now, so a section has to be able to split into two strands that meet again at the knots. Ropes that push each other aside exist since 0.7.0, in `solver/givingWay.ts`. Comes before saving, because it changes the tie format.
   - Decided: point at the strand to choose it, zooming in when the rope is thin. The strand lights up before it is taken.
   - Decided: knots do not pass rope from one strand to the other. Each strand has its own extra length between the knots, so pulling one leaves the other alone. Proposed: the same limit as a section has now, so it still goes taut.
   - Decided: a "Single strand" switch next to "Mirror pulls", off at first, so both strands are pulled as now. Proposed: S as its shortcut, and mirroring pulls the matching strand on the other side.
   - Open: whether the loose red rope can be split. Proposed: not at first, as its strands have no second knot to meet at.
2. **Start a new rope.** Asked for by the user, as some knots need more ropes: a sheet bend, a fisherman's knot, or a reef knot between two ropes. There is only one loose rope now, the red one. Comes after tight knots look right, as joining knots need that most, and before saving, because it changes the tie format.
   - A "New rope" button, then a click on the object where the rope starts. It gets a yellow end like the red one, and can be dragged, tightened and pinned the same way.
   - Loose ropes have to cross and hold each other. Each now treats all other ropes as laid before it, and only hooked blue sections give way. A rope wrapped around another loose one has to be able to pull it along, and a later part of the first rope to go over the second. Ropes in 3D can do that already.
   - Tighten works on one rope, chosen by the button for `P` in `main.ts`. Joining knots need both pulled.
   - Open: whether both ends of a rope can be loose. A fisherman's knot can be tied with one loose end each, but most joining knots are pulled at both.
   - Open: the colour of each rope, single or doubled for each, and how to remove one.
   - Check it with the three knots above, added to `npm run knots`.
3. **Tune the feel.**
   - Let rope slide through the held point. Now it stays at the same place along the rope, so pulling up or down goes taut early.
   - Make the corner at the held point rounder than the rope needs, if it still looks too pointed.
   - Try softer following near the limit. Adjust the starting slack.
   - Decide between Space, the right button and automatic turning at the edge.
   - Click a crossing to swap over and under afterwards.
   - Light the side facing the camera. The back of the object is dark while wrapping.
4. **Lock, slack and tightness.** Lock a finished blue section, show the remaining slack, adjust tightness. The red rope can be pinned since 0.12.0. Pinning while holding a rope could be a click with another button, as in Marvelous Designer.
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

- May Tighten stop a little sooner? Knots go on for a long time for the last few centimetres of rope or less. Proposed: yes, after comparing pictures of both.
- Should Clean up also run by itself after each move? Proposed: only the button at first, so that the user sees what it changes.
- How should rope be drawn through free space? Proposed: from surface to surface or to a hook, and the solver pulls it straight in between.
- Should Reset keep the choice of single or doubled ropes, like the thickness?
- Default rope thickness: 6 mm now, about 10 mm suggested.
- Rope colour: blue for contrast now. Natural jute instead?
- Is the simple three-turn knot good enough for the prototype?
- Should a rope pulled by hand push its neighbour aside, instead of stopping at it? A tightened hook does since 0.7.0.
- Should a hook be able to move a place that was pulled by hand?

## Keyboard shortcuts

T tightens, M mirrors pulls, O stops at ropes, P pins, C cleans up, H returns to the starting view, R reports a problem, and ? or the Shortcuts button lists them all. Ideas for later:

- With their features: Ctrl+Z and Ctrl+Y for undo and redo, Ctrl+S for save, S for "Single strand", N for a new rope. Read Z and Y from the letter typed, not the key's position, as Czech and German keyboards swap them.
- Left out on purpose: Reset, which would wipe everything with one key while there is no undo, and the thickness and single rope switches, which are rarely used.

## Small things

- Pulling two neighbouring blue ropes hard into each other is slow, up to about 0.3 seconds for each picture, and sometimes says that the ropes did not come to rest.
- With thin rope, blue ropes pulled steeply the same way still overlap by up to about 5% at a corner, as rope points are 1 cm apart.
- After tightening a hook, pulling a blue section by hand until it is taut can say that the ropes did not come to rest. It does with 4 mm rope, and with 10 mm single blue ropes under a doubled red one.
- The rope thickness is not remembered after a reload.
- The "graphics system stopped" message has never been triggered in a test.
- Not tested yet: Firefox, Safari, touch, pen.
- With a long tightened rope, each step of the thickness slider takes up to half a second.
- A wrapped rope only holds the ropes it is hooked on, and only while tightening. Afterwards they can be pulled, and the wrap rises over them.
- Knot tests cover two ropes, single or doubled, on one cylinder size. Add cases for new shapes.

## Good to know

- Run all at once on the development computer, one or two WebGPU browser tests can run out of time, different ones each time. All pass with `npm run test:browser -- --workers=3`. It was the same before 0.13.1. GitHub runs them one by one.
- Tiny changes to the 3D solver make a tight knot turn out differently in detail, and take many rounds more or fewer. Tests should not depend on how one certain knot turns out. To see whether a failure is only that, change `margin` in `DEFAULTS` from 0.5 to 0.52 in the old code, and run the same test.
- The longest test files set how long testing takes. The longest now is `pinnedStretches.test.ts`, then `tightening3D.test.ts`.
- A tight knot can have more or fewer crossings than it was drawn with, without being another knot. Tests compare `asDrawn` with `asTight` instead of counting. The end of the rope has to lie clear of other ropes for that.
- Problem reports made with the older way of tightening replay in 3D, so they differ. `npm run report` says so.
- GitHub's test machines have no graphics card. WebGPU tests run on Windows and WebGL 2 tests on Linux, because only those combinations work there.
- If the local app stays empty after a change to `vite.config.ts`, restart the dev server.

## Done

- 0.18.1: tightening is faster, mostly with 4 mm rope, as blue rope that does not move is no longer calculated. The loop of a slipped knot no longer comes out when thick doubled rope is tightened again
- 0.18.0: "Clean up", or C, rounds sharp bends of the red rope and moves strands apart, without taking slack out or changing the knot. It says what it did
- 0.17.0: "Pins and locks" is a mode of its own, with a check beside each knot of the red rope. A locked knot stays as it is. Pinning tight rope no longer lays some of it back on the surface. A move beside a tight knot now replays exactly, where thick rope could end up to 3 cm away
- 0.16.0: dragging the yellow end of a tightened rope pulls open the blue ropes it is hooked on. Once they are stretched, it lays more rope
- 0.15.0: parts of the red rope are moved with real strands in 3D, so a tight knot stays tight away from the hand. The older way of moving is gone, and so is the "Go under" switch, as Shift does it
- 0.14.0: ropes are tightened only in 3D. The older way is gone, with its switch and with pulling the blue ropes by the end of the red one. The end of a tightened rope that lies under the edge of another one stays under it when taken again
- 0.13.1: a review of the 3D ropes. Single blue ropes are no longer flung across the object when a doubled red rope is tightened, and blue rope keeps its length. Thin knots tighten about twice as fast
- 0.13.0: Tighten works with real strands in 3D. Knots close without cutting into themselves, and blue ropes give way by themselves. The "Ropes in 3D" switch, or 3, goes back to the older way
- No new version: an experiment with ropes as real strands in 3D, with `npm run ropes3d`. Results in `ROPES3D.md`
- 0.12.3: knots stay tied, however often Tighten is pressed. The red rope no longer passes through a blue one in a tight hitch
- No new version: eleven classical knots tied, tightened and measured, with `npm run knots`. Results in `KNOTS.md`
- 0.12.2: T tightens like the Tighten button. Meanwhile, dragging rotates the view. H returns to the starting view, O switches "Stop at ropes", and a Shortcuts button or ? lists every key
- 0.12.1: a red rope tightened under the blue ropes against a knot no longer makes them shoot up beside it. Problem reports no longer call it wrong when a rope goes over a knot because nothing fits underneath
- 0.12.0: places and stretches of the red rope can be pinned, so that Tighten leaves them alone
- 0.11.0: the blue ropes and the red one can be single or doubled. A loop pulled back from under a rope no longer stays hooked. Ropes no longer sink a little into those they cross
- 0.10.0: a moved part of the red rope passes over other ropes, or under them with Shift. Loops pulled through a loop hold when tightened, as in a slipped knot. Moving back along the rope picks it up
- 0.9.0: problem reports. A marked place, a note, a picture and all actions are saved as a file, which can be replayed and measured. A tightened rope is now also the same when another browser rounds the last digits differently
- 0.8.0: any part of the red rope can be moved, for example to open a loop. Where ropes cross, the one on top is taken
- 0.7.1: ropes have a smallest bend radius, so doubled rope no longer folds and pinches. Tight knots are more reliable, as crossings of nearly parallel ropes are counted exactly
- 0.7.0: a hooked rope pulls blue sections open, when tightened or dragged by its end. Crossings close to the end of a tightened rope, or against a knot, no longer change from under to over
- 0.6.1: blue ropes pulled the same way no longer overlap, and no longer jump on release
- 0.6.0: tightening the loose rope. Ropes in tight hooks no longer lift off the surface
- 0.5.0: passing under ropes with Shift
- 0.4.0: pulling and wrapping with the mouse
- 0.3.0: solver for pulled sections, version shown in the corner
- 0.2.0: two ropes with knots, adjustable thickness
- 0.1.0: project setup, cylinder, tests, publishing
