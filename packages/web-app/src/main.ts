import { mount } from "svelte";
import "./app.css";
import App from "./App.svelte";
import { apply } from "./lib/prefs.svelte.ts";
import { startRouter } from "./lib/router.svelte.ts";
import { site } from "./lib/site.svelte.ts";

apply();
// Public pages arrive as plain HTML (for crawlers, link previews and anyone
// without JavaScript); the app takes the page over from there.
document.body.replaceChildren();
startRouter();
void site.load();
mount(App, { target: document.body });
