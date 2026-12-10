/** Title of one history row: the new status in words, or "kind: value" for a kind other than the order itself. */
export function historyTitle(item, t) {
  const kind = t(`orders.history.kind.${item.status_kind}`, { defaultValue: item.status_kind });
  const status = t(`status.${item.status_kind}.${item.to_value}`, { defaultValue: item.to_value });
  return item.status_kind === 'order' ? status : `${kind}: ${status}`;
}

/** Who did it, as the server tells it: buyer, farmer, staff, or the system. */
export function historyActor(item, t) {
  const who = item.actor_role ?? (item.actor_type === 'system' ? 'system' : null);
  return who ? t(`orders.history.actor.${who}`, { defaultValue: who }) : null;
}
