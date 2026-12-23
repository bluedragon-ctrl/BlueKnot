# BlueKnot architecture

Status: approved. See `docs/ROADMAP.md` for what is implemented.

**Changing now:** ropes become real strands in 3D, step by step. So far, only Tighten works that way, see "Tightening in 3D" in section 6. The older way stays behind a switch. `docs/ROPES3D.md` has the measurements and the next steps.

BlueKnot simulates decorative rope tying around 3D objects. The user wraps, hooks and knots a rope with semi-automatic help. Visual plausibility and stability matter more than physical accuracy.

## 1. Principles

1. **The tie is the truth.** A tie is an ordered list of steps. The rope on screen is always a result computed from those steps.
2. **The solver knows nothing about the screen.** It runs in Node without a browser, and gives the same result for the same input.
3. **Crossings are data.** Which rope is on top is stored while drawing, never guessed from positions. Only when tightening in 3D do the strands keep it by themselves, because they cannot get through each other. Afterwards it is read from where they lie.
4. **Limits are visible.** If the solver cannot settle, or a section runs out of rope, the app says so. No hidden special cases.

## 2. Technology

| Part | Choice |
|---|---|
| Language and build | TypeScript (strict), Vite |
| 3D | Three.js with `WebGPURenderer`, falling back to WebGL 2 |
| UI | Plain TypeScript and HTML |
| Solver | Our own, TypeScript, on the CPU |
| Tests | Vitest in Node, a few Playwright browser tests |
| Lint and format | Biome |
| Tools runtime | Node 26 LTS |
| Hosting | GitHub Pages, static files only |

Exact versions are pinned in `package.json`.

What would make us change a choice:

| Signal | Change |
|---|---|
| Pulling still feels stiff or jittery after tuning | More geometric approach, less simulation |
| Loose rope needs full collision with itself | Happened. Our own solver in 3D works, see `ROPES3D.md` |
| Solver too slow | Happened. Tightening in 3D runs in a Web Worker. WebAssembly would be next |
| Renderer bugs block us | Switch to `WebGLRenderer`, before custom shaders exist |
| UI grows into lessons and libraries | Add Svelte or React |

GitHub Pages does not let us set HTTP headers, so multi-threaded WebAssembly would need another host. An ordinary Web Worker works.

## 3. Modules

```
src/
  model/    tie, steps, ropes, nodes, sections, crossings
  shapes/   cylinder, later block, plate, globe, ...
  solver/   rope points, constraints, live and settle modes
  app/      commands, undo, save/load, connects everything
  render/   Three.js scene, rope drawing, picking
  ui/       buttons, sliders, messages
```

| Module | May use |
|---|---|
| `model` | nothing |
| `shapes` | `model` |
| `solver` | `model`, `shapes` |
| `render` | `model`, `shapes`, solver output (read-only), and commands from `app` |
| `ui` | `model`, and commands from `app` |
| `app` | everything |

`model`, `shapes` and `solver` are compiled without browser types, and a lint rule blocks imports of Three.js, `render`, `ui` and `app`. `npm run check` fails if either is broken.

Data flows one way:

```
mouse/touch -> ui/render -> command -> app -> model + solver -> snapshot -> render
```

The renderer reads snapshots of rope positions. It never writes positions back.

## 4. Shapes

Units are centimetres. Y is up.

A shape has one or more named **parts**. A cylinder has one part, `body`. A mannequin would have `torso`, `upperArmLeft` and so on. Each part answers:

- how far a point is from the surface (negative means inside)
- which direction is outward
- how to convert between a 3D point and a surface position

A surface position is a part name plus two numbers:

```json
{ "part": "body", "u": 0.25, "v": 0.6 }
```

On the cylinder, `u` is the position around it in turns (0 to 1, starting at the front and going right) and `v` is the height (0 bottom, 1 top). No 3D coordinates are stored in a tie, so the same tie can be rebuilt on a different size, a similar shape, or a mannequin in another pose.

The cylinder, block, plate and globes use exact formulas. The torso is the first shape expected to need a precomputed distance field. It will answer the same questions, so the solver does not change.

