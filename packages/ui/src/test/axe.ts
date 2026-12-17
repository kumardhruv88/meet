import axe from 'axe-core';
import { expect } from 'vitest';

/**
 * Runs axe-core on rendered markup and fails with a readable list of
 * violations. Colour contrast is verified separately (tokens.test.ts)
 * because jsdom does not compute styles.
 */
export async function expectNoA11yViolations(container: Element): Promise<void> {
  const results = await axe.run(container, {
    rules: { 'color-contrast': { enabled: false } },
  });
  const summary = results.violations.map(
    (v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`,
  );
  expect(summary).toEqual([]);
}
