# BlueKnot backlog

The work ahead, in order. This is a living list: steps are added, changed and dropped as we learn. `ROADMAP.md` has the bigger stages, `ARCHITECTURE.md` explains how things work.

**Starting a fresh session:** say "do the next backlog item".

## Where we are

Version 0.13.1. Two ropes with three knots lie on a cylinder. Sections between knots can be pulled open with the mouse, optionally mirrored. A third, red rope can be wrapped around the object by dragging its yellow end, over other ropes or, with Shift, under them. Any other part of it can be dragged too, for example to open a loop before passing the end through. It passes over other ropes too, or under them with Shift, which makes slipped knots possible. The "Stop at ropes" switch turns that off for shaping. Holding **Tighten** or T takes the slack out of it, except where it is pinned. It does so with real strands in 3D, unless "Ropes in 3D" is off. A click on the red rope pins that place, and with "Pin rope" on, dragging along it pins a stretch. Hooked around a blue section, it pulls that section open. The blue ropes and the red one can each be single or doubled. The controls are described in `ARCHITECTURE.md`, section 8.

**Waiting for the user's review of fixes to tightening in 3D (0.13.1).** To try:

- With "Single blue ropes" on and 4 mm rope, tie a cow hitch around the object and hold Tighten. The blue ropes stay where they are. Before, a section could be flung across the object, up to three times its length.
- Hold Tighten on thin knots. Doubled 4 mm rope takes about half as long.
- Tighten a knot, choose another thickness, and go back. Going back is immediate.
- Judge whether tight knots look as before. They are not quite the same, point for point.

**Waiting for the user's review of tightening in 3D (0.13.0).** To try:

- Tie any knot, also with 16 mm rope, and hold Tighten. Then switch "Ropes in 3D" off and on, or press 3. The same tie is worked out both ways.
- Change the thickness or single and doubled ropes with a tight knot. "Working out the ropes" shows for a few seconds.
- Hook the red rope around the blue ropes, tighten, and take the end back around. The blue ropes close again.
- After tightening, lay more rope or move a part, and tighten again.
- Judge how tight knots look, whether waiting for thin rope is bearable, and whether dragging the end should still pull the blue ropes. It does not in 3D.

Known weak points of tightening in 3D:

- Knots do not lock by themselves. The loop of a slipped knot is held, as before.
- Thin rope is slow. A doubled 4 mm clove hitch takes 7 seconds, a 10 mm overhand knot 5. Very few knots stop after 5,000 rounds before they are quite tight.
- Another thickness works every Tighten press out again, so the wait grows with each press. A tie stores the presses, not where the rope ended up.
- The first second or so of a press shows the rope making room for itself, and nothing gets tighter yet.
- Moving a part, or drawing, still uses the older way. Moved rope lies flat on the surface until the next press, so a tight knot opens where it is touched.
- Sections of one blue rope do not push each other. A loose one can go through its neighbour right beside a knot, mostly with single blue ropes.
- The held loop of a slipped knot, and pinned rope, keep their bends as drawn. These can be pinched.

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

- Lay a loop, click its far end and hold Tighten. The loop stays, and the rest gets tight. Click the pin to remove it, and tighten again.
- Switch "Pin rope" on, or press P, and drag along the loop of a slipped knot. Then tighten. The loop keeps its shape and size.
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

**Also waiting: blue ropes giving way (0.7.0) and round bends (0.7.1).** To try:

- Go over both blue ropes and back under them with Shift, then hold Tighten until the section is taut.
- The same, but let go of Tighten while the section is still opening. Then drag the yellow end away: the section opens further, and more rope is laid once it is taut.
- Turn back between the two blue ropes, so that only the nearer one is hooked.
- Drag the yellow end back around the hook. The section closes.
- Tie an overhand knot or a hitch by hand and tighten it. Bends stay round and strands no longer pinch. The middle of the knot still melts together.

Known weak points:

- With 4 mm rope, the first press of Tighten can stop too early around the blue ropes. A second one then took out another 1 to 12 cm in 7 of 132 cases.
- Turns narrower than about 6 cm cannot be drawn with the yellow end, as the rope follows behind it and cuts corners.
- A blue section taken close to a knot can be pulled past that knot, and then goes right through the next section. Blue ropes only stop at neighbours between the same two knots.
- With 4 mm rope, a red rope tightened under the blue ones against a knot still cuts about 1 mm into them there. It can also touch the corner of the knot.
- Pushing red rope towards its nearby end curls it up, because the end does not move. Moving back along straight rope picks it up instead, but not where another rope crosses it.
- Pinning a single place inside a knot can leave a pinched bend right beside the pin when tightened. With 4 places tried in each of three knots, at four thicknesses, this happened in 4 of 48 cases with doubled ropes and 13 of 48 with single ones. More rounds of rounding, or a longer pin, only moved the pinch.
- Tightening a pinned knot around the blue ropes can add a pair of crossings of the red rope with itself that mean nothing. This happened in 5 of 512 cases. None lost a crossing.
- The last 6 cm of the red rope cannot be pinned with a click, as that is where its end is taken.
- Taken right beside a place where the red rope crosses itself, a loop may not form with thick rope. The crossing slides past the hand instead. In tests with a small loop this happened in 2 of 24 cases, at 10 and 16 mm.
- Loops of a single red rope thinner than 8 mm get no smaller than those of a doubled 4 mm rope. Its tight knots look a little loose.
- Tightening a hitch can rarely add a pair of crossings that mean nothing, or let the rope slip off itself. In tests with single ropes in slightly different places this happened in about 1 of 100 cases, and never with doubled ropes.
- A single rope can be pinched at a place or two in a tight overhand knot.
- In tight knots, a pull can leave a pinched bend with 10 mm rope or thicker.
- Pulling a loop out close to the corner of another loop, one side of it can slide around that corner. It is then not a slipped knot. Pull through the middle.
- A loop pulled through another loop of the red rope is always held when tightening, also where real rope would slip.
- A choice of over or under in one drag is remembered by its place along the other rope. After choosing much thicker rope, a pull can meet ropes it did not meet before, and stops there.
- Where a pulled-out loop leaves the rest of the rope, the bends can look a little wavy.
- Moving red rope never moves blue rope, even where it is hooked. Only tightening and dragging the end do.
- Sections pulled by hand still look pointed where they are held. The bend is limited, but most pulls are gentler than the limit. A larger limit for looks is possible.
- When two blue ropes are hooked together, both stop as soon as one of them is taut. With thick rope the other still has up to about 1.4 cm to spare.
- A place the user pulled before tightening stays where it is, so a hook close to it can hardly open the section.
- Pulling a hooked section by hand afterwards ignores the hook. The red rope stays, and only its height adapts.
- Hand-tied knots stay visibly open, and their strands cut into each other in the middle. The reason is under "Rope problems" below.
- Where a hook is close to a blue knot, the knot stops it, so the rope keeps a corner there.
- Each press starts from the rope as it lies, so several presses can get a little further than one.

Detailed feedback on the feel is still open: Space or right button, Shift and Space together, following the hand, the tightening speed (25 cm per second, 2 cm for a click), and whether dragging the end should pull at all before the rope is tight.

## Next: drag and move the red rope in 3D

The second step of `ROPES3D.md`, after the review of the first. Now, only Tighten knows the third dimension. Moving a part lays rope flat again, so a tight knot opens where it is touched.

- [ ] Move a part with the 3D solver: the held place follows the mouse, rope close to it follows, and the rest stays. It has to work while holding, so in the worker. `Ropes.hold` keeps a point in place already. It has to be able to move it as well.
- [ ] Crossing a rope by hand needs a choice of over or under, as now. The hand could lift the rope over, or push it under, before it goes on.
- [ ] Decide how a tie describes such a drag. Repeating as many rounds, as for Tighten, needs the target of every round. Proposed: store only where the hand ended, and let the rope come to rest there from the start of the drag, as pulls do.
- [ ] Lock a knot by itself once it is tight, so that the loop of a slipped knot needs no rule of its own. `Ropes.lock` works and is tested by `npm run ropes3d:locked`. Missing is when to lock and unlock, and a knot that can move as a whole.
- [ ] Speed: doubled 4 mm rope. Skip rope that rests, and use fewer points where rope is straight. `ROPES3D.md` lists what to try. Looking for touching rope is still the largest part, then pushing it apart.
- [ ] **Stop for review.**

Decided by the user:

- The exact length of a rope does not matter. There is no strict measuring or limit, so do not chase small differences.
- Speed is something to improve, and no reason to give up on this. `ROPES3D.md` lists what to try, in order.
- Tight knots may lock. That stands for most of what friction does.
- Rope will have to run through free space, as later objects are not simple cylinders.

## Rope problems

Found in a review of the rope code. Not planned into a version yet. The first four should go away with ropes in 3D, so they are not worth fixing before. The first one already has, where ropes are tightened in 3D.