Objects do not move while tying. They may float or hang from fixed **hooks** in the environment. A hook has a name and a position.

## 5. Rope network

The settled rope is a network, because one pull moves several connected sections.

**Rope:** name, thickness, number of strands (1 or 2) and total length. A doubled rope is simulated as one band and drawn as two strands. The room it needs beside others follows from its width, which is strands times thickness.

**Node:** a point where something happens.

| Kind | Meaning |
|---|---|
| `end` | Free end of a rope |
| `anchor` | Rope held at a surface position or environment hook |
| `knot` | Two or more ropes joined |
| `hitch` | One rope hooked around a section of another |
| `crossing` | One rope passes over another without being joined |

**Section:** the rope between two neighbouring nodes. It stores its rope length, tightness and lock state.

**Crossing data**, also used by hitches:

```json
{ "over": "ropeP", "under": "ropeL", "hold": "slide" }
```

`hold` is `slide` or `locked`. The solver keeps the stored order by offsetting the ropes along the surface normal. A crossing can only be changed by a step.

### Length, slack and tightness

**Rope length does not have to be exact.** Nothing in BlueKnot measures rope strictly, as the user decided on 23 December 2026. A few centimetres more or less are no fault, and limits may be loose where knots tighten faster or look better that way.

- **Length** is how much rope a section contains.
- **Slack** is length minus the snug path between its nodes. It is calculated, not stored.
- **Tightness** (0 to 1) is a user setting for how much slack is drawn out when the section settles. Drawn-out rope returns to the free end when the nodes allow it, otherwise it stays as slack.

Opening a diamond uses up slack. For example, pulling the middle of a 20 cm section 5 cm sideways on a flat surface needs about 22.4 cm, or 12% more. When slack runs out, the pull stops and the section is marked as taut. The rope never stretches invisibly.

Simplification: a settled section with slack is still drawn as a snug path. Its slack is shown in the UI, not as sagging rope.

## 6. Solver

There is one solver with two modes. Both use the same rope points, so the rope does not have to be converted from one system to another.

| | Live | Settle |
|---|---|---|
| Used for | The part being handled | The network after a change |
| Gravity | Yes | No |
| Damping | Light | Heavy |
| Ends when | The user lets go | Movement is below a limit, or a step limit is reached |

The method is position-based (XPBD) with small fixed time steps. Rules applied to the points:

1. **Length:** sections do not stretch beyond their length.
2. **Surface:** points are pushed out of the object, never pulled in. Rope therefore spans hollows on its own.
3. **Bend:** avoids sharp kinks.
4. **Snug:** in settle mode, sections shorten towards the snug path.
5. **Node:** sections that share a node share its position, so pulls spread through the network.
6. **Crossing:** keeps the stored over/under order.
7. **Grip:** a node holds its place on the surface until pulled past a limit, then slides. Without this, a loop on a globe would slip off. Grip applies to nodes only, so sections can still settle.

Locked nodes and sections are fixed. They still act as obstacles and attachment points, but are not simulated.

### What exists so far

**Pulling** uses settle mode only, in `src/solver/settle.ts`. It repeats short rounds until nothing moves:

1. Held points move towards their targets, but no further than their rope allows.
2. The rest of each pulled section straightens towards the shortest path.
3. Neighbouring ropes keep their stored left-to-right order, with room for both. The room is measured square to the rope, so steep ropes do not overlap.
4. Bends that are too sharp are opened.
5. Everything is pushed out of the object.

Ropes that push each other could swing back and forth for ever, so after 50 rounds they take smaller and smaller steps. They count as settled when nothing has moved more than 0.05 mm in 50 rounds.

Current limits:

- Nodes are fixed. Sliding knots, grip and tightness are not there yet.
- When pulling by hand, only pulled sections move. A pulled rope stops at its neighbour instead of pushing it aside.
- The held point stays at the same place along the rope, so rope does not slide through it.
- Rope points of these sections are 1 cm apart, and a little closer for ropes narrower than 6 mm. With thin rope a bend is still a corner between two pieces.

