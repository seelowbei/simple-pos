import { Dialog } from "radix-ui";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Button } from "../../components/ui/Button.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { centredCrop, clampCrop, cropSquare, MAX_ZOOM, movePhoto } from "./crop.ts";
import { cropPhoto, photoSize } from "./photo.ts";

const arrows: Record<string, [right: number, down: number]> = {
  ArrowLeft: [-0.05, 0],
  ArrowRight: [0.05, 0],
  ArrowUp: [0, -0.05],
  ArrowDown: [0, 0.05],
};

type CropDialogProps = {
  photo: HTMLImageElement;
  onCrop: (jpeg: Blob) => void;
  onCancel: () => void;
  /** Runs after closing, to put keyboard focus back. */
  onClosed: () => void;
};

export function CropDialog({ photo, onCrop, onCancel, onClosed }: CropDialogProps) {
  const size = photoSize(photo);
  const [crop, setCrop] = useState(() => centredCrop(size));
  const [status, setStatus] = useState<"ready" | "busy" | "failed">("ready");
  const lastPoint = useRef<{ id: number; x: number; y: number } | null>(null);
  const { left, top, side } = cropSquare(size, crop);
  const percent = (pixels: number) => `${(pixels / side) * 100}%`;

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (lastPoint.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    lastPoint.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  };
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    const last = lastPoint.current;
    if (last?.id !== event.pointerId) return;
    const { width } = event.currentTarget.getBoundingClientRect();
    const right = (event.clientX - last.x) / width;
    const down = (event.clientY - last.y) / width;
    lastPoint.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    setCrop((current) => movePhoto(size, current, right, down));
  };
  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (lastPoint.current?.id === event.pointerId) lastPoint.current = null;
  };
  const moveWithArrows = (event: KeyboardEvent) => {
    const step = arrows[event.key];
    if (!step) return;
    event.preventDefault();
    setCrop((current) => movePhoto(size, current, ...step));
  };

  const save = async () => {
    setStatus("busy");
    try {
      onCrop(await cropPhoto(photo, crop));
    } catch {
      setStatus("failed");
    }
  };

  return (
    <Dialog.Root open onOpenChange={onCancel}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <Dialog.Content
          onInteractOutside={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onClosed();
          }}
          className="fixed inset-0 z-50 flex flex-col gap-4 overflow-y-auto bg-background p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] wide:inset-auto wide:top-1/2 wide:left-1/2 wide:max-h-dvh wide:w-100 wide:-translate-1/2 wide:rounded-tile wide:p-6"
        >
          <div>
            <Dialog.Title className="text-[22px] font-semibold">Crop photo</Dialog.Title>
            <Dialog.Description className="mt-1 text-muted-foreground">
              Drag the photo to choose the part to show.
            </Dialog.Description>
          </div>
          {status === "failed" && (
            <Notice tone="problem">
              <strong>We couldn’t crop that photo.</strong> Cancel and choose another one.
            </Notice>
          )}
          <div
            role="group"
            tabIndex={0}
            aria-label="Photo position. Use the arrow keys to move the photo."
            onPointerDown={startDrag}
            onPointerMove={drag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onKeyDown={moveWithArrows}
            className="relative mx-auto aspect-square w-full max-w-[min(100%,55dvh)] shrink-0 cursor-grab touch-none overflow-hidden rounded-tile bg-muted select-none active:cursor-grabbing"
          >
            <img
              src={photo.src}
              alt=""
              draggable={false}
              className="absolute max-w-none"
              style={{
                left: percent(-left),
                top: percent(-top),
                width: percent(size.width),
                height: percent(size.height),
              }}
            />
          </div>
          <label className="flex min-h-11 items-center gap-4 font-semibold">
            Zoom
            <input
              type="range"
              min={1}
              max={MAX_ZOOM}
              step={0.05}
              value={crop.zoom}
              onChange={(event) => {
                const zoom = Number(event.target.value);
                setCrop((current) => clampCrop(size, { ...current, zoom }));
              }}
              className="h-11 min-w-0 flex-1 accent-primary"
            />
          </label>
          <div className="mt-auto flex flex-col gap-2.5">
            <Button size="large" busy={status === "busy"} onClick={() => void save()}>
              Use photo
            </Button>
            <Button variant="outline" onClick={onCancel}>
              Cancel
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
