/** Scope and selection tickets prevent late queries/mutations reclaiming a newer choice. */
export function createPlanningQueryScope() {
  let scope = '';
  let selection = '';
  let revision = 0;
  let scopeRevision = 0;
  const requests = new Map<string, number>();
  return {
    update(nextScope: string, nextSelection: string) {
      if (scope !== nextScope) scopeRevision += 1;
      if (scope !== nextScope || selection !== nextSelection) revision += 1;
      scope = nextScope;
      selection = nextSelection;
    },
    capture() { return { scope, revision, scopeRevision }; },
    matches(ticket: { scope: string; revision: number; scopeRevision: number }, requireSelection = false) {
      return ticket.scope === scope && ticket.scopeRevision === scopeRevision && (!requireSelection || ticket.revision === revision);
    },
    start(channel: string) {
      const id = (requests.get(channel) ?? 0) + 1;
      requests.set(channel, id);
      const ticket = { scope, revision, scopeRevision };
      return { ...ticket, current: () => ticket.scope === scope && ticket.scopeRevision === scopeRevision && requests.get(channel) === id };
    },
    invalidate() { scopeRevision += 1; revision += 1; requests.clear(); },
  };
}
