import { expect, type Page, test } from '@playwright/test';
import packageJson from '../../package.json' with { type: 'json' };
import { coloursAt } from './pixels.ts';

test('shows the version and build', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#version')).toHaveText(/^v\d+\.\d+\.\d+ · [0-9a-f]{7,}$/);
  await expect(page.locator('#version')).toContainText(`v${packageJson.version} `);
});

async function colourAt(page: Page, x: number, y: number): Promise<number[]> {
  return (await coloursAt(page, x, y, 1))[0] ?? [];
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
  await expect(page.locator('#status')).toContainText(backend);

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
  const ropeWidth = async () => {
    const row = await coloursAt(page, 430, 350, 80);
    return row.filter(([red = 0, , blue = 0]) => blue - red > 30).length;
  };
  const thin = await ropeWidth();
  expect(thin).toBeGreaterThan(0);
  await page.getByLabel('Rope thickness').fill('16');
  await expect(page.getByText('16 mm')).toBeVisible();
  await expect.poll(ropeWidth, { timeout: 30_000 }).toBeGreaterThan(thin * 1.5);

  // One strand instead of two, until reset.
  const doubled = await ropeWidth();
  await page.getByLabel('Single blue ropes').check();
  await expect.poll(ropeWidth, { timeout: 30_000 }).toBeLessThan(doubled * 0.75);
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.getByLabel('Single blue ropes')).not.toBeChecked();
  await expect.poll(ropeWidth, { timeout: 30_000 }).toBe(doubled);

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
