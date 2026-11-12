import { Decimal, ZERO } from "@/lib/money";

export interface WaterfallSlot {
  due: Decimal;
  paid: Decimal;
}

/**
 * Chronological kisti waterfall (docs/workflows_and_api_specification.md §3.2).
 * Slots must be ordered dueDate ASC, installmentNo ASC.
 * amount > 0 fills the oldest open slots up to `due`; amount < 0 (reversal) empties the newest
 * paid slots first, which exactly undoes forward allocation because paid slots always form a prefix.
 * Returns the per-slot change and whatever could not be placed (same sign as `amount`).
 */
export function allocateWaterfall(slots: readonly WaterfallSlot[], amount: Decimal): { deltas: Decimal[]; remainder: Decimal } {
  const deltas = slots.map(() => ZERO);
  let remaining = amount.abs();
  const forward = amount.gte(0);
  const order = forward ? slots.map((_, i) => i) : slots.map((_, i) => slots.length - 1 - i);
  for (const i of order) {
    if (remaining.isZero()) break;
    const slot = slots[i]!;
    const room = forward ? Decimal.max(ZERO, slot.due.minus(slot.paid)) : Decimal.max(ZERO, slot.paid);
    const take = Decimal.min(room, remaining);
    if (take.isZero()) continue;
    deltas[i] = forward ? take : take.neg();
    remaining = remaining.minus(take);
  }
  return { deltas, remainder: forward ? remaining : remaining.neg() };
}
