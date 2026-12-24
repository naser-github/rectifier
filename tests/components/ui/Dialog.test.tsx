import "@testing-library/jest-dom/vitest";

import { fireEvent, render as renderBare, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { Dialog } from "../../../src/components/ui/Dialog";
import { TooltipProvider } from "../../../src/components/ui/Tooltip";

const render = (ui: ReactElement) => renderBare(ui, { wrapper: TooltipProvider });

describe("Dialog", () => {
  // The Close tooltip measures its trigger when focus opens it.
  beforeAll(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
  });

  it("renders nothing when closed", () => {
    const { container } = render(
      <Dialog open={false} onClose={vi.fn()}>
        <p>Hidden content</p>
      </Dialog>,
    );

    expect(container.innerHTML).toBe("");
  });

  it("renders content when open", () => {
    render(
      <Dialog open={true} onClose={vi.fn()}>
        <p>Dialog content</p>
      </Dialog>,
    );

    expect(screen.getByText("Dialog content")).toBeInTheDocument();
  });

  it("renders title when provided", () => {
    render(
      <Dialog open={true} onClose={vi.fn()} title="Repair Preview">
        <p>Content</p>
      </Dialog>,
    );

    expect(screen.getByText("Repair Preview")).toBeInTheDocument();
  });

  it("renders actions when provided", () => {
    render(
      <Dialog open={true} onClose={vi.fn()} actions={<button>Accept</button>}>
        <p>Content</p>
      </Dialog>,
    );

    expect(screen.getByRole("button", { name: "Accept" })).toBeInTheDocument();
  });

  it("has accessible dialog role and aria-modal", () => {
    render(
      <Dialog open={true} onClose={vi.fn()}>
        <p>Accessible</p>
      </Dialog>,
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
  });

  it("closes on Escape key", () => {
    const onClose = vi.fn();

    render(
      <Dialog open={true} onClose={onClose}>
        <p>Press Escape</p>
      </Dialog>,
    );

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("cycles Tab and Shift+Tab inside the dialog", () => {
    render(
      <Dialog
        open={true}
        onClose={vi.fn()}
        title="Title"
        actions={<button>Last</button>}
      >
        <p>Content</p>
      </Dialog>,
    );
    const close = screen.getByRole("button", { name: "Close" });
    const last = screen.getByRole("button", { name: "Last" });

    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(close).toHaveFocus();
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(last).toHaveFocus();
    screen.getByRole("heading", { name: "Title" }).focus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(last).toHaveFocus();
  });

  it("is labelled by its heading, described, and leaves the page inert", () => {
    const { container, unmount } = render(
      <Dialog open={true} onClose={vi.fn()} title="Title" description="One line">
        <p>Content</p>
      </Dialog>,
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAccessibleName("Title");
    expect(dialog).toHaveAccessibleDescription("One line");
    expect(screen.getByRole("heading", { name: "Title" })).toHaveFocus();
    expect(container).toHaveAttribute("inert");
    unmount();
    expect(container).not.toHaveAttribute("inert");
  });
});
