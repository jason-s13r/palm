// markdown-it's plugins ship no types of their own for markdown-it 15.
declare module "markdown-it-sub" { const plugin: import("markdown-it").PluginSimple; export default plugin; }
declare module "markdown-it-sup" { const plugin: import("markdown-it").PluginSimple; export default plugin; }
declare module "markdown-it-footnote" { const plugin: import("markdown-it").PluginSimple; export default plugin; }
declare module "markdown-it-container" { const plugin: import("markdown-it").PluginWithParams; export default plugin; }
