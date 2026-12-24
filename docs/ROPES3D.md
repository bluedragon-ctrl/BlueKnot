# Ropes as real strands in 3D

Ropes that are three-dimensional replace the older ones, which are lines on a surface with one height at each point. It began as an experiment on 23 December 2026. **Since version 0.13.0, Tighten in the app works this way.** Drawing and moving rope do not yet.

Knots hold and look right, without any rule about over and under. The work left is speed with thin doubled rope, neatness, and moving the rest of the app over step by step.

"The older way" below, and "today" in the pictures, is how the app tightened before: ropes as lines on the surface. It was removed in 0.14.0, so these comparisons are a record.

| Command | What it does |
|---|---|
| `npm run ropes3d` | Tightens all classical knots and measures the solver on the way. `-- "cow hitch"` for one, `-- --pictures` saves pictures in `reports/ropes3d` |
| `npm run ropes3d:space` | Ropes in free space, around a round and a square post |
| `npm run ropes3d:locked` | A slipped knot, with and without locking |

## Results

All 132 cases of `KNOTS.md`: eleven knots at 4, 10 and 16 mm, single and doubled in all four combinations. They start from the same drawn knots. This is the solver the app uses.

| | The older way | In 3D |
|---|---|---|
| Still the same knot | 132 of 132 | 132 of 132 |
| Deepest overlap of strands, typical case | 95% | 1.0% |
| Deepest overlap, worst case | 100% | 5.6% |
| Sharpest bend, as a radius in rope thicknesses | 0.01 | 0.74 |

Pictures, always both ways side by side:

| | | |
|---|---|---|
| [Overhand knot](ropes3d/overhand-knot.jpg) | [Around the blue ropes](ropes3d/overhand-knot-around-the-blue-ropes.jpg) | |
| [Figure-eight](ropes3d/figure-eight.jpg) | [Around the blue ropes](ropes3d/figure-eight-around-the-blue-ropes.jpg) | |
| [Clove hitch](ropes3d/clove-hitch.jpg) | | [Around the object](ropes3d/clove-hitch-around-the-object.jpg) |
| [Cow hitch](ropes3d/cow-hitch.jpg) | | [Around the object](ropes3d/cow-hitch-around-the-object.jpg) |
| [Munter hitch](ropes3d/munter-hitch.jpg) | | [Around the object](ropes3d/munter-hitch-around-the-object.jpg) |
| | | [Reef knot](ropes3d/reef-knot-around-the-object.jpg) |

- **The reef knot closes.** In the older way it stays open.
- **Blue ropes give way by themselves.** They are strands like the red ones, with some slack. No separate code is needed.
- **Free space works** without any change to the solver. [In this picture](ropes3d/free-space.jpg) a blue rope spans the gap between two posts, and a red one hanging from two hooks is knotted around it in the air. An object only has to say how far a point is from its surface, and which way is out.
- **Locked knots work.** [In this picture](ropes3d/locked-loop.jpg) the loop of a slipped knot slides out, as there is no friction. Held while the knot closes, and locked then, it stays.

### Time

Doubled ropes, from the loose knot until nothing more comes out, at the app's 25 cm of rope a second. Measured with the app's own code in the desktop app's browser on the development computer, at 30 pictures a second.

| Knot | 0.13.0 | 0.13.1 |
|---|---|---|
| Overhand knot, 10 mm | 6.1 s | 5.2 s |
| Figure-eight, 10 mm | 6.8 s | 5.9 s |
| Clove hitch, 16 mm | 9.4 s | 5.1 s |
| Figure-eight, 4 mm | 10.8 s | 6.9 s |
| Clove hitch, 4 mm | 13.9 s | 6.9 s |

Version 0.18.1 lets blue rope that does not move rest, and does less work for contacts that do not push. Four doubled knots together, both versions side by side in Node on a cloud computer, the middle one of three measurements. Only compare the columns with each other:

| Doubled ropes | 0.18.0 | 0.18.1 | Rounds in 0.18.0 | Rounds in 0.18.1 |
|---|---|---|---|---|
| 4 mm | 31.9 s | 19.2 s | 9,050 | 9,150 |
| 10 mm | 13.3 s | 13.1 s | 7,550 | 10,300 |
| 16 mm | 9.3 s | 8.0 s | 7,600 | 7,000 |

At 10 mm these four knots needed more rounds by chance, which used up the gain. Over all 132 knots the rounds went up by 4%, and the time down by about a quarter. The knots are as good as before: strands at most 6.1% inside each other instead of 5.6%, and the sharpest bend 0.75 thicknesses instead of 0.74.

- **How many rounds a knot needs depends on tiny differences.** The same knot can take 1,950 rounds or 3,750 after a change that should not matter, for 2 cm more rope. So compare the time for each round, and many knots together, not single ones.
- The calculation runs in a Web Worker, so the picture never waits for it.
- Rope never comes out faster than 25 cm a second, so long knots of thick rope gain less from a faster solver.
- Large knots of thin rope take longest.
- Changing the thickness or single and doubled ropes works every press out again. Going back is immediate.

## How it works

In `src/solver/ropes3d.ts`. `ARCHITECTURE.md` describes how the app uses it. Every strand is a chain of points, 0.7 thicknesses apart. A doubled rope is two strands. One round:

