# BlueKnot roadmap

The next concrete tasks are in `BACKLOG.md`. Each stage ends with something you can run and review. Later stages are less certain and will be adjusted by what we learn.

## Stage 0: Decisions

- [x] Choose the tech stack
- [x] Review the architecture, roadmap and conventions

## Stage 1: Project setup

- [x] Upgrade Node to version 26 LTS on the development machine
- [x] Project with Vite, TypeScript, Biome, Vitest and Playwright
- [x] Minimal scene: a lit cylinder with a rotating camera
- [x] First tests for the cylinder shape
- [x] Automatic tests, build and publishing to GitHub Pages on each push to `main`

Done when the scene opens from the public link and all tests pass. **Stop for review.**

Needs you: turn on GitHub Pages in the repository settings, with "GitHub Actions" as the source.

## Stage 2: First prototype, the diamond

Question to answer: **does pulling a rope section open into a diamond feel good?**

Each increment is runnable and committed separately.

1. ✅ **Two ropes on the cylinder.** Vertical ropes joined by knots, drawn from tie data. No movement yet.
2. ✅ **Network solver.** Settles pulled sections between fixed knots. Tested without a browser.
3. ✅ **Direct pull.** Drag a section sideways with simple visuals. This is the earliest possible feel test, so tuning starts here. Wrapping a loose rope around the cylinder was added as a test of the controls. *Waiting for the feel test.*
4. **Hooked rope.** A third rope hooks around a section and does the pulling. The loose part follows softly.
5. **Lock, slack and tightness.** Lock a finished section, show the remaining slack, adjust tightness.
6. **Undo, replay, save and load.**
7. **Feel review.** Try variants: fixed or sliding knots, one side or mirrored, different slack.

Not included: other shapes, accounts, backend, mannequin, free-form knots, realistic rope.

Done when:

- the section opens smoothly, without jitter or jumps
- the rope does not visibly jump when released
- locked sections stay still while neighbours are pulled
- replaying the steps gives the same result
- it runs smoothly on your desktop (target: 60 frames per second)
- **you say it feels good**

If it does not feel good, we stop and choose between more tuning, a more geometric approach, or a different interaction. We do not add shapes on top of an interaction that does not work.

## Stage 3: Wrapping and simple shapes

- Wrap a rope around the object, with crossings over and under. A simple version, where new rope always goes on top, exists since 0.4.0
- Environment hooks, and objects hanging from them
- Block and plate, which test sharp edges
- Rebuild a tie on a different size and shape
- First tablet and touch test

## Stage 4: Curved shapes

- Globe, which tests grip and slipping
- Two joined globes, which test spanning a hollow
- A small set of ready-made knots

## Stage 5: Realistic look

- Twisted strands, fibres and fuzz
- Better materials, light and shadows
- Quality levels for weaker devices

This can move earlier if the look becomes more important than new shapes.

## Stage 6: Torso and guided tying

- Torso with a precomputed distance field
- Guided patterns, starting with hishi karada: show the next step, help place it, check it
- Decide whether the UI needs a framework

## Stage 7: Wooden mannequin

- Several body parts with joints
- Pose first, then tie
- Rebuild a tie on a different pose

Changing the pose while the rope is tied is not planned.

## Main risks

| Risk | When we find out |
|---|---|
| Pulling does not feel good | Stage 2, increment 3 |
| Visible jump on release | Stage 2, increment 3. In solver tests it is far below 0.01 mm |
| Rope slips or catches on edges | Stage 3 |
| Too slow on a tablet | Stage 3 |
| Realistic rope too heavy for tablets | Stage 5 |
| Ties do not transfer well between shapes | Stages 3 and 6 |