**Wrapping** is geometric, in `src/solver/route.ts` and `stackRopes.ts`. The last 6 cm or so of a dragged rope swing freely. Rope further back stays where it was laid, as if it had full grip. Dragging back picks it up again. A wrapped rope lies on top of everything laid before it, including its own earlier turns, except at crossings stored as `under`. Whichever rope is on top is raised to rest on what is underneath. Nothing passes under a knot: there the rope goes over, and the app says so. A wrapped rope does not hold or push other ropes until it is tightened.

`src/solver/crossings.ts` follows the crossings during a drag. Each one gets the user's choice when it appears and keeps it. Until the other rope is actually crossed, the choice can still change.

**Tightening in 3D** is what the "Ropes in 3D" switch turns on, and the default. `ROPES3D.md` explains the solver itself, in `src/solver/ropes3d.ts`.

- `lift3d.ts` turns the ropes of the network into strands in space, and the result back. What is over and under at the start comes from the stored crossings.
- Newly laid rope starts 2 mm thin and grows for 100 rounds without being pulled, as drawn rope often has no room for its thickness. Rope that was tight already goes on from exactly where it is.
- `tighten3d.ts` pulls, slows down where rope would jump, and knows when to stop: when hardly anything comes out any more, also after loosening rope that got stuck, or after 5,000 rounds.
- Blue ropes are strands too, and give way. A place the user pulled stays, with its own length on each side. Sections of one blue rope ignore each other and their knots.
- The two strands of a doubled rope pull each other gently when they drift apart. This keeps the centre line meaningful, which the rest of the app works with.
- Held are the ends, pins, and the loop of a slipped knot, found as described below. Knots do not lock by themselves yet.
- The result is stored in the network as places in space (`InSpace`), one for each place of the path, and as openings of the blue ropes. Stacking leaves both alone. Dragging the end or moving a part keeps the places that did not change. New and moved rope lies on the surface as before, comes down gently from the rest, and is lifted again by the next press.
- Dragging the end does not pull blue ropes in this mode. Only the button does.
- `app/calculator.ts` runs it in a Web Worker (`ropeWorker.ts`), so that the picture never waits. The worker works in stretches of about one picture's time, and starts the next as soon as it answers, as long as more rope is wanted. Changing the thickness, the strands or the switch works everything out there as well, while the old ropes are shown. These results are kept, so going back to a thickness or a choice of strands is immediate.

**Tightening as lines**, the older way, is in `src/solver/tighten.ts`. It takes the centre line of the wrapped rope and shortens it in small rounds, with both ends fixed and no grip. The other ropes stay still, except sections it is hooked on.

- Crossings are followed from round to round. Two crossings with the same rope, both over or both under, with the rope turning back in between, hold nothing and may disappear together, but only side by side. Two that vanish in the same round at different places each held something. One over and one under is a hook: the rope has to keep reaching around. The same goes for the rope with itself.
- A loop of the rope pulled through another loop of it, over one side and under the other, could slide out again. Real rope holds it by friction. So these crossings are kept, and the end of the loop stays where it is while the knot closes around it. This is what makes a slipped knot. Pulled out by hand, the loop no longer holds.
- Three crossings where each rope lies on the next, as in a half hitch, are kept apart, since they cannot slide through each other. No rope gets past the crossing of the other two, also while dragging. That would change the order of crossings on more than one of the three ropes.
- Without a crossing, ropes stop each other sideways. Knots and both ends of the rope are obstacles too. Rope on its way under the ropes of a knot stays beside that knot, unless it also goes over them close by. Then it can lie on the knot.
- If a crossing would still get lost, the rope there goes back and stays fixed for the rest of that press. This makes it less tight, but never unties it.
- No strand bends to a radius smaller than its thickness (`src/solver/bend.ts`). For the centre line of a doubled rope this is one and a half times the thickness. Beyond that, the inner strand would fold back on itself.
- Loops of a rope narrower than 8 mm get no smaller than those of a rope of that width. Rope points start 0.75 cm apart, and crossings in smaller loops would get lost. Pushing crowds rope points together, so they are spread evenly again in every round.
- Crossings are found on a flat map of the surface (`toMap` of a shape), where every piece is compared in the same way. Ropes running almost along each other are then never counted as crossing once too often or too little, which could untie a knot. Extra pairs of crossings right beside a known one mean nothing and are not followed. They are stored as `idle`, only so that drawing knows which rope is on top there.
- Each press starts with the rope points and crossings the last one ended with. Only long pieces, as laid by hand, are divided. Spreading the points anew would cut the small loops of a tight knot short and untie it.
- A small loop may disappear only when no other rope runs through it.
- Hand-tied knots stay about one and a half rope widths open, because ropes lie in layers and every crossing needs its own place.

