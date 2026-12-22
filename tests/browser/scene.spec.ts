import { expect, type Page, test } from '@playwright/test';

/** Reads the colour at a point of the visible page, as [red, green, blue]. */
async function colourAt(page: Page, x: number, y: number): Promise<number[]> {
  const png = (await page.screenshot()).toString('base64');
  return page.evaluate(
    async ([data, px, py]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('No 2D canvas');
      context.drawImage(image, 0, 0);
      return [...context.getImageData(px, py, 1, 1).data.slice(0, 3)];
    },
    [png, x, y] as const,
  );
}

test('draws the roped cylinder and rotates it', async ({ page }, testInfo) => {
  const { query, backend } = testInfo.project.metadata as { query: string; backend: string };
  const errors: string[] = [];
  const started = Date.now();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto(`./${query}`);
  await expect(page.getByRole('status')).toContainText(backend);

  // The wooden cylinder is clearly redder than blue; the background is nearly grey.
  await expect
    .poll(
      async () => {
        expect(errors).toEqual([]);
        const [red = 0, , blue = 0] = await colourAt(page, 500, 350);
        return red - blue;
      },
      // Drawing the first frame without a real GPU can be slow.
      { timeout: 60_000 },
    )
    .toBeGreaterThan(40);
  console.log(`${backend}: first frame visible after ${Date.now() - started} ms`);
  const [red = 0, , blue = 0] = await colourAt(page, 60, 60);
  expect(Math.abs(red - blue)).toBeLessThan(30);

  // The ropes are the only blue thing in the scene, just left of the centre.
  const blueness = [];
  for (let x = 464; x <= 484; x += 5) {
    const [red = 0, , blue = 0] = await colourAt(page, x, 350);
    blueness.push(blue - red);
  }
  expect(Math.max(...blueness)).toBeGreaterThan(30);

  const before = await page.locator('canvas').screenshot();
  await page.mouse.move(500, 350);
  await page.mouse.down();
  await page.mouse.move(560, 300, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(async () => (await page.locator('canvas').screenshot()).equals(before))
    .toBe(false);

  await page.screenshot({ path: testInfo.outputPath('scene.png') });
  expect(errors).toEqual([]);
});
