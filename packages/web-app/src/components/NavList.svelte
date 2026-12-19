<script lang="ts" module>
  export interface NavItem {
    href: string;
    label: string;
    icon: string;
    /** A word or two after the label: a count, the current choice. */
    detail?: string | undefined;
    /** Red count, for something waiting. */
    badge?: number | undefined;
  }
</script>

<script lang="ts">
  import Icon from "./Icon.svelte";

  /** Screens to go to, in groups, as iOS Settings lists them: icon, name, chevron. */
  let { groups }: { groups: { title?: string; items: NavItem[] }[] } = $props();
</script>

{#each groups as group, g (g)}
  {#if group.items.length}
    <section class="group">
      {#if group.title}<h2 class="meta">{group.title}</h2>{/if}
      <ul class="card">
        {#each group.items as item (item.href)}
          <li>
            <a href={item.href}>
              <span class="icon"><Icon name={item.icon} size={18} /></span>
              <span class="label">{item.label}</span>
              {#if item.badge}<span class="badge">{item.badge}</span>{/if}
              {#if item.detail}<span class="detail meta">{item.detail}</span>{/if}
              <span class="chev"><Icon name="chevron" size={16} /></span>
            </a>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
{/each}

<style>
  .group { display: flex; flex-direction: column; gap: 6px; }
  h2 { margin: 6px 0 0 var(--pad); font-size: 12px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; }
  ul { list-style: none; margin: 0; padding: 0; overflow: hidden; }
  li + li a { border-top: 1px solid var(--line-soft); }
  a { display: flex; align-items: center; gap: 12px; min-height: 48px; padding: 0 var(--pad); color: var(--ink); font-size: 15px; }
  a:hover { background: var(--sunk); text-decoration: none; }
  .icon { width: 30px; height: 30px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; border-radius: 8px; background: var(--chip); color: var(--ink-2); }
  .label { flex: 1; min-width: 0; }
  .detail { font-size: 13px; }
  .badge { min-width: 18px; padding: 0 6px; border-radius: 999px; background: var(--danger, #b3261e); color: #fff; font-size: 12px; text-align: center; }
  .chev { color: var(--muted); display: flex; transform: rotate(-90deg); }
</style>
