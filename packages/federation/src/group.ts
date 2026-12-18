import type { Context } from "@fedify/fedify";
import { Endpoints, Group, Image } from "@fedify/fedify/vocab";
import { urls, type RequestContext } from "@palm/core";
import { accountById, channelOwnerOf, type Community } from "@palm/db";
import { communityIdentifierOf } from "./shared.ts";

/** A local community as a Group, with its icon and banner as Lemmy shows them. */
export async function groupFor(ctx: Context<RequestContext>, community: Community): Promise<Group> {
  const identifier = communityIdentifierOf(community);
  const keys = await ctx.getActorKeyPairs(identifier);
  // A PeerTube channel names the person it belongs to: PeerTube won't take a channel without one.
  const ownerId = await channelOwnerOf(ctx.data.bindings.DB, community.id);
  const owner = ownerId !== null ? await accountById(ctx.data.bindings.DB, ownerId) : null;
  return new Group({
    ...(owner ? { attribution: new URL(urls.user(owner.domain, owner.username)) } : {}),
    id: ctx.getActorUri(identifier),
    preferredUsername: community.name,
    name: community.title,
    summary: community.description ?? null,
    url: ctx.getActorUri(identifier),
    inbox: ctx.getInboxUri(identifier),
    // Lemmy delivers to an instance's shared inbox where it can.
    endpoints: new Endpoints({ sharedInbox: ctx.getInboxUri() }),
    followers: ctx.getFollowersUri(identifier),
    outbox: ctx.getOutboxUri(identifier),
    sensitive: community.nsfw,
    manuallyApprovesFollowers: false,
    discoverable: true,
    ...(community.iconUrl ? { icon: new Image({ url: new URL(community.iconUrl) }) } : {}),
    ...(community.bannerUrl ? { image: new Image({ url: new URL(community.bannerUrl) }) } : {}),
    publicKey: keys[0]?.cryptographicKey ?? null,
    assertionMethods: keys.map((k) => k.multikey),
  });
}

