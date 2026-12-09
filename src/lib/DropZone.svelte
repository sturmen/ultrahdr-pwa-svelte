<script lang="ts">
  import { createEventDispatcher } from "svelte";
  import {
    ACCEPTED_IMAGE_INPUT_TYPES,
    isSupportedImageInputName,
    SUPPORTED_FORMATS_LABEL,
  } from "./image-family.ts";

  export let allowMultiple = true;
  /** target: the large empty-state add target; hint: a small drop strip. */
  export let variant: "target" | "hint" = "target";
  export let inputId = "file-upload";

  type DropZoneEvents = {
    files: File[];
  };

  type FileSystemEntryLike = {
    isFile: boolean;
    isDirectory: boolean;
    name: string;
    file?: (
      successCallback: (file: File) => void,
      errorCallback?: (error: DOMException) => void,
    ) => void;
    createReader?: () => {
      readEntries: (
        successCallback: (entries: FileSystemEntryLike[]) => void,
        errorCallback?: (error: DOMException) => void,
      ) => void;
    };
  };

  type DataTransferItemWithDirectoryApis = DataTransferItem & {
    webkitGetAsEntry?: () => FileSystemEntryLike | null;
    getAsFileSystemHandle?: () => Promise<FileSystemHandleLike | null>;
  };

  type FileSystemHandleLike = {
    kind?: string;
    getFile?: () => Promise<File>;
    values?: () => AsyncIterable<FileSystemHandleLike>;
  };

  const dispatch = createEventDispatcher<DropZoneEvents>();
  let isDragOver = false;
  let inputElement: HTMLInputElement | null = null;

  function isEligibleFile(fileName: string): boolean {
    return isSupportedImageInputName(fileName);
  }

  // Recursively read all files from a FileSystemDirectoryEntry
  async function readDirectoryRecursively(directoryEntry: FileSystemEntryLike): Promise<File[]> {
    const files: File[] = [];
    const reader = directoryEntry.createReader?.();
    if (!reader) {
      return files;
    }

    // readEntries may not return all entries in one call, so we loop
    const readAllEntries = (): Promise<FileSystemEntryLike[]> => {
      return new Promise((resolve, reject) => {
        const allEntries: FileSystemEntryLike[] = [];
        const readBatch = () => {
          reader.readEntries((entries) => {
            if (entries.length === 0) {
              resolve(allEntries);
            } else {
              allEntries.push(...entries);
              readBatch();
            }
          }, reject);
        };
        readBatch();
      });
    };

    const entries = await readAllEntries();

    for (const entry of entries) {
      if (entry.isFile) {
        try {
          const file = await new Promise<File>((resolve, reject) => {
            entry.file?.(resolve, reject);
          });
          if (isEligibleFile(file.name)) {
            files.push(file);
          }
        } catch (err) {
          console.warn("Failed to read file:", entry.name, err);
        }
      } else if (entry.isDirectory) {
        const subFiles = await readDirectoryRecursively(entry);
        files.push(...subFiles);
      }
    }

    return files;
  }

  async function readHandleRecursively(handle: FileSystemHandleLike | null): Promise<File[]> {
    if (!handle || typeof handle !== "object") {
      return [];
    }
    if (handle.kind === "file" && typeof handle.getFile === "function") {
      try {
        const file = await handle.getFile();
        return file && isEligibleFile(file.name) ? [file] : [];
      } catch (err) {
        console.warn("Failed to read file handle:", err);
        return [];
      }
    }

    if (handle.kind !== "directory" || typeof handle.values !== "function") {
      return [];
    }

    const files: File[] = [];
    try {
      for await (const childHandle of handle.values()) {
        const childFiles = await readHandleRecursively(childHandle);
        files.push(...childFiles);
      }
    } catch (err) {
      console.warn("Failed to read directory handle:", err);
    }
    return files;
  }

  // Extract files from DataTransferItemList, handling both files and directories
  async function extractFilesFromDataTransfer(dataTransfer: DataTransfer | null): Promise<File[]> {
    const files: File[] = [];
    if (!dataTransfer) {
      return files;
    }
    const items = dataTransfer.items;

    if (!items) {
      // Fallback: no items API, just use files directly
      return Array.from(dataTransfer.files).filter((f) =>
        isEligibleFile(f.name),
      );
    }

    const promises: Promise<File[]>[] = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i] as DataTransferItemWithDirectoryApis;
      if (item.kind === "file") {
        if (typeof item.getAsFileSystemHandle === "function") {
          promises.push(
            (async () => {
              try {
                const handle = await item.getAsFileSystemHandle();
                return await readHandleRecursively(handle);
              } catch (err) {
                console.warn("Failed to read dropped handle:", err);
                return [];
              }
            })(),
          );
          continue;
        }

        const entry = item.webkitGetAsEntry?.();
        if (entry) {
          if (entry.isDirectory) {
            promises.push(readDirectoryRecursively(entry));
          } else if (entry.isFile) {
            promises.push(
              (async () => {
                try {
                  const file = await new Promise<File>((resolve, reject) => {
                    entry.file?.(resolve, reject);
                  });
                  if (isEligibleFile(file.name)) {
                    return [file];
                  }
                  return [];
                } catch (err) {
                  console.warn("Failed to read file:", entry.name, err);
                  return [];
                }
              })(),
            );
          }
        } else {
          // Fallback if webkitGetAsEntry is not available
          const file =
            typeof item.getAsFile === "function" ? item.getAsFile() : null;
          if (file && isEligibleFile(file.name)) {
            files.push(file);
          }
        }
      }
    }

    const results = await Promise.all(promises);
    for (const result of results) {
      files.push(...result);
    }

    return files;
  }

  function normalizeSelectedFiles(fileCollection: FileList | File[]): File[] {
    const files = Array.from(fileCollection || []);
    return allowMultiple ? files : files.slice(0, 1);
  }

  function handleDragOver(e: DragEvent) {
    e.preventDefault();
    isDragOver = true;
  }

  function handleDragLeave() {
    isDragOver = false;
  }

  async function handleDrop(e: DragEvent) {
    e.preventDefault();
    isDragOver = false;

    const files = await extractFilesFromDataTransfer(e.dataTransfer);
    if (files.length > 0) {
      dispatch("files", normalizeSelectedFiles(files));
    }
  }

  function handleFiles(e: Event) {
    const target = e.target as HTMLInputElement | null;
    if (target?.files && target.files.length > 0) {
      dispatch("files", normalizeSelectedFiles(target.files));
    }
  }

  function openPicker() {
    inputElement?.click();
  }
