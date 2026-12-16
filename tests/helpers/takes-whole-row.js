import { find } from "@ember/test-helpers";

// Whether the grid cell is as wide as its grid
export function takesWholeRow(selector) {
  const cell = find(selector);
  const { width } = cell.getBoundingClientRect();

  return width > 0.9 * cell.parentElement.getBoundingClientRect().width;
}
