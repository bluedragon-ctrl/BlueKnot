# Ropes as real strands in 3D

An experiment from 23 December 2026, outside the app. It asks whether ropes that are three-dimensional can replace today's ropes, which are lines on a surface with one height at each point.

**Answer: yes.** Knots hold and look right, without any rule about over and under. The work left is speed with thin doubled rope, neatness, and moving the app over step by step.

| Command | What it does |
|---|---|
| `npm run ropes3d` | Tightens all classical knots and compares them with the app, about a minute and a half. `-- "cow hitch"` for one, `-- --pictures` renews `docs/ropes3d` |
| `npm run ropes3d:space` | Ropes in free space, around a round and a square post |
| `npm run ropes3d:locked` | A slipped knot, with and without locking |

## Results

All 132 cases of `KNOTS.md`: eleven knots at 4, 10 and 16 mm, single and doubled in all four combinations. They start from the same drawn knots as in the app.

| | App today | In 3D |
|---|---|---|
| Still the same knot | 132 of 132 | 132 of 132 |
| Deepest overlap of strands, typical case | 95% | 1.5% |
| Deepest overlap, worst case | 100% | 11%, one case. All others are below 5% |
| Sharpest bend, as a radius in rope thicknesses | 0.01 | 0.70 |

Pictures, always today's app beside the experiment:

| | | |
|---|---|---|
| [Overhand knot](ropes3d/overhand-knot.jpg) | [Around the blue ropes](ropes3d/overhand-knot-around-the-blue-ropes.jpg) | |
| [Figure-eight](ropes3d/figure-eight.jpg) | [Around the blue ropes](ropes3d/figure-eight-around-the-blue-ropes.jpg) | |
| [Clove hitch](ropes3d/clove-hitch.jpg) | | [Around the object](ropes3d/clove-hitch-around-the-object.jpg) |
| [Cow hitch](ropes3d/cow-hitch.jpg) | | [Around the object](ropes3d/cow-hitch-around-the-object.jpg) |
| [Munter hitch](ropes3d/munter-hitch.jpg) | | [Around the object](ropes3d/munter-hitch-around-the-object.jpg) |
| | | [Reef knot](ropes3d/reef-knot-around-the-object.jpg) |

- **The reef knot closes.** In the app it stays open.
- **Blue ropes give way by themselves.** They are strands like the red ones, with some slack. No separate code is needed.
- **Free space works** without any change to the solver. [In this picture](ropes3d/free-space.jpg) a blue rope spans the gap between two posts, and a red one hanging from two hooks is knotted around it in the air. An object only has to say how far a point is from its surface, and which way is out.
- **Locked knots work.** [In this picture](ropes3d/locked-loop.jpg) the loop of a slipped knot slides out, as there is no friction. Held while the knot closes, and locked then, it stays.

### Time

On the development computer, one knot at a time, with blue ropes that can move, until nothing more comes out. Tighten pulls 25 cm per second out of each strand, so it needs a certain time itself.

| Knot | Tighten takes | Calculating takes |
|---|---|---|
| Overhand knot, single 10 mm | 3.3 s | 0.5 s |
| Figure-eight, doubled 10 mm | 4.6 s | 2.0 s |
| Clove hitch, doubled 16 mm | 3.1 s | 1.2 s |
| Figure-eight, single 4 mm | 5.2 s | 1.8 s |
| Figure-eight, doubled 4 mm | 5.0 s | 4.8 s |
| Clove hitch, doubled 4 mm | 4.6 s | 7.4 s |

So everything but doubled 4 mm rope is fast enough. Drawing needs time as well, and tablets are slower.

## How it works

In `tools/ropes3d/solver.ts`. Every strand is a chain of points, 0.7 thicknesses apart. A doubled rope is two strands. One round:

1. **Pull.** Each strand gets shorter and straighter, all of it in one step. Where strands touch, it goes slowly, and free rope goes fast. Each point finds its own speed: faster while it keeps going the same way, slower when it turns back.
2. **Push apart.** Strands closer than their thickness are moved apart, points are moved out of the object, and bends that are too sharp are opened. How hard contacts pushed is remembered for the next round, so that tight rope rests instead of trembling.
3. **Move**, but never further than 45% of the way to the nearest strand. That is why strands do not get through each other.
4. **Slide.** Every third round, points are spread evenly along the strand, as if rope ran without friction.

**Starting.** Drawn rope often has no room for its thickness. So red rope starts 2 mm thin and grows in 100 rounds, while blue ropes lying on it rise.

**Locking** keeps the points of a knot where they are. Rope between two locked places keeps its length.

Sliding, and leaving out points as a strand gets shorter, are not covered by the limit in step 3. They only move rope along its own curve, by a small part of its thickness. The knots were checked every 50 rounds, and none changed.

It follows the rules for solvers: no random numbers, clock or angle functions.

## What is not good yet

- **Strands still cut into each other for a moment**, up to 24% in the worst case, looked at every 50 rounds. The typical case is 5%.
- **Two cases had not finished after 5,000 rounds**, both with 4 mm rope: a clove hitch around the blue ropes and one around the object. Their knots are right.
- **Doubled strands do not always lie side by side.** They can twist around each other, as real rope does. Neat pairs may need a gentle rule.
- **Blue ropes ignore their own knots**, so a pushed strand can lie over the edge of its knot. Those knots are ready-made shapes. Real knots of blue rope would solve it.
- **A square post** is met at the rope's points only, so rope cuts up to 3% of its thickness into the edges.
- **Locking is done by command here.** The app needs a rule for when a knot locks, such as when nothing in it has moved for a while.
- **Locked knots do not move**, not even as a whole.
- **Only tightening was tried.** Dragging the end, moving a part, pins, pulling blue sections and replaying steps were not.
- The strands of a tight knot can roll, so its look depends a little on how it was drawn.

## If speed is a problem

Speed is something to work on, and no reason to give up on this. In the order I would try it:

1. **Calculate beside the drawing**, in a Web Worker, so that the picture never waits.
2. **Fewer points in free rope.** Only bends and contacts need close points. Most points of a long rope lie in straight parts.
3. **Skip what rests.** Locked knots and ropes far from the hand need no calculation at all.
4. **Fewer pairs.** Two strands of a doubled rope touch all along, which makes most of the pairs.
5. **WebAssembly** for the inner loops.

## Changing the app

One step at a time, each with a review. Until the last one, today's solver stays for everything not moved yet.

1. **Tighten the red rope in 3D.** Drawing stays as it is. The result has to be the same when steps are replayed, and dragging has to start from rope in space.
2. **Drag and move the red rope in 3D**, with pins and locked knots. This replaces most of the rules in `tighten.ts` and `movePart.ts`.
3. **Blue ropes** the same way. This replaces `givingWay.ts`, `settle.ts` and `stackRopes.ts`.
4. Then the features that need it: single strands, new ropes, other objects, hooks and rope through free space.

Two principles in `ARCHITECTURE.md` change. Over and under are the user's choice while drawing, but afterwards the strands themselves keep it. And crossings are no longer stored after tightening, so the tie needs another way to say how a tightened rope lies: by repeating the steps, as now, or with points in space.

**Drawing through free space** is an open question. The mouse gives two numbers, and a place in the air needs three. Going from surface to surface or from hook to hook, and letting the solver pull the rope straight, would avoid most of it.
