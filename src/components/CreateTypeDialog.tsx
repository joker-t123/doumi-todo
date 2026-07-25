import { BellRing, CalendarRange, X } from "lucide-react";
import { useEffect } from "react";

interface CreateTypeDialogProps {
  open: boolean;
  onClose: () => void;
  onChooseReminder: () => void;
  onChooseRoutine: () => void;
}

export function CreateTypeDialog({
  open,
  onClose,
  onChooseReminder,
  onChooseRoutine,
}: CreateTypeDialogProps) {
  useEffect(() => {
    if (!open) return;
    const listener = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [onClose, open]);

  if (!open) return null;
  return (
    <div
      className="editor-scrim create-type-scrim"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        className="create-type-dialog liquid-glass"
        role="dialog"
        aria-modal="true"
        aria-label="新建"
      >
        <header>
          <h2>新建</h2>
          <button type="button" className="round-icon" aria-label="关闭" onClick={onClose}>
            <X size={17} />
          </button>
        </header>
        <div className="create-type-options">
          <button type="button" autoFocus onClick={onChooseReminder}>
            <span className="create-type-icon reminder">
              <BellRing size={22} />
            </span>
            <strong>新建提醒</strong>
          </button>
          <button type="button" onClick={onChooseRoutine}>
            <span className="create-type-icon routine">
              <CalendarRange size={22} />
            </span>
            <strong>新建计划</strong>
          </button>
        </div>
      </section>
    </div>
  );
}
