<script lang="ts">
  let {
    allowMultiple,
    onFiles,
  }: {
    allowMultiple: boolean;
    onFiles: (files: File[]) => void;
  } = $props();

  let photosInput: HTMLInputElement | null = $state(null);

  function pickFiles() {
    document.getElementById('file-upload')?.click();
  }

  function handlePhotos(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    if (files.length > 0) onFiles(allowMultiple ? files : files.slice(0, 1));
    input.value = '';
  }
</script>

<div class="pickers" data-testid="empty-pickers">
  <button type="button" onclick={pickFiles}>Files</button>
  <button type="button" class="primary" onclick={() => photosInput?.click()}>Photos</button>
  <input
    type="file"
    id="add-photos"
    accept="image/*"
    multiple={allowMultiple}
    hidden
    bind:this={photosInput}
    onchange={handlePhotos}
  />
</div>

<style>
  .pickers {
    display: flex;
    gap: 8px;
  }

  button {
    flex: 1 1 0;
    min-height: 52px;
    border-radius: 26px;
    font-size: 16px;
  }
</style>
