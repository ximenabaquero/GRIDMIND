import { beforeEach, describe, expect, it } from "vitest";
import { useUIStore } from "@/app/store/uiStore";

describe("uiStore.closeLocked", () => {
  beforeEach(() => useUIStore.getState().closeModal());

  it("the dismiss gestures wait while the scanner saves, and work again afterwards", () => {
    const { openScanTasksModal, setCloseLocked, requestCloseModal } = useUIStore.getState();
    openScanTasksModal();
    setCloseLocked(true);
    requestCloseModal();
    expect(useUIStore.getState().modal).toEqual({ kind: "scanTasks" });

    setCloseLocked(false);
    requestCloseModal();
    expect(useUIStore.getState().modal).toBeNull();
  });

  it("closing the modal right away never leaves the next one locked", () => {
    const { openScanTasksModal, setCloseLocked, closeModal } = useUIStore.getState();
    openScanTasksModal();
    setCloseLocked(true);
    closeModal();
    expect(useUIStore.getState()).toMatchObject({ modal: null, closeLocked: false });
  });
});
