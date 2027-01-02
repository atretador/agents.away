// Chats go to the phone in small parts: over a slow link (a VPN from far away: half a second per round trip, tens of
// KB/s) one big message shows nothing for many seconds, and starts from zero when the connection drops meanwhile.
import { parseLines, readRange, readTail, type Item } from "./claude";

/** Items a chat opens with. */
export const INITIAL_ITEMS = 70;
/** JSON per part: about 7 KB once compressed, which a new connection can carry in a single round trip. */
export const PART_BYTES = 24 * 1024;
/** Missed more than this: the phone gets the newest part of the chat again instead of everything in between. */
export const MAX_MISSED = 100;
/** Up to this much new transcript is parsed directly; for more, `readTail` finds out if it's too many items. */
const DIRECT_BYTES = 4 * 1024 * 1024;

const at = (i: Item) => (i as any).o as number;
const size = (i: Item) => JSON.stringify(i).length;

/** The newest items that fit in a part, never splitting a transcript line; `left`: how many older ones didn't fit. */
export function newestPart(items: Item[], start: number, bytes = PART_BYTES): { items: Item[]; start: number; left: number } {
  let cut = items.length, n = 0;
  while (cut > 0) {
    let i = cut - 1, line = size(items[i]);
    while (i > 0 && at(items[i - 1]) === at(items[i])) line += size(items[--i]);
    if (cut < items.length && n + line > bytes) break;
    n += line; cut = i;
  }
  return cut ? { items: items.slice(cut), start: at(items[cut]), left: cut } : { items, start, left: 0 };
}

/** The oldest items that fit in a part, never splitting a transcript line. `end`: the offset the next part starts at. */
export function oldestPart(items: Item[], end: number, bytes = PART_BYTES): { items: Item[]; end: number; more: boolean } {
  let cut = 0, n = 0;
  while (cut < items.length) {
    let i = cut, line = 0;
    do line += size(items[i++]); while (i < items.length && at(items[i]) === at(items[cut]));
    if (cut && n + line > bytes) break;
    n += line; cut = i;
  }
  return cut < items.length ? { items: items.slice(0, cut), end: at(items[cut]), more: true } : { items, end, more: false };
}

/** Everything after byte `from` (the start of a line), or null when that's too much to catch up on. */
export function missedItems(path: string, from: number, end: number, max = MAX_MISSED): Item[] | null {
  if (end - from <= DIRECT_BYTES) {
    const { items } = parseLines(readRange(path, from, end), from);
    return items.length > max ? null : items;
  }
  const t = readTail(path, end, max + 1);
  const items = t.items.filter((i) => at(i) >= from);
  return t.start > from || items.length > max ? null : items;
}

/** Messages queued in `items` and not delivered by their end. The phone skips the queue lines of earlier parts, so the
 *  newest part starts with these (its own lines then deliver them, or not). Same rules as the phone's `build`. */
export function stillQueued(items: Item[]): Item[] {
  const q: Extract<Item, { k: "queued" }>[] = [];
  const drop = (i: number) => { if (i >= 0) q.splice(i, 1); };
  for (const it of items) {
    if (it.k === "queued") { if (!q.some((x) => x.text === it.text)) q.push(it); }
    else if (it.k === "unqueue") drop(it.text ? q.findIndex((x) => x.text === it.text) : 0);
    else if (it.k === "user") drop(q.findIndex((x) => x.text === it.text.trim()));
  }
  return q;
}
