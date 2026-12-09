// Pure transaction callback: undefined means "abort this reservation".
export function reserveGate(current, { now, day, phoneHash, id, gap }) {
  current ||= {};
  if ((current.nextAllowedAt || 0) > now) return;
  const recipients = current.day === day ? (current.recipients || {}) : {};
  if (recipients[phoneHash]) return;
  return { day, recipients: { ...recipients, [phoneHash]: id }, nextAllowedAt: now + gap };
}
