<script lang="ts">
  /**
   * The text box for posts and replies. It grows with what's typed; with
   * markdown set (Lemmy bodies) it has a formatting bar and a Preview tab
   * showing the text as it'll read.
   */
  import { markdown as render } from "../lib/sanitize.ts";
  import Icon from "./Icon.svelte";
  import { lemmy } from "../lib/api.ts";

  let {
    value = $bindable(""),
    markdown = false,
    id,
    placeholder = "",
    rows = 3,
    maxlength,
    autofocus = false,
    label,
  }: {
    value?: string;
    markdown?: boolean;
    id?: string;
    placeholder?: string;
    rows?: number;
    maxlength?: number;
    autofocus?: boolean;
    label?: string;
  } = $props();

  let box = $state<HTMLTextAreaElement>();
  let preview = $state(false);
  let uploading = $state(0);
  let uploadError = $state("");

  /** Pictures go up to palm and in as Markdown, as Lemmy's own editor puts them. */
  async function addPictures(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const files = [...(input.files ?? [])].filter((f) => f.type.startsWith("image/"));
    input.value = "";
    if (!files.length) return;
    uploadError = "";
    const at = box?.selectionEnd ?? value.length;
    uploading = files.length;
    try {
      const parts: string[] = [];
      for (const f of files) {
        parts.push(`![](${await lemmy.uploadImage(f)})`);
        uploading--;
      }
      const before = value.slice(0, at);
      const insert = `${before && !before.endsWith("\n") ? "\n\n" : ""}${parts.join("\n\n")}\n`;
      value = before + insert + value.slice(at);
      queueMicrotask(() => {
        box?.focus();
        box?.setSelectionRange(at + insert.length, at + insert.length);
      });
    } catch (err) {
      uploadError = err instanceof Error ? err.message : String(err);
    } finally {
      uploading = 0;
    }
  }

  // Grow to fit the text, up to most of the screen; past that it scrolls.
  $effect(() => {
    void value;
    void preview;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight + 2, Math.round(innerHeight * 0.6))}px`;
  });

  $effect(() => {
    if (autofocus) box?.focus();
  });

  /** Wraps the selection (or a placeholder word) in before/after, keeping it selected. */
  function wrap(before: string, after = before, sample = "text") {
    if (!box) return;
    const { selectionStart: s, selectionEnd: e } = box;
    const picked = value.slice(s, e) || sample;
    value = value.slice(0, s) + before + picked + after + value.slice(e);
    queueMicrotask(() => {
      box?.focus();
      box?.setSelectionRange(s + before.length, s + before.length + picked.length);
    });
  }

  /** Puts prefix at the start of each selected line. */
  function lines(prefix: (i: number) => string) {
    if (!box) return;
    const { selectionStart: s, selectionEnd: e } = box;
    const start = value.lastIndexOf("\n", s - 1) + 1;
    const block = value.slice(start, e) || "";
    const done = block.split("\n").map((l, i) => prefix(i) + l).join("\n");
    value = value.slice(0, start) + done + value.slice(e);
    queueMicrotask(() => {
      box?.focus();
      box?.setSelectionRange(start, start + done.length);
    });
  }

  function link() {
    if (!box) return;
    const picked = value.slice(box.selectionStart, box.selectionEnd);
    if (/^https?:\/\//.test(picked)) wrap("[", `](${picked})`, "link");
    else wrap("[", "](https://)", picked || "link");
  }

  function spoiler() {
    wrap("\n::: spoiler Spoiler\n", "\n:::\n", "hidden text");
  }

  function keydown(e: KeyboardEvent) {
    // Cmd/Ctrl+Enter sends the form it's in.
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && box?.form) {
      e.preventDefault();
      box.form.requestSubmit();
      return;
    }
    if (!markdown || !(e.metaKey || e.ctrlKey)) return;
    if (e.key === "b") (e.preventDefault(), wrap("**"));
    else if (e.key === "i") (e.preventDefault(), wrap("*"));
    else if (e.key === "k") (e.preventDefault(), link());
  }
</script>

<div class="editor" class:md={markdown}>
  {#if markdown}
    <div class="bar" role="toolbar" aria-label="Formatting">
      <div class="tabs">
        <button type="button" aria-pressed={!preview} onclick={() => (preview = false)}>Write</button>
        <button type="button" aria-pressed={preview} onclick={() => (preview = true)}>Preview</button>
      </div>
      {#if !preview}
        <div class="tools">
          <button type="button" title="Bold (⌘B)" aria-label="Bold" onclick={() => wrap("**")}><strong>B</strong></button>
          <button type="button" title="Italic (⌘I)" aria-label="Italic" onclick={() => wrap("*")}><em>I</em></button>
          <button type="button" title="Strikethrough" aria-label="Strikethrough" onclick={() => wrap("~~")}><s>S</s></button>
          <button type="button" title="Link (⌘K)" aria-label="Link" onclick={link}><Icon name="link" size={15} /></button>
          <button type="button" title="Quote" aria-label="Quote" onclick={() => lines(() => "> ")}>❝</button>
          <button type="button" title="Code" aria-label="Code" onclick={() => (value.slice(box?.selectionStart ?? 0, box?.selectionEnd ?? 0).includes("\n") ? wrap("```\n", "\n```", "code") : wrap("`", "`", "code"))}><span class="mono">{"<>"}</span></button>
          <button type="button" title="List" aria-label="List" onclick={() => lines(() => "- ")}>•</button>
          <button type="button" title="Numbered list" aria-label="Numbered list" onclick={() => lines((i) => `${i + 1}. `)}><span class="mono">1.</span></button>
          <button type="button" title="Superscript" aria-label="Superscript" onclick={() => wrap("^")}>x<sup>2</sup></button>
          <button type="button" title="Spoiler" aria-label="Spoiler" onclick={spoiler}><Icon name="eye" size={15} /></button>
          <label class="pic" title="Add a picture" aria-label="Add a picture"><Icon name="image" size={15} /><input class="sr" type="file" accept="image/*" multiple onchange={addPictures} /></label>
        </div>
      {/if}
    </div>
  {/if}
  {#if preview}
    <div class="preview content">{#if value.trim()}{@html render(value)}{:else}<span class="meta">Nothing to preview yet.</span>{/if}</div>
  {:else}
    <textarea bind:this={box} {id} {rows} {placeholder} {maxlength} aria-label={label} bind:value onkeydown={keydown}></textarea>
  {/if}
  {#if uploading}<p class="note meta">Uploading {uploading} picture{uploading === 1 ? "" : "s"}…</p>{/if}
  {#if uploadError}<p class="note error">{uploadError}</p>{/if}
  {#if maxlength}<span class="left meta" class:near={value.length > maxlength * 0.9}>{maxlength - value.length}</span>{/if}
</div>

<style>
  .editor { position: relative; font-weight: 400; color: var(--ink); border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--surface); overflow: hidden; }
  .editor:focus-within { border-color: var(--ink-2); }
  .editor textarea { display: block; min-width: 0; box-shadow: none; width: 100%; border: 0; border-radius: 0; padding: 10px 12px; background: transparent; font: inherit; font-size: 15px; line-height: 1.5; resize: none; min-height: 3.5em; outline: none; height: auto; }
  .bar { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; padding: 4px 6px; border-bottom: 1px solid var(--line-soft); background: var(--sunk); }
  .tabs { display: flex; gap: 2px; margin-right: 4px; }
  .tabs button { height: 30px; padding: 0 10px; border-radius: 6px; font-size: 13px; color: var(--muted); }
  .tabs button[aria-pressed="true"] { background: var(--surface); color: var(--ink); font-weight: 600; box-shadow: 0 0 0 1px var(--line); }
  .tools { display: flex; gap: 0; overflow-x: auto; scrollbar-width: none; flex: 1; min-width: 0; }
  .tools button { flex-shrink: 0; width: 32px; height: 30px; border-radius: 6px; color: var(--ink-2); font-size: 14px; display: flex; align-items: center; justify-content: center; }
  .tools button:hover, .tools .pic:hover { background: var(--chip); }
  .tools .pic { flex-shrink: 0; width: 32px; height: 30px; border-radius: 6px; color: var(--ink-2); display: flex; align-items: center; justify-content: center; cursor: pointer; }
  .note { margin: 0; padding: 4px 12px 8px; font-size: 12px; }
  .tools .mono { font-size: 12px; }
  .preview { padding: 10px 12px; min-height: 5em; font-size: 15px; }
  .left { position: absolute; right: 8px; bottom: 4px; font-size: 11px; pointer-events: none; }
  .left.near { color: var(--danger); }
</style>