**Pins** hold stretches of the loose rope while tightening. The rope between two pins, or between a pin and an end, tightens on its own.

- Pinned rope stays exactly where it is, also after several presses. It holds whatever it is wrapped around, and other parts of the rope stop at it.
- A hand moves pinned rope like any other, and the pin moves along. Picking the rope up from its end removes the pins on it.
- Dragging the end only pulls the rope after the last pin, so a pin keeps a hook further back from opening.
- Pins belong to the network, counted along the path like crossings, and are worked out again from the steps.

**Moving a part of the loose rope** is in `src/solver/movePart.ts`. It uses the rounds of the tightener, but moves a held place instead of shortening the rope.

- Rope within about 6 cm and two rope widths of the held place follows it, less the further away it is. Everything else stays exactly where it is, as if it had full grip. As a loop is pulled out, its sides are left behind.
- Both ends stay. The rope gets longer with rope that was not laid yet, and is taut when that is used up.
- Crossings it has stay. Only a loop lying on or under a rope can come off it. Other ropes never move, not even hooked ones.
- A loop passes over ropes it meets, or under them with Shift. That makes two new crossings. `src/solver/passing.ts` keeps the choice for each rope from the moment it is crossed until the rope is moved back. With "Stop at ropes" the rope stops there instead.
- Only rope close to the hand passes others. Rope further away stops at them. Under a knot there is no room, so the loop goes over there, on both sides.
- When the hand passes a rope the other way than the held rope does close by, that crossing stays behind. Otherwise it would slide past the hand.
- Moving back along the rope picks it up again, instead of folding it.
- Every picture starts again from where the rope was taken. The result depends only on the target, and moving back undoes everything.
- One drag goes at most 0.45 turns around the object. Beyond half a turn, the shorter way round would be the other one.

**Giving way** is in `src/solver/givingWay.ts` and runs inside every round of tightening. When the rope is hooked on a section with slack, that section moves out of its way and straightens towards the knots.

- The tightened rope always wins, until the section is taut. Then the section stops it.
- All sections between the same two knots move together and push each other aside. They stop when the first of them is taut.
- A place the user pulled does not move. The rope on each side of it has its own length.
- The result is an **opening**: how those sections lie at the end. It belongs to the network, not to the tie, and is worked out again from the steps. A later direct pull on the section replaces it. It also ends when the hook is dragged back.

Dragging the end of a rope that lies snugly in such a hook pulls the section too. The new rope is laid first, and then as much is drawn out again, so the rope does not get longer. Once the section is taut, the drag only lays more rope.

`src/solver/looseRopes.ts` runs these steps in order and returns the resulting route, so laying, stacking and dragging do not need to know about tightening.

**Stacking** raises a rope gently where it passes over another, except where a third rope holds it down. Where a rope crosses a strand between two of its points, both are raised in full, so the piece between them does not sink in. A rope that passes under another right beside a knot only leans on the knot's edge, and is not lifted onto it. In a tight knot, ropes can lie on each other in a circle. No height is right then, so each rope is limited to the height of everything directly below it. Ropes then cut into each other, in tight hand-tied knots so deeply that they almost coincide. See the backlog.

If settling reaches the step limit, the result says `settled: false` and the UI shows it.

### From dragging to a finished step

While dragging, the user sees the live result. For a pull, it is worked out from the laid ropes in every picture, the same way as after release. On release of a pull, the app stores only the final target, not the mouse movement. The whole tie is then settled again from its laid ropes, so the result depends only on the steps.

