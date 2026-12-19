import { useEffect, useId, useRef, useState } from "react";
import {
  ApiError,
  type DataPackImportMode,
  exportDataPackUrl,
  importDataPack,
  uploadAsset
} from "../api.js";

export interface DataPackDialogProps {
  isOpen: boolean;
  onClose: () => void;
  writable: boolean;
  onDataUpdated: () => Promise<void> | void;
}

export function DataPackDialog({
  isOpen,
  onClose,
  writable,
  onDataUpdated
}: DataPackDialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const packInputRef = useRef<HTMLInputElement | null>(null);
  const assetInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<DataPackImportMode>("merge");
  const [packFile, setPackFile] = useState<File | null>(null);
  const [packDragOver, setPackDragOver] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  const [importError, setImportError] = useState<{ message: string; details?: string[] } | null>(
    null
  );

  const [assetFile, setAssetFile] = useState<File | null>(null);
  const [assetFilename, setAssetFilename] = useState("");
  const [uploadingAsset, setUploadingAsset] = useState(false);
  const [assetSuccess, setAssetSuccess] = useState<string | null>(null);
  const [assetError, setAssetError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      setImportSuccess(null);
      setImportError(null);
      setAssetSuccess(null);
      setAssetError(null);
      if (typeof dialog.showModal === "function") {
        if (!dialog.open) {
          dialog.showModal();
        }
      } else {
        dialog.setAttribute("open", "");
      }
    } else {
      if (typeof dialog.close === "function") {
        if (dialog.open) {
          dialog.close();
        }
      } else {
        dialog.removeAttribute("open");
      }
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      onClose();
    };
    const handleCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };

    dialog.addEventListener("close", handleClose);
    dialog.addEventListener("cancel", handleCancel);

    let pressedOutside = false;
    const isOutside = (clientX: number, clientY: number) => {
      const rect = dialog.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return false;
      return (
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      );
    };
    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e.clientX, e.clientY);
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e.clientX, e.clientY)) {
        onClose();
      }
      pressedOutside = false;
    };

    const needsFallback =
      typeof HTMLDialogElement !== "undefined" &&
      !("closedBy" in HTMLDialogElement.prototype);
    if (needsFallback) {
      dialog.addEventListener("pointerdown", handlePointerDown);
      dialog.addEventListener("pointerup", handlePointerUp);
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("cancel", handleCancel);
      if (needsFallback) {
        dialog.removeEventListener("pointerdown", handlePointerDown);
        dialog.removeEventListener("pointerup", handlePointerUp);
      }
    };
  }, [onClose]);

  const handlePackSelect = (file: File | null) => {
    setPackFile(file);
    setImportSuccess(null);
    setImportError(null);
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!packFile || importing || !writable) return;

    setImporting(true);
    setImportSuccess(null);
    setImportError(null);
    try {
      const res = await importDataPack(packFile, mode);
      const count = res.filesImported.length;
      setImportSuccess(
        `Imported ${count} file${count === 1 ? "" : "s"} (${res.mode === "replace" ? "full replace" : "merge"} mode).`
      );
      setPackFile(null);
      if (packInputRef.current) {
        packInputRef.current.value = "";
      }
      await onDataUpdated();
    } catch (err) {
      if (err instanceof ApiError) {
        setImportError({ message: err.message, details: err.details });
      } else {
        setImportError({ message: err instanceof Error ? err.message : String(err) });
      }
    } finally {
      setImporting(false);
    }
  };

  const handleAssetSelect = (file: File | null) => {
    setAssetFile(file);
    if (file) {
      setAssetFilename(file.name);
    }
    setAssetSuccess(null);
    setAssetError(null);
  };

  const handleAssetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetName = assetFilename.trim();
    if (!assetFile || !targetName || uploadingAsset || !writable) return;

    setUploadingAsset(true);
    setAssetSuccess(null);
    setAssetError(null);
    try {
      const res = await uploadAsset(targetName, assetFile);
      setAssetSuccess(`Uploaded ${res.asset} (${res.bytes.toLocaleString()} bytes).`);
      setAssetFile(null);
      if (assetInputRef.current) {
        assetInputRef.current.value = "";
      }
      await onDataUpdated();
    } catch (err) {
      setAssetError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploadingAsset(false);
    }
  };

  const dialogProps = { closedby: "any" } as Record<string, string>;

  return (
    <dialog
      ref={dialogRef}
      {...dialogProps}
      aria-labelledby={titleId}
      className="datapack-dialog"
    >
      {isOpen && (
        <div className="datapack-surface">
          <div className="datapack-header">
            <h1 id={titleId} className="datapack-title">
              Data Pack &amp; Assets
            </h1>
            <button
              type="button"
              className="atlas-btn atlas-btn-subtle"
              onClick={onClose}
              aria-label="Close data pack dialog"
            >
              Close
            </button>
          </div>

          <div className="datapack-body">
            {!writable && (
              <p className="atlas-inline-error" role="status">
                Data directory is read-only. Uploads are disabled, but you can still export a backup.
              </p>
            )}

            <section className="datapack-section" aria-label="Import Data Pack">
              <h2 className="datapack-section-title">Import Data Pack (.tar.gz, .tgz, .zip)</h2>
              <form className="datapack-form" onSubmit={handleImportSubmit}>
                <fieldset className="datapack-mode-group">
                  <legend>Import mode</legend>
                  <label className="datapack-radio-label">
                    <input
                      type="radio"
                      name="datapack-mode"
                      value="merge"
                      checked={mode === "merge"}
                      onChange={() => setMode("merge")}
                      disabled={!writable || importing}
                    />
                    <span>Merge / Update (preserve untouched files)</span>
                  </label>
                  <label className="datapack-radio-label">
                    <input
                      type="radio"
                      name="datapack-mode"
                      value="replace"
                      checked={mode === "replace"}
                      onChange={() => setMode("replace")}
                      disabled={!writable || importing}
                    />
                    <span>Full Replace (overwrite entire pack)</span>
                  </label>
                </fieldset>

                <div
                  className="datapack-dropzone"
                  data-drag-over={packDragOver ? "true" : "false"}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setPackDragOver(true);
                  }}
                  onDragLeave={() => setPackDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setPackDragOver(false);
                    const dropped = e.dataTransfer.files?.[0] ?? null;
                    if (dropped) handlePackSelect(dropped);
                  }}
                >
                  <label className="datapack-file-label">
                    <span>Choose archive (.tar.gz, .tgz, .zip) or drop here</span>
                    <input
                      ref={packInputRef}
                      type="file"
                      accept=".tar.gz,.tgz,.zip,application/gzip,application/x-gzip,application/zip"
                      onChange={(e) => handlePackSelect(e.target.files?.[0] ?? null)}
                      disabled={!writable || importing}
                    />
                  </label>
                  {packFile && (
                    <p className="atlas-muted-text">
                      Selected: <strong>{packFile.name}</strong> ({packFile.size.toLocaleString()}{" "}
                      bytes)
                    </p>
                  )}
                </div>

                <div className="datapack-actions">
                  <button
                    type="submit"
                    className="atlas-btn atlas-btn-primary"
                    disabled={!writable || !packFile || importing}
                  >
                    {importing ? "Uploading…" : "Upload & Apply"}
                  </button>
                </div>

                {importSuccess && (
                  <p className="atlas-inline-success" role="status">
                    {importSuccess}
                  </p>
                )}

                {importError && (
                  <div className="datapack-error-box" role="alert">
                    <p className="atlas-inline-error">{importError.message}</p>
                    {importError.details && importError.details.length > 0 && (
                      <ul className="datapack-error-list">
                        {importError.details.map((detail, idx) => (
                          <li key={idx}>{detail}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </form>
            </section>

            <section className="datapack-section" aria-label="Quick Single Asset Upload">
              <h2 className="datapack-section-title">
                Quick Single Asset Upload (.svg, .png, .jpg, .webp)
              </h2>
              <form className="datapack-form" onSubmit={handleAssetSubmit}>
                <label className="form-field">
                  <span>Image file</span>
                  <input
                    ref={assetInputRef}
                    type="file"
                    accept=".svg,.png,.jpg,.jpeg,.webp,image/svg+xml,image/png,image/jpeg,image/webp"
                    onChange={(e) => handleAssetSelect(e.target.files?.[0] ?? null)}
                    disabled={!writable || uploadingAsset}
                  />
                </label>

                <label className="form-field">
                  <span>Target filename inside assets/</span>
                  <input
                    type="text"
                    placeholder="e.g. floor-upper.svg"
                    value={assetFilename}
                    onChange={(e) => setAssetFilename(e.target.value)}
                    disabled={!writable || uploadingAsset}
                  />
                </label>

                <div className="datapack-actions">
                  <button
                    type="submit"
                    className="atlas-btn atlas-btn-primary"
                    disabled={!writable || !assetFile || !assetFilename.trim() || uploadingAsset}
                  >
                    {uploadingAsset ? "Uploading…" : "Upload Asset"}
                  </button>
                </div>

                {assetSuccess && (
                  <p className="atlas-inline-success" role="status">
                    {assetSuccess}
                  </p>
                )}

                {assetError && (
                  <p className="atlas-inline-error" role="alert">
                    {assetError}
                  </p>
                )}
              </form>
            </section>

            <section className="datapack-section" aria-label="Export Live Data Pack">
              <h2 className="datapack-section-title">Export Live Data Pack</h2>
              <p className="atlas-muted-text">
                Download a complete <code>.tar.gz</code> snapshot of your current manifest, layers,
                entities, notes, and assets.
              </p>
              <div className="datapack-actions">
                <a
                  className="atlas-btn atlas-btn-subtle datapack-download-link"
                  href={exportDataPackUrl()}
                  download="home-atlas-data.tar.gz"
                >
                  Download Data Pack (.tar.gz)
                </a>
              </div>
            </section>
          </div>
        </div>
      )}
    </dialog>
  );
}
