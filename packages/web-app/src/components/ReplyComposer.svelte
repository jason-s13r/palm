<script lang="ts">
  import { untrack } from "svelte";
  import { mastodon, type MStatus } from "../lib/api.ts";
  import { auth } from "../lib/auth.svelte.ts";
  import Editor from "./Editor.svelte";
  import Icon from "./Icon.svelte";

  /**
   * A reply to a status, written where the reply button was pressed: text,
   * up to four photos or a poll, a content warning, and who sees it.
   */
  let { parent, onposted, oncancel }: { parent: MStatus; onposted: (status: MStatus) => void; oncancel: () => void } = $props();

  // Set once, when the box opens: the people it answers named at the start (as
  // Mastodon's apps do), and the parent's audience and content warning.
  const start = untrack(() => {
    const mentions = [parent.account, ...(parent.mentions ?? [])]
      .map((m) => m.acct)
      .filter((acct, i, all) => acct !== auth.current?.acct && all.indexOf(acct) === i);
    const v = parent.visibility;
    return {
      text: mentions.length ? `${mentions.map((a) => `@${a}`).join(" ")} ` : "",
      visibility: v === "direct" || v === "private" || v === "unlisted" ? v : "public",
      cw: parent.spoiler_text ?? "",
    };
  });
  let text = $state(start.text);
  let visibility = $state(start.visibility);
  let cw = $state(start.cw);
  let showCw = $state(!!start.cw);
  let files = $state<File[]>([]);
  let previews = $derived(files.map((f) => URL.createObjectURL(f)));
  let alt = $state<string[]>([]);
  let showPoll = $state(false);
  let options = $state(["", ""]);
  let pollFor = $state(86400);
  let multiple = $state(false);
  let busy = $state(false);
  let error = $state("");

  const POLL_FOR = [
    [300, "5 minutes"],
    [3600, "1 hour"],
    [21600, "6 hours"],
    [86400, "1 day"],
    [259200, "3 days"],
    [604800, "7 days"],
  ] as const;
  const VIS = { public: ["globe", "Public"], unlisted: ["unlisted", "Unlisted"], private: ["lock", "Followers"], direct: ["at", "Mentioned only"] } as const;

  function pick(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const picked = [...(input.files ?? [])].filter((f) => f.type.startsWith("image/") || f.type.startsWith("video/"));
    input.value = "";
    files = [...files, ...picked].slice(0, 4);
    showPoll = false;
  }

  async function send(e: SubmitEvent) {
    e.preventDefault();
    const opts = options.map((o) => o.trim()).filter(Boolean);
    if (showPoll && opts.length < 2) return void (error = "A poll needs at least two options.");
    if (!text.trim() && !files.length) return;
    busy = true;
    error = "";
    try {
      const media_ids: string[] = [];
      for (const [i, f] of files.entries()) media_ids.push((await mastodon.upload(f, alt[i] || undefined)).id);
      const posted = await mastodon.publish({
        status: text,
        visibility,
        in_reply_to_id: parent.id,
        ...(showCw && cw.trim() ? { spoiler_text: cw.trim() } : {}),
        ...(media_ids.length ? { media_ids } : {}),
        ...(showPoll && !media_ids.length ? { poll: { options: opts, expires_in: pollFor, multiple } } : {}),
      });
      onposted(posted);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<form class="reply" onsubmit={send} onclick={(e) => e.stopPropagation()}>
  {#if showCw}<input class="field" bind:value={cw} placeholder="Content warning" aria-label="Content warning" />{/if}
  <Editor autofocus bind:value={text} label="Reply to {parent.account.acct}" placeholder="Write a reply" />
  {#if files.length}
    <div class="tiles">
      {#each files as f, i (f.name + f.size + i)}
        <div class="tile">
          {#if f.type.startsWith("image/")}<img src={previews[i]} alt={alt[i] ?? ""} />{:else}<span class="meta">{f.name}</span>{/if}
          <button type="button" class="x" aria-label="Remove" onclick={() => ((files = files.filter((_, j) => j !== i)), (alt = alt.filter((_, j) => j !== i)))}><Icon name="close" size={12} /></button>
          <input class="alt" bind:value={alt[i]} placeholder="Description" aria-label="Description of {f.name}" />
        </div>
      {/each}
    </div>
  {/if}
  {#if showPoll}
    <div class="poll">
      {#each options as _, i (i)}
        <div class="opt">
          <input class="field" bind:value={options[i]} maxlength="50" placeholder="Option {i + 1}" aria-label="Option {i + 1}" />
          {#if options.length > 2}<button type="button" class="icon" aria-label="Remove option {i + 1}" onclick={() => (options = options.filter((_, j) => j !== i))}><Icon name="close" size={14} /></button>{/if}
        </div>
      {/each}
      <div class="opt">
        {#if options.length < 4}<button type="button" class="btn quiet" onclick={() => (options = [...options, ""])}>Add option</button>{/if}
        <select bind:value={pollFor} aria-label="Open for">{#each POLL_FOR as [secs, label] (secs)}<option value={secs}>{label}</option>{/each}</select>
        <label class="check"><input type="checkbox" bind:checked={multiple} /> Pick any</label>
      </div>
    </div>
  {/if}
  {#if error}<p class="error">{error}</p>{/if}
  <div class="tools">
    {#if files.length < 4 && !showPoll}
      <label class="tool" title="Photos or a video"><Icon name="image" size={18} /><span class="sr">Add photos</span><input class="sr" type="file" accept="image/*,video/*" multiple onchange={pick} /></label>
    {/if}
    {#if !files.length}<button type="button" class="tool" aria-pressed={showPoll} title="Poll" onclick={() => (showPoll = !showPoll)}><Icon name="poll" size={18} /><span class="sr">Poll</span></button>{/if}
    <button type="button" class="tool" aria-pressed={showCw} title="Content warning" onclick={() => (showCw = !showCw)}><Icon name="warn" size={18} /><span class="sr">Content warning</span></button>
    <label class="tool vis" title="Visible to: {VIS[visibility as keyof typeof VIS][1]}">
      <Icon name={VIS[visibility as keyof typeof VIS][0]} size={18} />
      <select bind:value={visibility} aria-label="Visible to">
        <option value="public">Public</option><option value="unlisted">Unlisted</option><option value="private">Followers</option><option value="direct">Mentioned only</option>
      </select>
    </label>
    <span class="grow"></span>
    <button type="button" class="btn quiet" onclick={oncancel}>Cancel</button>
    <button class="btn primary" disabled={busy || (!text.trim() && !files.length)}>{busy ? "Sending…" : "Reply"}</button>
  </div>
</form>

<style>
  .reply { display: flex; flex-direction: column; gap: 8px; margin: 8px 0 4px; cursor: auto; font-family: var(--font); }
  .field, select { min-height: 36px; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 0 10px; background: var(--surface); color: var(--ink); font: inherit; font-size: 14px; }
  .tools { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
  .tool { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border-radius: 8px; background: none; border: 0; color: var(--ink-2); cursor: pointer; }
  .tool[aria-pressed="true"] { background: var(--accent-soft); color: var(--accent); }
  .vis select { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  .grow { flex: 1; }
  .tiles { display: flex; gap: 6px; flex-wrap: wrap; }
  .tile { position: relative; width: 96px; display: flex; flex-direction: column; gap: 4px; }
  .tile img { width: 96px; height: 96px; object-fit: cover; border-radius: var(--radius-sm); }
  .tile .x { position: absolute; top: 4px; right: 4px; display: flex; padding: 3px; border-radius: 50%; border: 0; background: rgb(0 0 0 / 0.6); color: #fff; }
  .alt { width: 100%; box-sizing: border-box; border: 1px solid var(--line); border-radius: 6px; padding: 3px 6px; font: inherit; font-size: 12px; background: var(--surface); color: var(--ink); }
  .poll { display: flex; flex-direction: column; gap: 6px; }
  .opt { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .opt .field { flex: 1; }
  .icon { display: flex; padding: 6px; border: 0; background: none; color: var(--ink-2); }
  .check { display: inline-flex; gap: 4px; align-items: center; font-size: 13px; }
  .error { margin: 0; }
</style>
