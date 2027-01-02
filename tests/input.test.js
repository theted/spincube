import { beforeEach, describe, expect, it, vi } from "vitest";
import { createInput } from "../utils/input.js";

const event = (type, props = {}) => Object.assign(new Event(type, { cancelable: true }), props);

describe("input", () => {
  let element;
  let presses;
  let releases;
  const state = () => ({ presses: presses.mock.calls.length, releases: releases.mock.calls });
  const space = (type, target) => {
    const e = event(type, { code: "Space", repeat: false });
    if (target) Object.defineProperty(e, "target", { value: target });
    window.dispatchEvent(e);
    return e;
  };
  const button = (focusVisible) => ({
    tagName: "BUTTON",
    matches: (selector) => selector === ":focus-visible" && focusVisible,
  });

  beforeEach(() => {
    vi.stubGlobal("window", Object.assign(new EventTarget(), { innerWidth: 800, innerHeight: 600 }));
    vi.stubGlobal("document", { getElementById: () => ({}) });
    element = Object.assign(new EventTarget(), {
      classList: { toggle: () => {} },
      setPointerCapture: () => {},
    });
    presses = vi.fn();
    releases = vi.fn();
    createInput(element, {
      dragThreshold: 5,
      keyboard: true,
      onPress: presses,
      onDragStart: () => {},
      onRelease: releases,
    });
  });

  it("lets go of Space when the window loses focus, where no keyup will come", () => {
    space("keydown");
    window.dispatchEvent(event("blur"));
    expect(releases).toHaveBeenCalledExactlyOnceWith({ wasDrag: false, cancelled: true });

    space("keyup"); // Nothing is held any more
    space("keydown");
    expect(state().presses).toBe(2);
  });

  it("leaves Space to a button reached with the keyboard, not one left focused by a click", () => {
    expect(space("keydown", button(true)).defaultPrevented).toBe(false);
    expect(presses).not.toHaveBeenCalled();

    expect(space("keydown", button(false)).defaultPrevented).toBe(true);
    expect(presses).toHaveBeenCalledOnce();
  });

  it("presses with the main button only, leaving the others to the browser", () => {
    for (const mouseButton of [1, 2]) {
      const down = event("pointerdown", { button: mouseButton, pointerId: 1, clientX: 0, clientY: 0 });
      element.dispatchEvent(down);
      expect(down.defaultPrevented).toBe(false);
    }
    expect(presses).not.toHaveBeenCalled();

    element.dispatchEvent(event("pointerdown", { button: 0, pointerId: 1, clientX: 0, clientY: 0 }));
    expect(presses).toHaveBeenCalledOnce();
  });
});
