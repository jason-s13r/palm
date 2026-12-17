import { mount } from "svelte";
import "./app.css";
import App from "./App.svelte";
import { apply } from "./lib/prefs.svelte.ts";
import { startRouter } from "./lib/router.svelte.ts";
import { site } from "./lib/site.svelte.ts";

apply();
// Public pages arrive as plain HTML (for crawlers, link previews and anyone
// without JavaScript); the app takes the page over from there, plain page's
// own styles included, so it looks the same however it was reached.
for (const el of document.head.querySelectorAll("style, link[rel='stylesheet']")) {
  if (!(el instanceof HTMLLinkElement && el.href.includes("/_palm/app/"))) el.remove();
}
document.body.replaceChildren();
document.body.removeAttribute("class");
document.body.removeAttribute("style");
startRouter();
void site.load();
mount(App, { target: document.body });
