import { TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ItemImage } from "../../components/ItemImage.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { CropDialog } from "./CropDialog.tsx";
import { closePhoto, openPhoto } from "./photo.ts";

type PhotoFieldProps = {
  itemName: string;
  savedUrl: string | null;
  /** A new JPEG, null to remove the photo, or undefined to leave it as it is. */
  photo: Blob | null | undefined;
  onChange: (photo: Blob | null | undefined) => void;
};

export function PhotoField({ itemName, savedUrl, photo, onChange }: PhotoFieldProps) {
  const [preview, setPreview] = useState<string | null>(null);
  const [cropping, setCropping] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const chooseButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (cropping) return () => closePhoto(cropping);
  }, [cropping]);
  useEffect(() => {
    if (preview) return () => URL.revokeObjectURL(preview);
  }, [preview]);

  const url = photo === undefined ? savedUrl : photo && preview;

  const choose = async (file: File) => {
    setFailed(false);
    try {
      setCropping(await openPhoto(file));
    } catch {
      setFailed(true);
    }
  };

  return (
    <div>
      <div className="flex items-center gap-4">
        <ItemImage name={itemName} src={url} className="size-28 rounded-tile wide:size-32" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Button
            ref={chooseButton}
            variant="outline"
            aria-label={url ? "Replace photo" : undefined}
            onClick={() => fileInput.current?.click()}
          >
            {url ? "Replace" : "Add photo"}
          </Button>
          {url && (
            <Button
              variant="ghost"
              aria-label="Remove photo"
              onClick={() => {
                setFailed(false);
                onChange(savedUrl ? null : undefined);
                chooseButton.current?.focus();
              }}
            >
              Remove
            </Button>
          )}
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            aria-label="Photo file"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              // Cleared, so choosing the same file again still counts as a change.
              event.target.value = "";
              if (file) void choose(file);
            }}
          />
        </div>
      </div>
      <div role="alert">
        {failed && (
          <p className="mt-2 flex items-center gap-1.5 text-[15px] font-semibold text-problem-foreground">
            <TriangleAlert aria-hidden className="size-4 shrink-0" />
            We can’t open that photo. Choose a JPEG or PNG.
          </p>
        )}
      </div>
      {cropping && (
        <CropDialog
          photo={cropping}
          onCrop={(jpeg) => {
            setPreview(URL.createObjectURL(jpeg));
            onChange(jpeg);
            setCropping(null);
          }}
          onCancel={() => setCropping(null)}
          onClosed={() => chooseButton.current?.focus()}
        />
      )}
    </div>
  );
}
