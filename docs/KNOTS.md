# Classical knots as a test of the engine

Measured with version 0.12.1 on 23 December 2026. Repeat it with `npm run knots`, or `npm run knots -- --pictures` to renew the pictures as well.

Eleven knots were tied with the red rope and tightened twice. Each was tried at 4, 10 and 16 mm, with single and doubled ropes in all four combinations. That makes 12 cases for each knot and 132 in total.

## In short

- **Tying works.** Every knot could be drawn, and has the right crossings.
- **Tightening once works.** 129 of 132 cases are still the same knot afterwards. In the other three, a cow or munter hitch of single red rope around doubled blue ropes, the red rope passes through a blue one.
- **Tightening again does not.** Only 66 of 132 are still tied after a second press. This is the most serious problem found. Several short clicks also count as several presses.
- **Tight knots look wrong.** You can tell which knot it is, but strands run through each other in nearly every case. In 77 cases, at least one crossing is drawn with the wrong rope on top.
- **Repeating all steps** gives exactly the same ropes in every case.

## Results

| Knot | Tied after the first press | Tied after the second press | Deepest overlap when tight | Drawn in the wrong order | |
|---|---|---|---|---|---|
| Overhand knot | 12 of 12 | 10 of 12 | 67% to 92% | 2 of 12 | [picture](knots/overhand-knot.jpg) |
| Overhand knot around the blue ropes | 12 of 12 | 5 of 12 | 75% to 100% | 4 of 12 | [picture](knots/overhand-knot-around-the-blue-ropes.jpg) |
| Figure-eight | 12 of 12 | 2 of 12 | 94% to 99% | 12 of 12 | [picture](knots/figure-eight.jpg) |
| Figure-eight around the blue ropes | 12 of 12 | 9 of 12 | 70% to 100% | 6 of 12 | [picture](knots/figure-eight-around-the-blue-ropes.jpg) |
| Clove hitch | 12 of 12 | 10 of 12 | 10% to 99% | 2 of 12 | [picture](knots/clove-hitch.jpg) |
| Clove hitch around the object | 12 of 12 | 11 of 12 | 89% to 100% | 4 of 12 | [picture](knots/clove-hitch-around-the-object.jpg) |
| Cow hitch | 11 of 12 | 9 of 12 | 35% to 100% | 8 of 12 | [picture](knots/cow-hitch.jpg) |
| Cow hitch around the object | 12 of 12 | 0 of 12 | 89% to 100% | 12 of 12 | [picture](knots/cow-hitch-around-the-object.jpg) |
| Munter hitch | 10 of 12 | 8 of 12 | 38% to 99% | 5 of 12 | [picture](knots/munter-hitch.jpg) |
| Munter hitch around the object | 12 of 12 | 2 of 12 | 68% to 100% | 10 of 12 | [picture](knots/munter-hitch-around-the-object.jpg) |
| Reef knot around the object | 12 of 12 | 0 of 12 | 96% to 100% | 12 of 12 | [picture](knots/reef-knot-around-the-object.jpg) |

- Hitches without "around the object" are tied around the two blue ropes.
- An overlap of 100% means that two strands lie in the same place. The range goes from the best of the 12 cases to the worst.
- The pictures show the knot as tied, then tight in several sizes, then after the second press. An empty last picture means that the knot is gone.

## What goes wrong

**Knots come undone when tightened again.** Each press spreads the points of the rope anew, 0.75 cm apart. In a tight knot they lie much closer together, so small loops are cut short and lose crossings. In 29 of 66 cases looked at closely, crossings were wrong before the rope had moved at all, and all 29 came undone. As an experiment, the points were kept as they were. Then 47 of the 66 stayed tied, instead of 32. The reef knot and most cow hitches around the object still came undone, so there is a second cause, not found yet.

**Strands run through each other.** Each place on the surface gives a rope only one height. In a tight knot ropes lie on each other in a circle, and no height is right. This is the same for all eleven knots, and hardly depends on the thickness.

**A rope under another can be drawn over it.** Where a hitch is pulled against a blue knot, there is no room underneath, so the rope is drawn going over. This was seen with munter hitches at 10 mm. The knot is still tied.

**The reef knot stays open.** Its upper and lower half do not close up, as every crossing keeps its own place.

**Tight turns are hard to draw.** The rope follows the mouse about 6 cm behind, and cuts corners. Turns narrower than that fold back or disappear. The tests steer the end 7 cm ahead of the rope to avoid this. With the mouse it means drawing knots large, or shaping them afterwards.

## Knots that cannot be tied

These follow from how the app works. They were not tried.

- **Knots that join two ropes**, such as a sheet bend, a fisherman's knot, or a reef knot between two ropes. Only the red rope has a loose end.
- **Knots with a closed loop of rope**, such as a prusik.
- **Anything between the two strands of a doubled rope**, or underneath a blue knot.

A reef knot was expected to be impossible, as it needs two ends. Tied around the object it uses both ends of the same rope, and that can be drawn.

## Recommendation

1. **First, keep knots tied when Tighten is pressed again.** Losing a finished knot is worse than one that looks wrong, and any better look would be lost with it. It should also refuse to start when the crossings do not match. The three cases where the red rope passes through a blue one belong here too.
2. **Then try a finishing step in 3D, only for tight knots.** It starts from the ropes as they lie, with the crossings known, and pushes strands apart until none overlap. One experiment with three knots is enough to judge: overhand knot, figure-eight and clove hitch.
3. **Ready-made shapes are the second choice.** The engine keeps knots well enough to recognise them. But each knot needs its own shape for each thing inside it, and for single and doubled rope. All eleven knots have the same fault, so one general solution is worth trying first.
4. **Simulating all ropes in 3D is not needed for this.** The rest of the rope lies well, and it could bring back jitter.

## How it was checked

Counting crossings is not enough to know whether a knot is still tied, as some come and go without meaning anything. So `src/app/knotIdentity.ts` works out a value from knot theory that stays the same however the rope is moved. It gives 1 for no knot, 3 for an overhand knot, 5 for a figure-eight and 9 for a reef knot, as in the textbooks. A second value says how the rope holds on to the blue ropes and the object. It cannot see a cow hitch slip off over both ends of the rope, so the number of crossings counts as well.

It also showed that an older test, called "overhand knot around the blue ropes", was no overhand knot. The rope cut a corner, and crossed itself once instead of three times. The test keeps its route under another name, and the real knot was added.
