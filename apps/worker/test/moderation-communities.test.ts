import { describe, expect, it } from "vitest";
import { createAccount, db, json, MASTODON, mastodonToken, worker } from "./helpers.ts";

const API = "https://palm.test/api/v3";

async function lemmyUser(username: string) {
  const id = await createAccount(username, "pw-pw-pw");
  const { jwt } = await (await worker.fetch(`${API}/user/login`, json({ username_or_email: username, password: "pw-pw-pw" }))).json<{ jwt: string }>();
  const call = (method: string, path: string, body?: unknown) =>
    worker.fetch(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${jwt}`, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { id, call };
}

const spareKeys = () =>
  db
    .prepare("INSERT INTO spare_keys (key_pairs, created_at) VALUES (?, ?)")
    .bind(JSON.stringify([{ algorithm: "RSASSA-PKCS1-v1_5", publicJwk: {}, privateJwk: {} }]), Math.floor(Date.now() / 1000))
    .run();

describe("Community moderation", () => {
  it("lets people make communities and moderate them", async () => {
    const mod = await lemmyUser("modder");
    const member = await lemmyUser("member");
    expect(await (await mod.call("POST", "/community", { name: "nokeys", title: "No keys" })).json()).toEqual({ error: "couldnt_create_community" });
    await spareKeys();
    const made = await (await mod.call("POST", "/community", { name: "garden", title: "Garden", description: "Plants" })).json<{ community_view: { community: { id: number } } }>();
    const communityId = made.community_view.community.id;
    const got = await (await mod.call("GET", `/community?id=${communityId}`)).json<{ moderators: { moderator: { id: number } }[] }>();
    expect(got.moderators.map((m) => m.moderator.id)).toEqual([mod.id]);
    await mod.call("PUT", "/community", { community_id: communityId, title: "The Garden" });
    expect((await (await mod.call("GET", `/community?id=${communityId}`)).json<{ community_view: { community: { title: string } } }>()).community_view.community.title).toBe("The Garden");

    const first = await (await member.call("POST", "/post", { community_id: communityId, name: "first" })).json<{ post_view: { post: { id: number } } }>();
    const second = await (await member.call("POST", "/post", { community_id: communityId, name: "second" })).json<{ post_view: { post: { id: number } } }>();
    // Members can't moderate.
    expect((await member.call("POST", "/post/lock", { post_id: first.post_view.post.id, locked: true })).status).toBe(403);

    // Pinning puts a post first; locking stops comments.
    await mod.call("POST", "/post/feature", { post_id: first.post_view.post.id, featured: true, feature_type: "Community" });
    const listed = await (await mod.call("GET", `/post/list?community_id=${communityId}&sort=New`)).json<{ posts: { post: { id: number; featured_community: boolean } }[] }>();
    expect(listed.posts[0]!.post).toMatchObject({ id: first.post_view.post.id, featured_community: true });
    await mod.call("POST", "/post/lock", { post_id: second.post_view.post.id, locked: true });
    expect(await (await member.call("POST", "/comment", { post_id: second.post_view.post.id, content: "hi" })).json()).toEqual({ error: "locked" });

    // A comment is reported, the moderator sees it, removes it and resolves the report.
    const comment = await (await member.call("POST", "/comment", { post_id: first.post_view.post.id, content: "rude" })).json<{ comment_view: { comment: { id: number } } }>();
    const reporter = await lemmyUser("reporter");
    await reporter.call("POST", "/comment/report", { comment_id: comment.comment_view.comment.id, reason: "rude" });
    expect(await (await mod.call("GET", "/user/report_count")).json()).toMatchObject({ comment_reports: 1, post_reports: 0 });
    const reports = await (await mod.call("GET", "/comment/report/list?unresolved_only=true")).json<{ comment_reports: { comment_report: { id: number; reason: string } }[] }>();
    expect(reports.comment_reports.map((r) => r.comment_report.reason)).toEqual(["rude"]);
    expect((await reporter.call("GET", "/comment/report/list")).status).toBe(200);
    expect(await (await reporter.call("GET", "/comment/report/list")).json()).toEqual({ comment_reports: [] });
    await mod.call("POST", "/comment/remove", { comment_id: comment.comment_view.comment.id, removed: true, reason: "rude" });
    await mod.call("PUT", "/comment/report/resolve", { report_id: reports.comment_reports[0]!.comment_report.id, resolved: true });
    expect(await (await mod.call("GET", "/user/report_count")).json()).toMatchObject({ comment_reports: 0 });

    // Banning someone from the community stops their posts there.
    await mod.call("POST", "/community/ban_user", { community_id: communityId, person_id: member.id, ban: true, reason: "spam" });
    expect(await (await member.call("POST", "/post", { community_id: communityId, name: "again" })).json()).toEqual({ error: "banned_from_community" });

    const log = await (await mod.call("GET", `/modlog?community_id=${communityId}`)).json<Record<string, unknown[]>>();
    expect(log.removed_comments).toHaveLength(1);
    expect(log.locked_posts).toHaveLength(1);
    expect(log.featured_posts).toHaveLength(1);
    expect(log.banned_from_community).toHaveLength(1);
  });

  it("files reports from Mastodon apps", async () => {
    const id = await createAccount("snitch", "pw");
    const other = await createAccount("target", "pw");
    const auth = { authorization: `Bearer ${await mastodonToken(id)}`, "content-type": "application/json" };
    const post = await (await worker.fetch(`${MASTODON}/api/v1/statuses`, { method: "POST", headers: { authorization: `Bearer ${await mastodonToken(other)}`, "content-type": "application/json" }, body: JSON.stringify({ status: "bad" }) })).json<{ id: string }>();
    const report = await (await worker.fetch(`${MASTODON}/api/v1/reports`, { method: "POST", headers: auth, body: JSON.stringify({ account_id: String(other), status_ids: [post.id], comment: "spam" }) })).json<{ comment: string; status_ids: string[] }>();
    expect(report).toMatchObject({ comment: "spam", status_ids: [post.id] });
  });

  it("lists who voted and which way, for the community's moderators", async () => {
    const mod = await lemmyUser("votemod");
    const voter = await lemmyUser("voter_a");
    const other = await lemmyUser("voter_b");
    await spareKeys();
    const made = await (await mod.call("POST", "/community", { name: "votes_here", title: "Votes" })).json<{ community_view: { community: { id: number } } }>();
    const communityId = made.community_view.community.id;
    const site = await (await mod.call("GET", "/site")).json<{ my_user: { moderates: { community: { id: number } }[] } }>();
    expect(site.my_user.moderates.map((m) => m.community.id)).toContain(communityId);

    const post = (await (await voter.call("POST", "/post", { community_id: communityId, name: "vote on me" })).json<{ post_view: { post: { id: number } } }>()).post_view.post.id;
    await voter.call("POST", "/post/like", { post_id: post, score: 1 });
    await other.call("POST", "/post/like", { post_id: post, score: -1 });
    await db.prepare("INSERT INTO remote_votes (post_id, actor, score, created_at) VALUES (?, ?, 1, 1)").bind(post, "https://far.test/u/remote_voter").run();

    expect((await other.call("GET", `/post/like/list?post_id=${post}`)).status).toBe(403);
    const list = await (await mod.call("GET", `/post/like/list?post_id=${post}`)).json<{ post_likes: { creator: { name: string; actor_id: string }; score: number }[] }>();
    const byName = Object.fromEntries(list.post_likes.map((l) => [l.creator.name, l.score]));
    expect(byName).toMatchObject({ voter_a: 1, voter_b: -1, remote_voter: 1 });

    const comment = (await (await other.call("POST", "/comment", { post_id: post, content: "hi" })).json<{ comment_view: { comment: { id: number } } }>()).comment_view.comment.id;
    await voter.call("POST", "/comment/like", { comment_id: comment, score: -1 });
    const votes = await (await mod.call("GET", `/comment/like/list?comment_id=${comment}`)).json<{ comment_likes: { creator: { name: string }; score: number }[] }>();
    expect(votes.comment_likes).toContainEqual(expect.objectContaining({ creator: expect.objectContaining({ name: "voter_a" }), score: -1 }));
  });

  it("keeps a post's earlier titles in its edit history", async () => {
    const author = await lemmyUser("titler");
    await spareKeys();
    const made = await (await author.call("POST", "/community", { name: "titles", title: "Titles" })).json<{ community_view: { community: { id: number } } }>();
    const post = (
      await (await author.call("POST", "/post", { community_id: made.community_view.community.id, name: "First title", body: "first body" })).json<{ post_view: { post: { id: number } } }>()
    ).post_view.post.id;
    await author.call("PUT", "/post", { post_id: post, name: "Second title", body: "second body" });
    const view = await (await author.call("GET", `/post?id=${post}`)).json<{ post_view: { post: { updated?: string } } }>();
    expect(view.post_view.post.updated).toBeTruthy();
    const history = await (await worker.fetch(`https://palm.test/api/v1/statuses/${post}/history`)).json<{ title: string; content: string }[]>();
    expect(history.map((h) => h.title)).toEqual(["First title", "Second title"]);
    expect(history[0]!.content).toContain("first body");
    expect(history[1]!.content).toContain("second body");
  });

  it("searches only this server's communities when asked for Local, as a directory does", async () => {
    const mod = await lemmyUser("dirmod");
    await spareKeys();
    await mod.call("POST", "/community", { name: "gardening_here", title: "Gardening here" });
    await db
      .prepare("INSERT INTO communities (domain, name, title, ap_id, inbox, created_at) VALUES ('far.test', 'gardening_far', 'Gardening far', 'https://far.test/c/gardening_far', 'https://far.test/c/gardening_far/inbox', 1)")
      .run();
    const names = async (q: string) =>
      (await (await mod.call("GET", `/search?q=gardening&type_=Communities${q}`)).json<{ communities: { community: { name: string } }[] }>()).communities.map((c) => c.community.name);
    expect(await names("")).toEqual(expect.arrayContaining(["gardening_here", "gardening_far"]));
    expect(await names("&listing_type=Local")).toEqual(["gardening_here"]);
  });

  it("answers a thread of more comments, by more people, than D1 binds in one query", async () => {
    const mod = await lemmyUser("bigthread");
    await spareKeys();
    const community = await (await mod.call("POST", "/community", { name: "bigthread_c", title: "Big thread" })).json<{ community_view: { community: { id: number } } }>();
    const post = await (await mod.call("POST", "/post", { name: "Lots", community_id: community.community_view.community.id })).json<{ post_view: { post: { id: number } } }>();
    const postId = post.post_view.post.id;
    const root = await db.prepare("SELECT community_id FROM posts WHERE id = ?").bind(postId).first<{ community_id: number }>();
    // 150 comments from 150 other servers' people, written straight into D1.
    const statements = [];
    for (let i = 0; i < 150; i++) {
      statements.push(
        db.prepare("INSERT INTO accounts (domain, username, created_at, ap_id, inbox, fetched_at) VALUES (?, 'c', 1, ?, ?, 1)").bind(`big${i}.test`, `https://big${i}.test/u/c`, `https://big${i}.test/inbox`),
        db
          .prepare(
            `INSERT INTO posts (account_id, content_source, content_html, visibility, created_at, community_id, root_id, parent_id, path, ap_id)
             VALUES ((SELECT id FROM accounts WHERE ap_id = ?), 'hi', '<p>hi</p>', 'public', ?, ?, ?, ?, '0', ?)`,
          )
          .bind(`https://big${i}.test/u/c`, 10 + i, root!.community_id, postId, postId, `https://big${i}.test/comment/${i}`),
      );
    }
    await db.batch(statements);
    for (const q of ["max_depth=8", "limit=50"]) {
      const res = await mod.call("GET", `/comment/list?post_id=${postId}&${q}`);
      expect(res.status, q).toBe(200);
      expect((await res.json<{ comments: unknown[] }>()).comments.length).toBeGreaterThanOrEqual(50);
    }
  });

  it("answers a deep thread, whose paths are longer than D1 takes in a LIKE pattern", async () => {
    const mod = await lemmyUser("deepthread");
    await spareKeys();
    const community = await (await mod.call("POST", "/community", { name: "deepthread_c", title: "Deep" })).json<{ community_view: { community: { id: number } } }>();
    const post = await (await mod.call("POST", "/post", { name: "Deep", community_id: community.community_view.community.id })).json<{ post_view: { post: { id: number } } }>();
    let parent = post.post_view.post.id;
    // Twenty replies deep: the path ("0.12.13.…") runs well past 50 bytes.
    for (let i = 0; i < 20; i++) {
      const r = await mod.call("POST", "/comment", { content: `level ${i}`, post_id: post.post_view.post.id, parent_id: i ? parent : undefined });
      parent = (await r.json<{ comment_view: { comment: { id: number } } }>()).comment_view.comment.id;
    }
    const tree = await mod.call("GET", `/comment/list?post_id=${post.post_view.post.id}&max_depth=8&sort=Top&limit=200`);
    expect(tree.status).toBe(200);
    const under = await mod.call("GET", `/comment/list?post_id=${post.post_view.post.id}&parent_id=${parent}&max_depth=8`);
    expect(under.status).toBe(200);
  });
});
