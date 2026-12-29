"use client";
import { useUIStore } from "@/app/store/uiStore";
import { Modal } from "./Modal";
import { PixelTile } from "./pixel/PixelTile";
import { TrackIcon } from "./pixel/TrackIcon";
import { ActivityModal } from "@/app/features/activity/ActivityModal";
import { TrackForm } from "@/app/features/tracks/TrackForm";
import { TrackTasksModal } from "@/app/features/tasks/TrackTasksModal";
import { BossResultModal } from "@/app/features/boss/BossResultModal";
import { ScanTasksModal } from "@/app/features/scanner/ScanTasksModal";
import { AiStartModal } from "@/app/features/ai-start/AiStartModal";

export function ModalController() {
  const { modal, closeModal, requestCloseModal } = useUIStore();

  return (
    <>
      {/* Activity modal (unified for all track types). Dismissing it goes
          through requestCloseModal, which asks before dropping a running session.
          Keyed by cell: opening another cell's modal while one is open (e.g.
          "Ir a esa sesión") starts from that cell's state, not this one's. */}
      <Modal
        open={modal?.kind === "activity"}
        onClose={requestCloseModal}
        title={modal?.kind === "activity" ? modal.track.name : undefined}
        titleIcon={modal?.kind === "activity" ? <TrackIcon track={modal.track} /> : undefined}
      >
        {modal?.kind === "activity" && (
          <ActivityModal key={modal.cell.id} track={modal.track} cell={modal.cell} />
        )}
      </Modal>

      {/* Add track modal */}
      <Modal open={modal?.kind === "addTrack"} onClose={closeModal} title="Nuevo track">
        {modal?.kind === "addTrack" && <TrackForm />}
      </Modal>

      {/* Edit track modal */}
      <Modal
        open={modal?.kind === "editTrack"}
        onClose={closeModal}
        title="Editar track"
      >
        {modal?.kind === "editTrack" && <TrackForm existing={modal.track} />}
      </Modal>

      {/* Per-track weekly tasks modal */}
      <Modal
        open={modal?.kind === "trackTasks"}
        onClose={closeModal}
        title={modal?.kind === "trackTasks" ? modal.track.name : undefined}
        titleIcon={modal?.kind === "trackTasks" ? <TrackIcon track={modal.track} /> : undefined}
      >
        {modal?.kind === "trackTasks" && (
          <TrackTasksModal track={modal.track} weekId={modal.weekId} />
        )}
      </Modal>

      {/* Boss result modal */}
      <Modal
        open={modal?.kind === "bossResult"}
        onClose={closeModal}
        title={modal?.kind === "bossResult" ? "Batalla semanal" : undefined}
      >
        {modal?.kind === "bossResult" && <BossResultModal data={modal.data} />}
      </Modal>

      {/* Photo scanner. Through requestCloseModal, which ignores the gesture
          while the tasks are being saved. */}
      <Modal
        open={modal?.kind === "scanTasks"}
        onClose={requestCloseModal}
        title="Escanear tareas"
        titleIcon={<PixelTile name="camera" />}
        wide
      >
        {modal?.kind === "scanTasks" && <ScanTasksModal />}
      </Modal>

      {/* "Empezar con IA": opened from any list of tasks, over whichever modal has it. */}
      <AiStartModal />
    </>
  );
}
