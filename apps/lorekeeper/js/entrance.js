/* Is this character still waiting to enter the story? The server decides
 * (functions/lorekeeper/entrance.js); this is the same rule, so the page can
 * offer an entrance. Pure, so the tests can hold the two together. */
export const isWaiting = (actor, member, events) => {
  if (!actor || actor.kind !== 'pc') return false;
  if (typeof actor.arriving === 'boolean') return actor.arriving;
  const opening = events.find((e) => e.type === 'narration' && e.data?.model);
  return !!opening && (member?.joinedAt || 0) > opening.at && !events.some((e) => e.type === 'say' && e.actor === actor.id);
};