For a wrap the route is the user's decision, so it is stored as places on the surface about 1.5 cm apart.

This keeps replay independent of how the user moved the mouse. The risk is a visible jump on release, if the two results differ. Tests keep it below 0.1 mm for pulls, and wraps do not move at all. A short animation may smooth a small difference, but a large one is a solver problem to fix.

### Repeatability

- Fixed time step and fixed number of iterations.
- No random numbers or clock time in the solver.
- 64-bit numbers for solver state.
- No `Math.sin`, `Math.cos` or similar inside solver steps, because browsers may give slightly different results. Shapes may use them when converting surface positions, before the solver starts.

Results must be identical for repeated runs on the same setup. Between browsers, a small tolerance is allowed.

## 7. Tie format

A tie is saved as JSON. This example shows the first prototype, shortened to one opened section:

```json
{
  "format": "blueknot-tie",
  "version": 1,
  "shape": { "kind": "cylinder", "radius": 15, "height": 80 },
  "hooks": [],
  "ropes": [
    { "id": "L", "strands": 2, "thickness": 0.6, "length": 200 },
    { "id": "R", "strands": 2, "thickness": 0.6, "length": 200 },
    { "id": "P", "strands": 2, "thickness": 0.6, "length": 150 }
  ],
  "steps": [
    { "id": "s1", "do": "place", "rope": "L", "path": [
      { "part": "body", "u": 0.24, "v": 0.95 },
      { "part": "body", "u": 0.24, "v": 0.05 } ] },
    { "id": "s2", "do": "place", "rope": "R", "path": [
      { "part": "body", "u": 0.26, "v": 0.95 },
      { "part": "body", "u": 0.26, "v": 0.05 } ] },
    { "id": "s3", "do": "knot", "node": "k1", "ropes": ["L", "R"],
      "at": { "part": "body", "u": 0.25, "v": 0.7 } },
    { "id": "s4", "do": "knot", "node": "k2", "ropes": ["L", "R"],
      "at": { "part": "body", "u": 0.25, "v": 0.45 }, "slack": 4 },
    { "id": "s5", "do": "hitch", "node": "h1", "rope": "P",
      "around": { "rope": "L", "between": ["k1", "k2"], "at": 0.5 },
      "over": "P" },
    { "id": "s6", "do": "pull", "node": "h1",
      "to": { "part": "body", "u": 0.2, "v": 0.575 } },
    { "id": "s7", "do": "lock", "nodes": ["h1"] }
  ]
}
```

Rules:

- A section is named by its rope and the two nodes around it. Adding a node splits the section, and later steps use the new nodes.
- A knot lists its ropes from left to right, seen from outside with the ropes running down. They leave the knot side by side in that order.
- A knot goes after all nodes already on its ropes, as when tying from top to bottom.
- `slack` on a knot is the extra rope, in centimetres, left in each section between it and the previous knot.
- A direct pull names its rope, the two nodes around the section, and the place along it: `{ "do": "pull", "rope": "L", "between": ["k1", "k2"], "at": 0.5, "to": {...}, "mirror": true }`. A later pull on the same section replaces it. `mirror` adds the same pull on the opposite rope of the knots. The hooked form above, which names a node, is not implemented yet.
- `loose: true` on `place` leaves the rope's end free. `{ "do": "wrap", "rope": "P", "path": [...], "crossings": [...] }` then lays the loose part. Its path starts after the last fixed point and replaces any earlier path.
- A wrap's crossings look like `{ "rope": "L", "at": 12.4, "under": true }`. `at` is the place along the path: 12.4 lies between its 12th and 13th place. Where the rope meets itself, `with` gives the place on the earlier part. When ropes shift later, the nearest crossing with the same rope applies.
- `{ "do": "tighten", "rope": "P", "amount": 12.5 }` takes that many centimetres out of the loose part, or fewer if it gets tight before. It uses the other ropes as they were at that step. Pulling them later does not tighten again.
- `in3D: true` on the tie tightens in 3D. A `tighten` step made that way also has `rounds`, how many rounds it took, and `tight`, whether it was tight at the end. Repeating as many rounds gives exactly the same ropes. With another thickness or in the older way, a tight step is pulled until it is tight again, and others until `amount` is reached. So the tie holds what the user did, and never points in space.
- A wrap after tightening has `after`: how many centimetres of the tightened rope stay before the new path continues. Its crossings count from there, and a negative `with` counts back into the part that stayed, in centimetres. Without `after`, a wrap replaces everything, including the tightening.
- `tighten` on such a wrap is the rope, in centimetres, drawn out again after laying the path. It is set when dragging the end pulled a section, so one drag stays one step.
- `{ "do": "move", "rope": "P", "at": 42.5, "to": {...} }` moves the place that many centimetres along the loose part, as it lies at that step. A wrap after it uses `after`, as after tightening. `passing` lists the ropes it passes on the way: `{ "rope": "L", "at": 25.1, "under": true }`, with `at` in centimetres along that rope. It stops at ropes that are not listed.
- `{ "do": "pin", "rope": "P", "from": 20, "to": 32.5 }` pins that stretch, in centimetres along the loose part as it lies at that step. Both are the same for a single place. Pins that touch become one. `{ "do": "unpin", "rope": "P", "at": 26 }` removes the nearest pin.
- `path` lists enough points to make the route clear. Two points alone do not say which way round the object the rope goes, so long wraps need points in between. Consecutive points on a cylinder take the shorter way round.
- Steps contain what the user decided, never calculated rope positions.
- `version` allows old files to be converted later.

