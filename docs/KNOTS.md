# Classical knots as a test of the engine

Measured with version 0.12.3 on 23 December 2026. Repeat it with `npm run knots`, or `npm run knots -- --pictures` to renew the pictures as well.

Eleven knots were tied with the red rope and tightened twice. Each was tried at 4, 10 and 16 mm, with single and doubled ropes in all four combinations. That makes 12 cases for each knot and 132 in total.

## In short

- **Tying works.** Every knot could be drawn, and has the right crossings.
- **Tightening works, also again and again.** All 132 cases are still the same knot after two presses. With version 0.12.1, only 66 were still tied after the second one.
- **Tight knots look wrong.** You can tell which knot it is, but strands run through each other in nearly every case. In 82 cases, at least one crossing is drawn with the wrong rope on top.
- **Repeating all steps** gives exactly the same ropes in every case.

## Results

| Knot | Tied after the first press | Tied after the second press | Deepest overlap when tight | Drawn in the wrong order | |
|---|---|---|---|---|---|
| Overhand knot | 12 of 12 | 12 of 12 | 54% to 95% | 2 of 12 | [picture](knots/overhand-knot.jpg) |
| Overhand knot around the blue ropes | 12 of 12 | 12 of 12 | 89% to 100% | 7 of 12 | [picture](knots/overhand-knot-around-the-blue-ropes.jpg) |
| Figure-eight | 12 of 12 | 12 of 12 | 90% to 100% | 8 of 12 | [picture](knots/figure-eight.jpg) |
| Figure-eight around the blue ropes | 12 of 12 | 12 of 12 | 63% to 99% | 9 of 12 | [picture](knots/figure-eight-around-the-blue-ropes.jpg) |
| Clove hitch | 12 of 12 | 12 of 12 | 34% to 99% | 1 of 12 | [picture](knots/clove-hitch.jpg) |
| Clove hitch around the object | 12 of 12 | 12 of 12 | 90% to 100% | 4 of 12 | [picture](knots/clove-hitch-around-the-object.jpg) |
| Cow hitch | 12 of 12 | 12 of 12 | 23% to 100% | 9 of 12 | [picture](knots/cow-hitch.jpg) |
| Cow hitch around the object | 12 of 12 | 12 of 12 | 82% to 98% | 12 of 12 | [picture](knots/cow-hitch-around-the-object.jpg) |
| Munter hitch | 12 of 12 | 12 of 12 | 23% to 99% | 6 of 12 | [picture](knots/munter-hitch.jpg) |
| Munter hitch around the object | 12 of 12 | 12 of 12 | 59% to 98% | 12 of 12 | [picture](knots/munter-hitch-around-the-object.jpg) |
| Reef knot around the object | 12 of 12 | 12 of 12 | 91% to 100% | 12 of 12 | [picture](knots/reef-knot-around-the-object.jpg) |

- Hitches without "around the object" are tied around the two blue ropes.
- An overlap of 100% means that two strands lie in the same place. The range goes from the best of the 12 cases to the worst.
- The pictures show the knot as tied, then tight in several sizes, then after the second press. They look the same when nothing more came out.

## What goes wrong

**Strands run through each other.** Each place on the surface gives a rope only one height. In a tight knot ropes lie on each other in a circle, and no height is right. This is the same for all eleven knots, and hardly depends on the thickness.

**A rope under another can be drawn over it.** Where a hitch is pulled against a blue knot, there is no room underneath, so the rope is drawn going over. This was seen with munter hitches at 10 mm. The knot is still tied.

**The first press can stop too early.** In 7 of 132 cases, a second press takes out another 1 to 12 cm. All but two of them are at 4 mm. Rope that could not keep its crossings stays fixed for the rest of a press, and is free again in the next.

**The reef knot stays open.** Its upper and lower half do not close up, as every crossing keeps its own place.

**Tight turns are hard to draw.** The rope follows the mouse about 6 cm behind, and cuts corners. Turns narrower than that fold back or disappear. The tests steer the end 7 cm ahead of the rope to avoid this. With the mouse it means drawing knots large, or shaping them afterwards.

## Knots that cannot be tied

These follow from how the app works. They were not tried.

- **Knots that join two ropes**, such as a sheet bend, a fisherman's knot, or a reef knot between two ropes. Only the red rope has a loose end. Starting a new rope is planned in the backlog.
- **Knots with a closed loop of rope**, such as a prusik.
- **Anything between the two strands of a doubled rope**, or underneath a blue knot.

A reef knot was expected to be impossible, as it needs two ends. Tied around the object it uses both ends of the same rope, and that can be drawn.

## Recommendation

1. **Now try a finishing step in 3D, only for tight knots.** It starts from the ropes as they lie, with the crossings known, and pushes strands apart until none overlap. One experiment with three knots is enough to judge: overhand knot, figure-eight and clove hitch.
2. **Ready-made shapes are the second choice.** The engine keeps knots well enough to recognise them. But each knot needs its own shape for each thing inside it, and for single and doubled rope. All eleven knots have the same fault, so one general solution is worth trying first.
3. **Simulating all ropes in 3D is not needed for this.** The rest of the rope lies well, and it could bring back jitter.

## How it was checked

Counting crossings is not enough to know whether a knot is still tied, as some come and go without meaning anything. So `src/app/knotIdentity.ts` works out a value from knot theory that stays the same however the rope is moved. It gives 1 for no knot, 3 for an overhand knot, 5 for a figure-eight and 9 for a reef knot, as in the textbooks. A second value says how the rope holds on to the blue ropes and the object. It cannot see a cow hitch slip off over both ends of the rope, so the number of crossings counts as well.

A munter hitch may lose one of its two crossings. That crossing can slide over both blue ropes until nothing is left in its loop, and the value stays the same without it. An earlier version of the check took this for a knot that came undone.

## Why knots came undone before 0.12.3

- **Points were laid out anew with each press**, 0.75 cm apart. In a tight knot they are much closer together, so small loops were cut short and lost crossings before anything moved. Now all points are kept.
- **Crossings at different places cancelled each other.** Two that vanish side by side mean that the rope slipped off. But any two that vanished at the same moment were taken for such a pair. This undid the reef knot and the cow hitch around the object.
- **A rope could slide through a locked triangle**, where three ropes each lie on the next. Only the number of crossings was checked, not their order. This is how a red rope passed through a blue one.
- **Meaningless crossings were guessed anew each time.** Two parts of a rope lying almost along each other can cross once more and back. Such pairs were ignored while tightening but not written down, so later one could count as over and the other as under.
- **A crossing under a blue rope beside a knot turned into one over it**, as it is drawn that way there.

It also showed that an older test, called "overhand knot around the blue ropes", was no overhand knot. The rope cut a corner, and crossed itself once instead of three times. The test keeps its route under another name, and the real knot was added.