</script>

<div
  class="drop-zone {variant}"
  class:active={isDragOver}
  on:dragover={handleDragOver}
  on:dragleave={handleDragLeave}
  on:drop={handleDrop}
  role="region"
  aria-label="Drop images"
  data-testid="upload-drop-zone"
>
  <input
    type="file"
    id={inputId}
    multiple={allowMultiple}
    accept={ACCEPTED_IMAGE_INPUT_TYPES}
    on:change={handleFiles}
    bind:this={inputElement}
    hidden
  />
  {#if variant === "target"}
    <button type="button" class="target" on:click={openPicker} aria-label="Add images" aria-describedby="drop-formats">
      <svg aria-hidden="true" width="56" height="56" viewBox="0 0 56 56" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="12" width="40" height="32" rx="6" /><path d="M8 36l11-10 9 8 6-5 14 11" /><circle cx="38" cy="22" r="3" /></svg>
      <span class="title">Add images</span>
      <span class="formats" id="drop-formats">{SUPPORTED_FORMATS_LABEL}</span>
    </button>
  {:else}
    <button type="button" class="hint" on:click={openPicker}>Drop images here</button>
  {/if}
</div>

<style>
  .drop-zone {
    display: flex;
    min-height: 0;
    border-radius: var(--radius-xl);
    border: 1px dashed var(--border-dashed);
    transition: border-color 160ms ease, background-color 160ms ease;
  }

  .drop-zone.target {
    flex-grow: 1;
  }

  .drop-zone.hint {
    flex-grow: 0;
    border-radius: var(--radius-md);
  }

  .drop-zone.active {
    border-color: var(--primary-color);
    background: rgba(255, 178, 36, 0.08);
  }

  button.target,
  button.hint {
    flex-grow: 1;
    background: transparent;
    border-radius: inherit;
  }

  button.target {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 16px;
    color: var(--primary-color);
  }

  .title {
    font-size: 22px;
    font-weight: 600;
    color: var(--text-color);
  }

  .formats {
    font-size: 14px;
    font-weight: 400;
    color: var(--text-secondary);
  }

  button.hint {
    min-height: 52px;
    font-size: 13px;
    font-weight: 400;
    color: var(--text-secondary);
  }
</style>
