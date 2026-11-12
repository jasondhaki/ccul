/** The 15-code physical receipt → GL mapping (docs/domain_and_financial_rules.md §4). */

export const RECEIPT_CODE_LIST = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14", "15"] as const;
export type ReceiptCode = (typeof RECEIPT_CODE_LIST)[number];

/** Which sub-ledger bucket a receipt line touches. `NONE` = pure income/fund line with no member sub-account. */
export type ReceiptTarget =
  | "SHARE"
  | "SHARE_FINE"
  | "LOAN_PRINCIPAL"
  | "LOAN_INTEREST"
  | "LOAN_LPPF"
  | "LOAN_FINE"
  | "SAVINGS"
  | "TERM_DEPOSIT"
  | "SAVINGS_FINE"
  | "TERM_DEPOSIT_FINE"
  | "FDR_DEPOSIT"
  | "FDR_LOAN_PRINCIPAL"
  | "FDR_LOAN_INTEREST"
  | "LEASE_PRINCIPAL"
  | "LEASE_PROFIT"
  | "LEASE_BUYOUT"
  | "NONE";

export interface ReceiptSubType {
  key: string;
  glAccountCode: string;
  target: ReceiptTarget;
}

const st = (key: string, glAccountCode: string, target: ReceiptTarget): ReceiptSubType => ({ key, glAccountCode, target });

/** The first sub-type listed for each code is its default. */
export const RECEIPT_CODES: Record<ReceiptCode, readonly ReceiptSubType[]> = {
  "01": [st("SHARE_DEPOSIT", "2010", "SHARE")],
  "02": [st("LOAN_PRINCIPAL", "1040", "LOAN_PRINCIPAL")],
  "03": [st("LOAN_INTEREST", "4010", "LOAN_INTEREST")],
  "04": [st("LPPF_CONTRIBUTION", "2050", "LOAN_LPPF")],
  "05": [st("SHARE_FINE", "4020", "SHARE_FINE")],
  "06": [st("LOAN_FINE", "4030", "LOAN_FINE")],
  "07": [st("GENERAL_SAVINGS_DEPOSIT", "2020", "SAVINGS")],
  "08": [st("MSS_DEPOSIT", "2030", "TERM_DEPOSIT"), st("CESS_DEPOSIT", "2030", "TERM_DEPOSIT")],
  "09": [st("TERM_DEPOSIT_FINE", "4040", "TERM_DEPOSIT_FINE"), st("SAVINGS_FINE", "4040", "SAVINGS_FINE")],
  "10": [st("ADMISSION_FEE", "4050", "NONE"), st("ADMISSION_FORM", "4050", "NONE"), st("LOAN_FORM", "4050", "NONE")],
  "11": [st("PASSBOOK_FEE", "4060", "NONE"), st("FDR_DEPOSIT", "2040", "FDR_DEPOSIT")],
  "12": [st("DUPLICATE_PASSBOOK", "4065", "NONE"), st("ID_CARD_FEE", "4065", "NONE")],
  "13": [st("FDR_LOAN_PRINCIPAL", "1045", "FDR_LOAN_PRINCIPAL"), st("DEV_FUND", "2060", "NONE"), st("CHEQUE_BOOK_FEE", "4070", "NONE")],
  "14": [st("FDR_LOAN_INTEREST", "4015", "FDR_LOAN_INTEREST"), st("EDU_FUND", "2070", "NONE")],
  "15": [
    st("MISC_INCOME", "4090", "NONE"),
    st("LEASE_RENTAL", "1050", "LEASE_PRINCIPAL"),
    st("LEASE_PROFIT", "4018", "LEASE_PROFIT"),
    st("LEASE_DOWN_PAYMENT", "1050", "LEASE_PRINCIPAL"),
    st("LEASE_BUYOUT", "4018", "LEASE_BUYOUT"),
  ],
};

export function isReceiptCode(value: string): value is ReceiptCode {
  return (RECEIPT_CODE_LIST as readonly string[]).includes(value);
}

/** Validates a (rowCode, subTypeKey) pair and returns its GL head and sub-ledger target. */
export function resolveReceiptLine(rowCode: string, subTypeKey?: string): ReceiptSubType {
  if (!isReceiptCode(rowCode)) throw new RangeError(`INVALID_RECEIPT_CODE: ${rowCode}`);
  const options = RECEIPT_CODES[rowCode];
  const found = subTypeKey ? options.find((o) => o.key === subTypeKey) : options[0];
  if (!found) throw new RangeError(`INVALID_SUBTYPE: ${subTypeKey} is not valid for code ${rowCode}`);
  return found;
}

export type PaymentMode = "CASH" | "BANK_TRANSFER" | "CHEQUE" | "MFS_BKASH" | "MFS_NAGAD" | "MFS_ROCKET";

/** Cash/bank/MFS GL head debited on receipts and credited on vouchers. */
export function paymentModeGl(mode: PaymentMode): "1010" | "1020" | "1030" {
  if (mode === "CASH") return "1010";
  if (mode === "BANK_TRANSFER" || mode === "CHEQUE") return "1020";
  return "1030";
}

/** Sub-types a Field Officer may stage in the field: recurring dues only. Fees, FDR funding and lease down-payments / buyouts are counter-only. */
export const FIELD_SUBTYPES: ReadonlySet<string> = new Set([
  "SHARE_DEPOSIT", "SHARE_FINE", "LOAN_PRINCIPAL", "LOAN_INTEREST", "LPPF_CONTRIBUTION", "LOAN_FINE", "GENERAL_SAVINGS_DEPOSIT",
  "MSS_DEPOSIT", "CESS_DEPOSIT", "TERM_DEPOSIT_FINE", "SAVINGS_FINE", "FDR_LOAN_PRINCIPAL", "FDR_LOAN_INTEREST", "LEASE_RENTAL", "LEASE_PROFIT",
]);
export const FIELD_PAYMENT_MODES = ["CASH", "MFS_BKASH", "MFS_NAGAD", "MFS_ROCKET"] as const;
/** Physical BDT notes counted on the batch reconciliation desk. */
export const NOTE_DENOMINATIONS = [1000, 500, 200, 100, 50, 20, 10] as const;
