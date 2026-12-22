/** Connects a labelled range input to an action, and shows its value next to it. */
export function connectSlider(
  selector: string,
  range: { readonly min: number; readonly max: number },
  onChange: (value: number) => void,
): void {
  const input = document.querySelector<HTMLInputElement>(selector);
  const output = document.querySelector<HTMLOutputElement>(`output[for="${input?.id}"]`);
  if (!input || !output) throw new Error(`index.html is missing ${selector} or its output`);

  input.min = String(range.min);
  input.max = String(range.max);

  const update = () => {
    output.value = `${input.value} ${input.dataset.unit ?? ''}`.trim();
    onChange(input.valueAsNumber);
  };
  input.addEventListener('input', update);
  // Browsers may restore an earlier value after a reload.
  update();
  input.disabled = false;
}