Further step kinds, added only when needed: `cross`, `unlock`, `attachToHook`.

**Undo** removes the last step and restores the solver state saved after the step before it. **Replay** rebuilds from an empty scene. Both must give the same result, and a test checks this.

**Rebuilding on another shape** runs the same steps with different surface geometry. A step can fail, for example if a section is too short. The rebuild then stops at that step and reports it.

## 8. Rendering

- A smooth curve is drawn through the rope points, with a tube around it.
- For doubled rope, two tubes are offset sideways from the band's centre. On the surface, "sideways" comes from the surface normal. For loose rope, the direction is carried along the curve to avoid sudden twists.
- Knots are ready-made paths placed at nodes, sized from the rope's thickness (4 to 16 mm per strand). Their inner rope path is not simulated.
- The prototype uses built-in materials only. Realistic fibres come later, with quality levels for weaker devices.

### Controls

| Input | Action |
|---|---|
| Left-drag on a rope between knots | Pull it over the surface |
| Left-drag on the yellow end | Wrap the loose rope |
| Left-drag anywhere else on the loose rope | Move that part of it |
| Click on the loose rope | Pin that place, or remove the pin there |
| Left-drag along the loose rope with the "Pin rope" switch on, or P | Pin that stretch |
| Left-drag elsewhere, right-drag anywhere | Rotate |
| Wheel | Zoom |
| Shift while dragging the loose rope, or the "Go under" switch | Pass under the next rope instead of over it |
| "Stop at ropes" switch, or O | A moved part of the loose rope stops at ropes instead of passing them |
| Space or the right button while holding a rope | The rope waits, the mouse rotates the view |
| Hold the Tighten button or T | Take slack out of the loose rope. A click or tap takes out about 2 cm. Dragging meanwhile rotates the view |
| Esc while holding a rope | Cancel |
| "Single blue ropes", "Single red rope" switches | One strand instead of two, until reset. The tie is worked out again from its steps |
| "Ropes in 3D" switch, or 3 | Tighten ropes as strands in space, or as before. The tie is worked out again from its steps |
| M | Mirror pulls on or off |
| R, or the Report problem button | Mark and save a problem |
| H | Back to the starting view, unless a rope is held |
| ?, or the Shortcuts button | Show or hide the list of shortcuts in `index.html`. Add new shortcuts there too |

If the pointer leaves the object, the rope stays at the nearest visible edge. After rotating, dragging continues from where the rope is on screen.

Input uses pointer events, so mouse, pen and touch share one path. Hover must never be the only way to discover an action.

## 9. Problem reports

A report lets a problem seen on screen be repeated elsewhere. It is a compressed JSON file with:

