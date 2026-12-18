<script lang="ts">
  // Stroke icons, drawn on a 24 px grid.
  const PATHS: Record<string, string> = {
    home: "M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z",
    comments: "M4 5h16v11H9l-5 4z",
    video: "M3 5h18v14H3zM10 9l5 3-5 3z",
    bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0",
    search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5",
    plus: "M12 5v14M5 12h14",
    image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9.5a1.5 1.5 0 1 0 0-.01",
    camera: "M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
    lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
    at: "M16 12a4 4 0 1 1-1.2-2.9M16 8v5a2.5 2.5 0 0 0 5 0v-1a9 9 0 1 0-3.5 7.1",
    unlisted: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M4 12h16M3 3l18 18",
    warn: "M12 4 3 20h18zM12 10v5M12 17.5v.01",
    globe: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM4 12h16M12 4c2.5 3 2.5 13 0 16M12 4c-2.5 3-2.5 13 0 16",
    bookmark: "M6 4h12v17l-6-4-6 4z",
    queue: "M4 6h16M4 12h10M4 18h7M17 14v6l4-3z",
    gear: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1",
    shield: "M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z",
    reply: "M10 8 4 13l6 5M4 13h10a6 6 0 0 1 6 6",
    boost: "m17 2 3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4",
    heart: "M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z",
    up: "M12 5 5 13h4v6h6v-6h4z",
    down: "M12 19 5 11h4V5h6v6h4z",
    back: "M15 5 8 12l7 7",
    close: "M6 6l12 12M18 6 6 18",
    play: "M8 5v14l11-7z",
    pause: "M7 5h4v14H7zM13 5h4v14h-4z",
    next: "M6 5v14l9-7zM16 5h3v14h-3z",
    expand: "M4 9V4h5M20 15v5h-5M4 4l6 6M20 20l-6-6",
    chevron: "m6 9 6 6 6-6",
    link: "M10 14 21 3M15 3h6v6M18 13v8H3V6h8",
    info: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 11v5M12 8v.5",
    eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
    share: "M12 3v12M7 8l5-5 5 5M5 13v7h14v-7",
    user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1.5-4 4.5-6 8-6s6.5 2 8 6",
    compass: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z",
    menu: "M4 7h16M4 12h16M4 17h16",
    filter: "M4 6h16M7 12h10M10 18h4",
    // A person with a tick: vouched for as human.
    chat: "M4 5h16v11H10l-5 4v-4H4z",
    poll: "M5 20V10M12 20V4M19 20v-7",
    eyeoff: "M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a16 16 0 0 1-2.6 3.2M6.6 6.6C4.2 8.2 3 12 3 12s4 6 9 6a8.8 8.8 0 0 0 4.4-1.2M9.9 9.9a3 3 0 0 0 4.2 4.2",
    mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
    send: "M4 12 20 4l-4 16-4-7zM12 13l8-9",
    smile: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 14.5c1.8 2 5.2 2 7 0M9 9.5v.5M15 9.5v.5",
    clip: "M20 11.5 12.5 19a5 5 0 0 1-7-7l8-8a3.3 3.3 0 0 1 4.7 4.7l-8 8a1.7 1.7 0 0 1-2.4-2.4L15 7",
    hash: "M9 4 7 20M17 4l-2 16M4 9h16M3 15h16",
    users: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5c2 .8 3.2 2.7 3.7 5.5",
    edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
    trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
    more: "M5 12h.01M12 12h.01M19 12h.01",
    human: "M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c1.2-3.5 3.8-5.5 7-5.5 1.3 0 2.5.3 3.5 1M15 18.5l2 2 4-4.5",
  };
  const FILLED = new Set(["play", "pause", "next"]);

  let { name, size = 20, label }: { name: string; size?: number; label?: string } = $props();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  data-icon={name}
  fill={FILLED.has(name) ? "currentColor" : "none"}
  stroke={FILLED.has(name) ? "none" : "currentColor"}
  stroke-width="1.8"
  stroke-linecap="round"
  stroke-linejoin="round"
  role={label ? "img" : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : "true"}><path d={PATHS[name] ?? ""} /></svg>