1. **Tight hand-tied knots sink into the ropes under them** (`stackRopes.ts`). To see it: tie an overhand knot around the blue ropes at 6 mm or thicker, and tighten. A hitch at 16 mm does it before tightening.
   - [ ] Fix the height limit in `highestLifts`. It uses the first contact with each rope, often a glancing one, instead of the strongest. A trial kept all tests passing but improved the knots only a little.
   - [ ] The main cause: ropes can lie on each other in a circle, and each point has only one height above the surface. Ropes in 3D solve it, see "Next".
   - [ ] Measure between the drawn strands in the stacking tests, with `inspectRopes` in `solver/inspect.ts`, and include tight knots. They measure from centre lines on simple wraps now, so they miss this.
   - The user finds this the weakest part of the look.
   - All eleven classical knots do it, with single and doubled ropes. In 82 of 132 cases, a crossing is even drawn in the wrong order. See `KNOTS.md`.
   - Before tightening, cow and munter hitches of doubled 16 mm rope are drawn with the red rope right through a blue one. The first press in 3D puts that right.
   - A hitch of a doubled red rope around single blue ropes also does it, at 10 and 16 mm.
   - Asking for more room between crossings does not help. Tried with up to 2.5 times as much, before bends were limited.

2. **Blue sections pass through each other around a knot** (`findNeighbours` in `sections.ts`). To see it: with 6 mm rope, take the left rope just above the middle knot and pull it down past the knot. Up to 99% of a strand overlapped in tests, at 4 to 10 mm.
   - [ ] Stop a pulled section at the knots at its ends, and at the sections beyond them.
3. **A choice of under ends too early on a shallow crossing** (`SAME_CROSSING` in `stackRopes.ts`). It counts for 10 places along the path. A doubled 16 mm rope crossing under itself at about 20 degrees lies over again further along, and cuts in by 70%.
   - [ ] Follow each contact from its crossing instead. Only removing the limit was tried, and caused other overlaps.
4. **A long diagonal drag of a part of the red rope starts in the wrong direction** (`drag` in `tighten.ts`). It goes straight through the object instead of around it: at 61 degrees instead of 23, for 38 cm around and 16 cm up. Not tested: whether it then crosses ropes that the mouse never passed.
   - [ ] Take the direction along the surface.
5. **Moving a part uses angle functions between solver rounds** (`movePart.ts`), against the rules for the code. Tried with simulated rounding differences, 48 cases stayed the same, so this is not urgent.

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

- How should rope be drawn through free space? Proposed: from surface to surface or to a hook, and the solver pulls it straight in between.
- When should a knot lock: by itself once it is tight, or when the user says so?
- Should dragging the end pull hooked blue ropes in 3D as well, as it does in the older way?
- When can the older way of tightening be removed?
- Should Reset keep the choice of single or doubled ropes, like the thickness?
- Default rope thickness: 6 mm now, about 10 mm suggested.
- Rope colour: blue for contrast now. Natural jute instead?
- Is the simple three-turn knot good enough for the prototype?
- Should a rope pulled by hand push its neighbour aside, instead of stopping at it? A tightened hook does since 0.7.0.
- Should a hook be able to move a place that was pulled by hand?

## Keyboard shortcuts

T tightens, 3 switches ropes in 3D, M mirrors pulls, O stops at ropes, P pins, H returns to the starting view, R reports a problem, and ? or the Shortcuts button lists them all. Ideas for later:

- With their features: Ctrl+Z and Ctrl+Y for undo and redo, Ctrl+S for save, S for "Single strand", N for a new rope. Read Z and Y from the letter typed, not the key's position, as Czech and German keyboards swap them.
- Left out on purpose: Reset, which would wipe everything with one key while there is no undo, and the thickness and single rope switches, which are rarely used.

## Small things

- Pulling two neighbouring blue ropes hard into each other is slow, up to about 0.3 seconds for each picture, and sometimes says that the ropes did not come to rest.
- With thin rope, blue ropes pulled steeply the same way still overlap by up to about 5% at a corner, as rope points are 1 cm apart.
- The rope thickness is not remembered after a reload.
- The "graphics system stopped" message has never been triggered in a test.
- Not tested yet: Firefox, Safari, touch, pen.
- With a long tightened rope, each step of the thickness slider takes up to half a second.
- A wrapped rope only holds the ropes it is hooked on, and only while tightening. Afterwards they can be pulled, and the wrap rises over them.
- Knot tests cover two ropes, single or doubled, on one cylinder size. Add cases for new shapes.

## Good to know

- Run all at once on the development computer, one or two WebGPU browser tests can run out of time, different ones each time. All pass with `npm run test:browser -- --workers=3`. It was the same before 0.13.1. GitHub runs them one by one.
- The longest test files set how long testing takes: the 3D tightening and classical knot ones. Splitting them into more files should shorten it. Not measured.
- Most tests of tightening use the older way, with "Ropes in 3D" off, while the app starts with it on. The older classical knot tests repeat the 3D ones, about a fifth of all test computing. Decide with the question of when to remove the older way.
- GitHub's test machines have no graphics card. WebGPU tests run on Windows and WebGL 2 tests on Linux, because only those combinations work there.
- If the local app stays empty after a change to `vite.config.ts`, restart the dev server.

## Done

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
