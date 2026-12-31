// What this browser remembers when the page is gone, as far as the screens
// around the game care. The games themselves lie beside it (src/runStore.ts,
// src/roomStore.ts). Everything here is a plain value, and every change makes a
// new one, so that the checks can go through all of them.

// A run on this machine alone that can be gone on with.
export interface Run {
  // It is kept exactly as it was left, and not only as its last checkpoint.
  readonly whole: boolean;
  readonly wave?: number;
  readonly kills?: number;
}
export type RunKind = "solo" | "pair";

// A friend was invited or did the inviting. A partner was found.
export type Who = "friend" | "partner";
// How the invite left this page.
export type Sent = "shared" | "copied";

// A place in a room. The token is the only proof of whose it is.
export interface Ticket {
  readonly code: string;
  readonly token: string;
  readonly who?: Who;
  readonly sent?: Sent;
  // They came by somebody else's invite.
  readonly guest?: boolean;
  // The run has begun, so there is something to go back to.
  readonly begun?: boolean;
}

export interface Kept {
  readonly solo?: Run;
  readonly pair?: Run;
  // This tab's own place comes first, so two tabs can sit in different rooms.
  readonly tab?: Ticket;
  // The last place that any tab had in a run, or by somebody else's invite. A
  // clearing of the player's own is only worth going back to in its own tab.
  readonly last?: Ticket;
  // The place in a run that the player stepped out of. Looking for somebody
  // else doesn't lose it.
  readonly parted?: Ticket;
}

// The player sits in this room now. A run that they were in before is still
// theirs, even if they only closed the page on it.
export function seated(kept: Kept, ticket: Ticket): Kept {
  const { last } = kept;
  if (!ticket.begun && !ticket.guest) return { ...kept, tab: ticket };
  return { ...kept, tab: ticket, last: ticket, parted: last?.begun && last.token !== ticket.token ? last : kept.parted };
}
export function given(kept: Kept, token: string | undefined): Kept {
  if (!token) return kept;
  return {
    ...kept,
    tab: kept.tab?.token === token ? undefined : kept.tab,
    last: kept.last?.token === token ? undefined : kept.last,
    parted: kept.parted?.token === token ? undefined : kept.parted,
  };
}
// The player steps out of a run that goes on without them.
export function stepped(kept: Kept, ticket: Ticket): Kept {
  return { ...seated(kept, ticket), tab: undefined };
}
// The run that this player could go back to. It is the latest one.
export function wayBack({ tab, last, parted }: Kept): Ticket | undefined {
  return tab?.begun ? tab : last?.begun ? last : parted;
}
// The player's own place behind an invite, if they have one. Whoever invited
// may follow their own link too, and then they walk in beside themselves.
export function placeBehind(code: string, { tab, last, parted }: Kept): Ticket | undefined {
  const own = (ticket: Ticket | undefined) => ticket?.code === code && (ticket.begun || ticket.guest);
  return own(tab) ? tab : own(last) ? last : own(parted) ? parted : undefined;
}
