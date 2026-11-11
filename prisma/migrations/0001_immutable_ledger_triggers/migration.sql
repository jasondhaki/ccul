-- Append-only financial ledger enforcement (docs/database_and_ledger_schema.md §4).
-- Even direct SQL cannot delete or silently mutate posted financial rows.

-- 1. Prevent DELETE on all core financial ledger tables
CREATE OR REPLACE FUNCTION prevent_financial_ledger_delete()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_LEDGER_VIOLATION: Deleting rows from table % is strictly prohibited. Use a Reversal Transaction instead.', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_no_delete_journal_entry BEFORE DELETE ON "JournalEntry"
FOR EACH ROW EXECUTE FUNCTION prevent_financial_ledger_delete();
CREATE TRIGGER trg_no_delete_journal_line BEFORE DELETE ON "JournalLine"
FOR EACH ROW EXECUTE FUNCTION prevent_financial_ledger_delete();
CREATE TRIGGER trg_no_delete_sub_ledger BEFORE DELETE ON "SubLedgerTransaction"
FOR EACH ROW EXECUTE FUNCTION prevent_financial_ledger_delete();
CREATE TRIGGER trg_no_delete_collection_receipt BEFORE DELETE ON "CollectionReceipt"
FOR EACH ROW EXECUTE FUNCTION prevent_financial_ledger_delete();
CREATE TRIGGER trg_no_delete_payment_voucher BEFORE DELETE ON "PaymentVoucher"
FOR EACH ROW EXECUTE FUNCTION prevent_financial_ledger_delete();

-- 2. Line-level rows are fully frozen once written
CREATE OR REPLACE FUNCTION prevent_ledger_amount_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_LEDGER_VIOLATION: Updating posted financial ledger line items in % is prohibited.', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_no_update_journal_line BEFORE UPDATE ON "JournalLine"
FOR EACH ROW EXECUTE FUNCTION prevent_ledger_amount_mutation();
CREATE TRIGGER trg_no_update_sub_ledger BEFORE UPDATE ON "SubLedgerTransaction"
FOR EACH ROW EXECUTE FUNCTION prevent_ledger_amount_mutation();

-- 3. Header rows: only the reversal workflow columns (passed as trigger args) may change.
--    A reversed record can never be un-reversed, and a linked journalEntryId can be set once only.
CREATE OR REPLACE FUNCTION guard_ledger_header_update()
RETURNS TRIGGER AS $$
DECLARE
  old_row jsonb := to_jsonb(OLD);
  new_row jsonb := to_jsonb(NEW);
BEGIN
  IF (new_row - TG_ARGV) IS DISTINCT FROM (old_row - TG_ARGV) THEN
    RAISE EXCEPTION 'IMMUTABLE_LEDGER_VIOLATION: Only reversal fields may be updated on posted % rows.', TG_TABLE_NAME;
  END IF;
  IF old_row->>'status' = 'REVERSED' OR old_row->>'isReversed' = 'true' THEN
    RAISE EXCEPTION 'IMMUTABLE_LEDGER_VIOLATION: % row % is already reversed and is frozen.', TG_TABLE_NAME, OLD.id;
  END IF;
  IF old_row ? 'journalEntryId' AND old_row->>'journalEntryId' IS NOT NULL
     AND new_row->>'journalEntryId' IS DISTINCT FROM old_row->>'journalEntryId' THEN
    RAISE EXCEPTION 'IMMUTABLE_LEDGER_VIOLATION: journalEntryId on % row % is already linked.', TG_TABLE_NAME, OLD.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_guard_update_journal_entry BEFORE UPDATE ON "JournalEntry"
FOR EACH ROW EXECUTE FUNCTION guard_ledger_header_update('isReversed');
CREATE TRIGGER trg_guard_update_collection_receipt BEFORE UPDATE ON "CollectionReceipt"
FOR EACH ROW EXECUTE FUNCTION guard_ledger_header_update('status', 'reversedReason', 'reversedById', 'reversedAt', 'journalEntryId');
CREATE TRIGGER trg_guard_update_payment_voucher BEFORE UPDATE ON "PaymentVoucher"
FOR EACH ROW EXECUTE FUNCTION guard_ledger_header_update('status', 'reversedReason', 'reversedAt', 'journalEntryId', 'approvedById');

-- 4. Accounting invariants enforced by the database itself
ALTER TABLE "JournalEntry" ADD CONSTRAINT chk_journal_balanced CHECK ("totalDebit" = "totalCredit");
ALTER TABLE "JournalLine" ADD CONSTRAINT chk_journal_line_one_side
  CHECK ("debit" >= 0 AND "credit" >= 0 AND ("debit" = 0) <> ("credit" = 0));
ALTER TABLE "SubLedgerTransaction" ADD CONSTRAINT chk_sub_ledger_non_negative
  CHECK ("debitAmount" >= 0 AND "creditAmount" >= 0);