- the tie, which gives the ropes after every step
- the rope positions and crossings on screen, only to check that the replay matches them
- the last drag with every mouse position, for problems that are gone after letting go
- the marked place, a note, a picture, the viewing direction and the app version

Nothing is sent anywhere. The file goes to the user's downloads.

`npm run report` replays the newest report there, or the file given after `--`. After each step it lists the crossings, the deepest overlaps between drawn strands, and crossings drawn in the wrong order. If the replay differs from the screen, it says so.

A report belongs to the version that made it, so it does not fix the tie format. To replay an old one, check out that version. A solver bug found this way becomes a test with the steps from the report.

`solver/inspect.ts` does the measuring, on the same strand lines that are drawn. Where a rope should go under but a knot is in the way, it goes over on purpose, so that does not count as a wrong order.

## 10. Testing

| Level | Checks |
|---|---|
| Shapes | Distances, normals, converting surface positions both ways |
| Knots | Every knot around two to four strands, at the thinnest, middle and thickest rope: tight on the ropes, not cutting into them or itself |
| Solver rules | No rope inside the object, no stretching past the limit, locked parts stay still, crossings keep their order |
| Beside knots | A rope tightened under blue ropes against a knot lifts them by one strand only. Going over a knot is not reported as wrong |
| Tightening | Hooks and hand-tied knots stay, loops on top slide off, turns lie side by side, the same result however the work is divided |
| Classical knots | Eleven knots have the right crossings, stay tied when tightened twice, and replay gives the same. A press starts with the crossings the last one ended with. Three knots also with many short presses |
| Strands in 3D | They hold each other in free space without getting through, keep held points, and give the same result twice |
| Tightening in 3D | All eleven classical knots at 4, 10 and 16 mm, single and doubled: the same knot, strands at most 10% inside each other, round bends, and replay gives the same. Hooks, slipped knots, pins, and tightening again after dragging, in all combinations |
| Passing ropes | A pulled loop goes over or under as chosen, never hooks a rope beside a knot, a slipped knot holds when tightened twice, release and replay give the same |
| Moving a part | Crossings stay, the rest of the rope stays, it stops at other ropes, moving back undoes it, release and replay give the same |
| Pinning | Pinned rope stays exactly, the rest gets tight, knots stay tied, moving it takes the pin along, an unpinned rope tightens again, replay gives the same |
| Giving way | A hooked section opens until taut, over and under stay, ropes do not overlap, no jump on release, replay gives the same |
| Diamond | Opens symmetrically for symmetric pulls, more pull means wider, stops when slack runs out |
| Repeatability | Same steps twice give identical numbers; undo equals replay |
| Release jump | Difference between the dragged and the settled result stays small |
| Reports | A saved report replays to the same ropes, in Node as in the browser. Overlaps and wrong order are found |
| Browser | With WebGPU: drawing, dragging, tightening, pinning, shortcuts and reports. With WebGL 2 only what depends on drawing: the scene, tightening in 3D and reports |

Everything tied by hand is tested with doubled ropes, single ropes and both mixtures. Each of these is a separate part, and GitHub runs them side by side. `npm test -- --project single` runs one of them, and `core` is everything else. `npm run test:quick`, run before each commit, is `core` and doubled ropes only.

Browser tests run one at a time, so GitHub splits the WebGPU ones over two machines. A test of how ropes behave belongs in Vitest where possible; a new browser test goes in `drag.spec.ts`, unless what it checks could differ between the two ways of drawing.

Whether a knot is still the same is worked out in `app/knotIdentity.ts` with a value from knot theory, which does not depend on how the ropes lie. `app/strandIdentity.ts` does the same for strands in space, only from where they are. `npm run knots` measures the classical knots more closely and takes pictures. The results are in `KNOTS.md`.

Whether it *feels* good cannot be tested automatically. That is judged by trying it.

## 11. Decisions for the prototype

1. **Each side is pulled separately.** An optional "mirror" switch applies the same pull to the other side.
2. **Starting slack** is enough to open each section to a chosen maximum width, adjustable in the prototype.
3. **Knots start fixed.** Sliding knots are tried afterwards and the feel is compared.
