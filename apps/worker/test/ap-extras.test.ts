import { describe, expect, it } from "vitest";
import { createAccount, giveKeys, MASTODON, mastodonToken, worker } from "./helpers.ts";

const SITE = "https://palm.test";
const AP = { accept: "application/activity+json" };
// A 3x2 PNG.
const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAEElEQVR4nGNgYGD4j4QRHABE1QX7fwpwkQAAAABJRU5ErkJggg=="),
  (ch) => ch.charCodeAt(0),
);

describe("ActivityPub extras", () => {
  it("serves host-meta pointing at WebFinger", async () => {
    const xrd = await worker.fetch(`${SITE}/.well-known/host-meta`);
    expect(xrd.status).toBe(200);
    expect(await xrd.text()).toContain('template="https://palm.test/.well-known/webfinger?resource={uri}"');
    const jrd = await (await worker.fetch(`${SITE}/.well-known/host-meta.json`)).json<{ links: { rel: string; template: string }[] }>();
    expect(jrd.links[0]).toEqual({ rel: "lrdd", template: "https://palm.test/.well-known/webfinger?resource={uri}" });
  });

  it("gives a person their profile page as url, and when they joined", async () => {
    const id = await createAccount("ap_pager", "pw-pw-pw");
    await giveKeys(id);
    const actor = await (await worker.fetch(`${SITE}/users/ap_pager`, { headers: AP })).json<{ url: string; published?: string }>();
    expect(actor.url).toBe("https://palm.test/@ap_pager");
    expect(actor.published).toMatch(/^\d{4}-\d\d-\d\dT/);
  });

  it("keeps a picture's size, in Mastodon's meta and the ActivityPub attachment", async () => {
    const id = await createAccount("ap_sizer", "pw-pw-pw");
    await giveKeys(id);
    const auth = { authorization: `Bearer ${await mastodonToken(id)}` };
    const form = new FormData();
    form.append("file", new File([PNG], "wide.png", { type: "image/png" }));
    const media = await (await worker.fetch(`${MASTODON}/api/v2/media`, { method: "POST", headers: auth, body: form })).json<{ id: string }>();
    const status = await (
      await worker.fetch(`${MASTODON}/api/v1/statuses`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ status: "wide", media_ids: [media.id] }) })
    ).json<{ id: string; media_attachments: { meta: { original?: { width: number; height: number; aspect: number } } }[] }>();
    expect(status.media_attachments[0]?.meta.original).toMatchObject({ width: 3, height: 2, aspect: 1.5 });

    const note = await (await worker.fetch(`${SITE}/objects/${status.id}`, { headers: AP })).json<{ attachment: { width?: number; height?: number }[] | { width?: number } }>();
    const [first] = [note.attachment].flat() as { width?: number; height?: number }[];
    expect(first).toMatchObject({ width: 3, height: 2 });
  });

  it("answers a deleted post with a Tombstone and 410", async () => {
    const id = await createAccount("ap_deleter", "pw-pw-pw");
    await giveKeys(id);
    const auth = { authorization: `Bearer ${await mastodonToken(id)}` };
    const status = await (
      await worker.fetch(`${MASTODON}/api/v1/statuses`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ status: "soon gone" }) })
    ).json<{ id: string }>();
    expect((await worker.fetch(`${MASTODON}/api/v1/statuses/${status.id}`, { method: "DELETE", headers: auth })).status).toBe(200);
    const res = await worker.fetch(`${SITE}/objects/${status.id}`, { headers: AP });
    expect(res.status).toBe(410);
    expect(await res.json()).toMatchObject({ type: "Tombstone" });
  });
});