1. **Pull.** Each strand gets shorter and straighter, all of it in one step. Where strands touch, it goes slowly, and free rope goes fast. Each point finds its own speed: faster while it keeps going the same way, slower when it turns back.
2. **Push apart.** Strands closer than their thickness are moved apart, points are moved out of the object, and bends that are too sharp are opened. How hard contacts pushed is remembered for the next round, so that tight rope rests instead of trembling.
3. **Move**, but never further than 45% of the way to the nearest strand. That is why strands do not get through each other.
4. **Slide.** Every third round, points are spread evenly along the strand, as if rope ran without friction.

**Resting.** A piece of blue rope that has not moved for 20 rounds is left out, with its contacts to others that rest. It wakes when moving rope touches it, together with its partner strand, and then so do those it touches. Whenever the solver loosens stuck rope, all of it wakes. Red rope hardly ever lies quite still, so it is always calculated, and so is all rope while a part is moved by hand.

**Starting.** Drawn rope often has no room for its thickness. So red rope starts 2 mm thin and grows in 100 rounds, while blue ropes lying on it rise.

**Locking** keeps the points of a knot where they are. Rope between two locked places keeps its length.

Sliding, and leaving out points as a strand gets shorter, are not covered by the limit in step 3. They only move rope along its own curve, by a small part of its thickness. The knots were checked every 50 rounds, and none changed.

It follows the rules for solvers: no random numbers, clock or angle functions.

## What is not good yet

- **Strands still cut into each other for a moment**, up to 17% in the worst case, looked at every 50 rounds. The typical case is 5%.
- **One case had not finished after 5,000 rounds**, a munter hitch of doubled 16 mm rope around single blue ropes. The knot is right.
- **Doubled strands do not always lie side by side.** They can twist around each other, as real rope does. They pull each other gently when they drift apart, which helps a little.
- **Blue ropes ignore their own knots**, so a pushed strand can lie over the edge of its knot. Those knots are ready-made shapes. Real knots of blue rope would solve it.
- **A square post** is met at the rope's points only, so rope cuts up to 3% of its thickness into the edges.
- **Knots do not lock by themselves.** Since 0.17.0 the user can lock them, which pins their rope. The loop of a slipped knot is still held by a rule of its own. Locking is done by command in `ropes3d:locked`. The app needs a rule for when a knot locks, such as when nothing in it has moved for a while.
- **Locked knots do not move**, not even as a whole.
- **Locking a slipped knot of doubled 4 mm rope** leaves strands 45% inside each other. The other thicknesses are fine.
- **Sections of one blue rope ignore each other.** A loose one can go through its neighbour right beside a knot, at worst completely, mostly with single blue ropes.
- **Tightening, moving a part of the red rope, and pulling blue ropes with its end work in 3D.** Laying rope and pulling blue sections do not. Pins and replaying steps do.
- The strands of a tight knot can roll, so its look depends a little on how it was drawn.

## If speed is a problem

Speed is something to work on, and no reason to give up on this. In the order I would try it:

1. Done: calculate beside the drawing, in a Web Worker, so that the picture never waits, and keep that worker busy. Look for pairs only when strands really moved, which saved a quarter. Make nothing anew while looking, which halved the time it takes. It is still the largest part, then pushing strands apart.
2. **Fewer points in free rope.** Only bends and contacts need close points. Most points of a long rope lie in straight parts.
3. **Skip what rests.** Done for blue rope in 0.18.1. Locked knots and straight red rope are still calculated.
4. **Fewer pairs.** Two strands of a doubled rope touch all along, which makes most of the pairs.
5. **WebAssembly** for the inner loops.
6. **Stop sooner.** Many knots go on closing slowly for a thousand rounds or more. A better rule for when a knot is tight could save more than all of the above, but knots would end up slightly looser. `TIGHT_GAIN`, `TIGHT_TIMES` and `STUCK` in `tighten3d.ts` decide it now.

Done in 0.18.1 as well, without changing any result: pairs that cannot have come near enough are not measured, and contacts that do not push are only looked at again when one of their pieces moved. Watching pairs further apart, to look for them less often, did not help.

## Changing the app

One step at a time, each with a review. Until the last one, the older code stays for everything not moved yet.

1. Done in 0.13.0: **Tighten the red rope in 3D.** Drawing stays as it is. Steps give the same ropes when replayed. Dragging starts from rope in space, but lays new and moved rope flat. Since 0.14.0 it is the only way to tighten, and `givingWay.ts` is gone.
2. Done in 0.15.0: **Move parts of the red rope in 3D**, in `move3d.ts`. `dragPart.ts` and `movePart.ts` are gone. `passing.ts` stays, much shorter, as it remembers the choice of over or under. Rope laid with the end still starts flat, and knots do not lock yet.
3. **Blue ropes** the same way. This replaces `settle.ts`, `sections.ts` and most of `stackRopes.ts`.
4. Then the features that need it: single strands, new ropes, other objects, hooks and rope through free space.

The tie says how a tightened rope lies by repeating the steps, never with points in space. For that, it stores how many rounds the rope was pulled. Points would be large, would belong to one thickness only, and could not be worked out again on another object.

**Drawing through free space** is an open question. The mouse gives two numbers, and a place in the air needs three. Going from surface to surface or from hook to hook, and letting the solver pull the rope straight, would avoid most of it.
