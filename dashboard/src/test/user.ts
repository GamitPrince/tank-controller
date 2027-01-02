import { act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// user-event has its own copy of the testing library here, so React does not learn
// that a test is acting and warns. A test that watches the console needs these.
const acting =
  <A extends unknown[]>(run: (...args: A) => Promise<unknown>) =>
  (...args: A): Promise<void> =>
    act(async () => void (await run(...args)));

export const click = acting((target: Element) => userEvent.click(target));
export const type = acting((target: Element, text: string) => userEvent.type(target, text));
export const keyboard = acting((text: string) => userEvent.keyboard(text));
export const tab = acting(() => userEvent.tab());
