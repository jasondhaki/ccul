-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('SUPER_ADMIN', 'MANAGER', 'ACCOUNTANT', 'TELLER', 'FIELD_OFFICER', 'AUDITOR');

-- CreateEnum
CREATE TYPE "StaffStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'TERMINATED');

-- CreateEnum
CREATE TYPE "Language" AS ENUM ('en', 'bn');

-- CreateEnum
CREATE TYPE "MemberStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED', 'BLACKLISTED', 'CLOSED', 'DECEASED');

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'OTHER');

-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE', 'DORMANT', 'DEFAULTER', 'MATURED', 'LIEN_LOCKED', 'CLOSED');

-- CreateEnum
CREATE TYPE "TermSchemeType" AS ENUM ('MONTHLY_SAVINGS_SCHEME', 'CHILD_EDUCATION_SAVINGS');

-- CreateEnum
CREATE TYPE "MaturityCalcMode" AS ENUM ('EXACT_COMPOUND_FORMULA', 'BYLAW_SLAB_LOOKUP');

-- CreateEnum
CREATE TYPE "FdrPayoutMode" AS ENUM ('AT_MATURITY', 'MONTHLY', 'QUARTERLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "LoanType" AS ENUM ('GENERAL_LOAN', 'MSS_BACKED_LOAN', 'FDR_BACKED_LOAN', 'EMERGENCY_LOAN');

-- CreateEnum
CREATE TYPE "InterestMethod" AS ENUM ('REDUCING_BALANCE', 'FLAT_RATE');

-- CreateEnum
CREATE TYPE "ContractLifecycleStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ACTIVE', 'OVERDUE', 'DEFAULTER', 'RESTRUCTURED', 'SETTLED', 'REPOSSESSED', 'REJECTED');

-- CreateEnum
CREATE TYPE "InstallmentFrequency" AS ENUM ('DAILY', 'WEEKLY', 'BI_WEEKLY', 'MONTHLY');

-- CreateEnum
CREATE TYPE "ScheduleRowStatus" AS ENUM ('PENDING', 'PARTIAL', 'PAID', 'OVERDUE', 'WAIVED');

-- CreateEnum
CREATE TYPE "LeaseOwnershipStatus" AS ENUM ('SAMITI_OWNED', 'TRANSFERRED_TO_MEMBER', 'REPOSSESSED');

-- CreateEnum
CREATE TYPE "BatchStatus" AS ENUM ('OPEN', 'SUBMITTED', 'VERIFIED', 'DISCREPANCY');

-- CreateEnum
CREATE TYPE "PaymentMode" AS ENUM ('CASH', 'BANK_TRANSFER', 'CHEQUE', 'MFS_BKASH', 'MFS_NAGAD', 'MFS_ROCKET');

-- CreateEnum
CREATE TYPE "ReceiptStatus" AS ENUM ('POSTED', 'REVERSED');

-- CreateEnum
CREATE TYPE "VoucherType" AS ENUM ('SAVINGS_WITHDRAWAL', 'TERM_MATURITY_PAYOUT', 'FDR_ENCASHMENT', 'LOAN_DISBURSEMENT', 'LEASE_ASSET_PURCHASE', 'SHARE_REFUND', 'LPPF_CLAIM_SETTLEMENT', 'OFFICE_EXPENSE', 'BANK_CONTRA');

-- CreateEnum
CREATE TYPE "SubLedgerTxType" AS ENUM ('SHARE_DEPOSIT', 'SHARE_REFUND', 'SHARE_FINE_ASSESSED', 'SHARE_FINE_PAID', 'SAVINGS_DEPOSIT', 'SAVINGS_WITHDRAWAL', 'SAVINGS_INTEREST_CREDIT', 'SAVINGS_FINE_ASSESSED', 'SAVINGS_FINE_PAID', 'TERM_INSTALLMENT_DEPOSIT', 'TERM_MATURITY_PAYOUT', 'FDR_OPEN_DEPOSIT', 'FDR_INTEREST_PAYOUT', 'FDR_ENCASHMENT', 'LOAN_DISBURSEMENT', 'LOAN_PRINCIPAL_REPAYMENT', 'LOAN_INTEREST_PAYMENT', 'LOAN_FINE_ASSESSED', 'LOAN_FINE_PAID', 'LPPF_CONTRIBUTION', 'LPPF_WRITE_OFF', 'LEASE_DOWN_PAYMENT', 'LEASE_RENTAL_PAYMENT', 'FEE_COLLECTION', 'REVERSAL');

-- CreateEnum
CREATE TYPE "GlCategory" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE');

-- CreateEnum
CREATE TYPE "CredentialCategory" AS ENUM ('BANKING', 'MFS_MERCHANT', 'GOVT_PORTAL', 'SMS_GATEWAY', 'SERVER_IT', 'SOCIAL_MEDIA', 'OTHER');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "email" TEXT,
    "passwordHash" TEXT NOT NULL,
    "pinHash" TEXT,
    "fullNameEn" TEXT NOT NULL,
    "fullNameBn" TEXT,
    "phone" TEXT,
    "role" "Role" NOT NULL DEFAULT 'ACCOUNTANT',
    "status" "StaffStatus" NOT NULL DEFAULT 'ACTIVE',
    "tokenVersion" INTEGER NOT NULL DEFAULT 1,
    "preferredLanguage" "Language" NOT NULL DEFAULT 'en',
    "signatureUrl" TEXT,
    "assignedAreaId" TEXT,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AreaCenter" (
    "id" TEXT NOT NULL,
    "areaCode" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameBn" TEXT NOT NULL,
    "churchName" TEXT NOT NULL,
    "meetingDay" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AreaCenter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemSetting" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "orgNameEn" TEXT NOT NULL DEFAULT 'Christian Mitobayee Co-operative Credit Union Ltd.',
    "orgNameBn" TEXT NOT NULL DEFAULT 'খ্রীষ্টিয়ান মিতব্যয়ী কো-অপারেটিভ ক্রেডিট ইউনিয়ন লিঃ',
    "addressEn" TEXT NOT NULL DEFAULT '70-D/1, Indira Road (West Rajabazar), Sher-e-Bangla Nagar, Dhaka-1207',
    "addressBn" TEXT NOT NULL DEFAULT '৭০-ডি/১, ইন্দিরা রোড (পশ্চিম রাজাবাজার), শেরে-বাংলা নগর, ঢাকা-১২০৭',
    "phone" TEXT NOT NULL DEFAULT '01731402777',
    "email" TEXT NOT NULL DEFAULT 'mitobayee@yahoo.com',
    "establishedYear" TEXT NOT NULL DEFAULT '1991',
    "regNo" TEXT NOT NULL DEFAULT '164/2001',
    "amendedRegNo" TEXT NOT NULL DEFAULT '69/2010',
    "generalSavingsMinDeposit" DECIMAL(15,2) NOT NULL DEFAULT 20.00,
    "generalSavingsAnnualRate" DECIMAL(5,2) NOT NULL DEFAULT 6.00,
    "shareUnitValue" DECIMAL(15,2) NOT NULL DEFAULT 100.00,
    "mandatoryMonthlyShareAmt" DECIMAL(15,2) NOT NULL DEFAULT 100.00,
    "defaultShareFineAmt" DECIMAL(15,2) NOT NULL DEFAULT 10.00,
    "defaultLoanFineRate" DECIMAL(5,2) NOT NULL DEFAULT 2.00,
    "defaultSavingsFinePerHundred" DECIMAL(5,2) NOT NULL DEFAULT 2.00,
    "gracePeriodEndDay" INTEGER NOT NULL DEFAULT 10,
    "defaulterMonthsThreshold" INTEGER NOT NULL DEFAULT 3,
    "statutoryReservePercent" DECIMAL(5,2) NOT NULL DEFAULT 15.00,
    "coopDevFundPercent" DECIMAL(5,2) NOT NULL DEFAULT 3.00,
    "nextReceiptNumber" INTEGER NOT NULL DEFAULT 20268,
    "nextVoucherNumber" INTEGER NOT NULL DEFAULT 10001,
    "currentFiscalYear" INTEGER NOT NULL DEFAULT 2026,
    "closedThroughDate" DATE,
    "smsNotificationsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "emailNotificationsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SystemSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HolidayCalendar" (
    "id" TEXT NOT NULL,
    "holidayDate" DATE NOT NULL,
    "titleEn" TEXT NOT NULL,
    "titleBn" TEXT NOT NULL,
    "isFriday" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HolidayCalendar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Member" (
    "id" TEXT NOT NULL,
    "memberNumber" TEXT NOT NULL,
    "passbookNumber" TEXT,
    "fullNameEn" TEXT NOT NULL,
    "fullNameBn" TEXT NOT NULL,
    "fatherOrHusbandName" TEXT NOT NULL,
    "motherName" TEXT NOT NULL,
    "dateOfBirth" DATE NOT NULL,
    "gender" "Gender" NOT NULL DEFAULT 'MALE',
    "nationality" TEXT NOT NULL DEFAULT 'Bangladeshi',
    "birthPlace" TEXT,
    "religion" TEXT NOT NULL DEFAULT 'Christianity',
    "churchName" TEXT NOT NULL,
    "areaId" TEXT,
    "assignedOfficerId" TEXT,
    "profession" TEXT,
    "workplaceAddress" TEXT,
    "presentAddress" TEXT NOT NULL,
    "permanentAddress" TEXT NOT NULL,
    "mobileNumber" TEXT NOT NULL,
    "secondaryPhone" TEXT,
    "email" TEXT,
    "nidOrBirthCertNo" TEXT,
    "bloodGroup" TEXT,
    "photoUrl" TEXT,
    "signatureUrl" TEXT,
    "admissionDate" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedDate" DATE,
    "status" "MemberStatus" NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Nominee" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "targetAccountNo" TEXT,
    "fullName" TEXT NOT NULL,
    "relationship" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "phone" TEXT,
    "nidOrBirthCert" TEXT,
    "photoUrl" TEXT,
    "sharePercentage" DECIMAL(5,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Nominee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShareAccount" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "totalShares" INTEGER NOT NULL DEFAULT 0,
    "totalBalance" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "lienLockedAmount" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "unpaidShareFine" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "lastDepositDate" DATE,
    "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShareAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SavingsAccount" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "currentBalance" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "lienLockedAmount" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "unpaidDepositFine" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "interestRate" DECIMAL(5,2) NOT NULL DEFAULT 6.00,
    "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "openedDate" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedDate" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SavingsAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SavingsDailyBalance" (
    "id" TEXT NOT NULL,
    "savingsAccountId" TEXT NOT NULL,
    "balanceDate" DATE NOT NULL,
    "closingBalance" DECIMAL(15,2) NOT NULL,

    CONSTRAINT "SavingsDailyBalance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SavingsInterestPosting" (
    "id" TEXT NOT NULL,
    "savingsAccountId" TEXT NOT NULL,
    "fiscalYear" INTEGER NOT NULL,
    "halfYearPeriod" TEXT NOT NULL,
    "qualifyingMonths" JSONB NOT NULL,
    "annualRateUsed" DECIMAL(5,2) NOT NULL,
    "interestAmount" DECIMAL(15,2) NOT NULL,
    "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "postedById" TEXT NOT NULL,
    "journalEntryId" TEXT,

    CONSTRAINT "SavingsInterestPosting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SchemeProductConfig" (
    "id" TEXT NOT NULL,
    "productCode" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameBn" TEXT NOT NULL,
    "schemeType" "TermSchemeType" NOT NULL,
    "calculationMode" "MaturityCalcMode" NOT NULL DEFAULT 'BYLAW_SLAB_LOOKUP',
    "tenureYears" INTEGER NOT NULL,
    "totalInstallments" INTEGER NOT NULL,
    "monthlyInstallment" DECIMAL(15,2) NOT NULL,
    "annualInterestRate" DECIMAL(5,2) NOT NULL,
    "maturityBonusAmount" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "guaranteedMaturityAmt" DECIMAL(15,2) NOT NULL,
    "lateFeePerHundred" DECIMAL(5,2) NOT NULL DEFAULT 2.00,
    "loanEligibleAfterMos" INTEGER NOT NULL DEFAULT 36,
    "maxLoanPercentage" DECIMAL(5,2) NOT NULL DEFAULT 80.00,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SchemeProductConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TermDepositAccount" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "productConfigId" TEXT,
    "schemeType" "TermSchemeType" NOT NULL,
    "tenureYears" INTEGER NOT NULL,
    "monthlyInstallment" DECIMAL(15,2) NOT NULL,
    "totalInstallments" INTEGER NOT NULL,
    "paidInstallmentsCount" INTEGER NOT NULL DEFAULT 0,
    "consecutiveMissedCount" INTEGER NOT NULL DEFAULT 0,
    "principalDeposited" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "accruedInterest" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "bonusAmount" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "expectedMaturityAmount" DECIMAL(15,2) NOT NULL,
    "unpaidLateFine" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "lienLockedAmount" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "childFullName" TEXT,
    "childDateOfBirth" DATE,
    "childAgeDaysAtEnroll" INTEGER,
    "birthCertOrSchoolDocUrl" TEXT,
    "startDate" DATE NOT NULL,
    "maturityDate" DATE NOT NULL,
    "closedDate" DATE,
    "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TermDepositAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TermInstallmentSchedule" (
    "id" TEXT NOT NULL,
    "termDepositAccountId" TEXT NOT NULL,
    "installmentNo" INTEGER NOT NULL,
    "billingYear" INTEGER NOT NULL,
    "billingMonth" INTEGER NOT NULL,
    "dueDate" DATE NOT NULL,
    "amountDue" DECIMAL(15,2) NOT NULL,
    "amountPaid" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "fineAssessed" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "finePaid" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "status" "ScheduleRowStatus" NOT NULL DEFAULT 'PENDING',
    "isPaid" BOOLEAN NOT NULL DEFAULT false,
    "paidDate" DATE,

    CONSTRAINT "TermInstallmentSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FdrAccount" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "principalAmount" DECIMAL(15,2) NOT NULL,
    "tenureMonths" INTEGER NOT NULL,
    "interestRate" DECIMAL(5,2) NOT NULL,
    "payoutMode" "FdrPayoutMode" NOT NULL DEFAULT 'AT_MATURITY',
    "accruedInterest" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "interestPaidOut" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "maturityAmount" DECIMAL(15,2) NOT NULL,
    "lienLockedForLoan" BOOLEAN NOT NULL DEFAULT false,
    "startDate" DATE NOT NULL,
    "maturityDate" DATE NOT NULL,
    "closedDate" DATE,
    "autoRenew" BOOLEAN NOT NULL DEFAULT false,
    "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FdrAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoanAccount" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "loanType" "LoanType" NOT NULL DEFAULT 'GENERAL_LOAN',
    "backedByFdrId" TEXT,
    "backedByTermDepositId" TEXT,
    "principalApproved" DECIMAL(15,2) NOT NULL,
    "principalDisbursed" DECIMAL(15,2) NOT NULL,
    "upfrontFeeDeducted" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "blockedSavingsLinkAmt" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "principalPaid" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "principalOutstanding" DECIMAL(15,2) NOT NULL,
    "interestRate" DECIMAL(5,2) NOT NULL,
    "interestMethod" "InterestMethod" NOT NULL DEFAULT 'REDUCING_BALANCE',
    "totalExpectedInterest" DECIMAL(15,2) NOT NULL,
    "accruedInterest" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "interestPaid" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "interestWaivedRebate" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "unpaidLoanFine" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "finePaid" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "lppfContributionPaid" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "installmentFrequency" "InstallmentFrequency" NOT NULL DEFAULT 'MONTHLY',
    "tenureMonths" INTEGER NOT NULL,
    "totalInstallments" INTEGER NOT NULL,
    "monthlyInstallmentAmt" DECIMAL(15,2) NOT NULL,
    "paidInstallmentsCount" INTEGER NOT NULL DEFAULT 0,
    "consecutiveMissedCount" INTEGER NOT NULL DEFAULT 0,
    "applicationDate" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "disbursementDate" DATE,
    "maturityDate" DATE,
    "settledDate" DATE,
    "lifecycleStatus" "ContractLifecycleStatus" NOT NULL DEFAULT 'DRAFT',
    "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "purpose" TEXT,
    "rejectionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoanAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoanGuarantor" (
    "id" TEXT NOT NULL,
    "loanAccountId" TEXT NOT NULL,
    "guarantorMemberId" TEXT,
    "guarantorName" TEXT NOT NULL,
    "guarantorPhone" TEXT NOT NULL,
    "guarantorNid" TEXT,
    "guarantorAddress" TEXT,
    "relationship" TEXT,
    "pledgedShareAmount" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "pledgedSavingsAmt" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "isLienActive" BOOLEAN NOT NULL DEFAULT true,
    "signedDeedDocUrl" TEXT,
    "signatureUrl" TEXT,
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoanGuarantor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoanRepaymentSchedule" (
    "id" TEXT NOT NULL,
    "loanAccountId" TEXT NOT NULL,
    "installmentNo" INTEGER NOT NULL,
    "billingYear" INTEGER NOT NULL,
    "billingMonth" INTEGER NOT NULL,
    "dueDate" DATE NOT NULL,
    "principalDue" DECIMAL(15,2) NOT NULL,
    "interestDue" DECIMAL(15,2) NOT NULL,
    "totalDue" DECIMAL(15,2) NOT NULL,
    "principalPaid" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "interestPaid" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "fineAssessed" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "finePaid" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "status" "ScheduleRowStatus" NOT NULL DEFAULT 'PENDING',
    "isPaid" BOOLEAN NOT NULL DEFAULT false,
    "paidDate" DATE,

    CONSTRAINT "LoanRepaymentSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaseAccount" (
    "id" TEXT NOT NULL,
    "leaseNumber" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "assetName" TEXT NOT NULL,
    "assetCategory" TEXT NOT NULL,
    "serialOrChassisNo" TEXT,
    "registrationNo" TEXT,
    "vendorName" TEXT,
    "assetCost" DECIMAL(15,2) NOT NULL,
    "downPayment" DECIMAL(15,2) NOT NULL,
    "netFinancedAmount" DECIMAL(15,2) NOT NULL,
    "totalMarkupProfit" DECIMAL(15,2) NOT NULL,
    "totalLeaseValue" DECIMAL(15,2) NOT NULL,
    "buyoutResidualAmount" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "rentalAmount" DECIMAL(15,2) NOT NULL,
    "rentalFrequency" "InstallmentFrequency" NOT NULL DEFAULT 'MONTHLY',
    "totalRentals" INTEGER NOT NULL,
    "paidRentalsCount" INTEGER NOT NULL DEFAULT 0,
    "totalPaid" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "principalRecovered" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "profitEarned" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "outstandingBalance" DECIMAL(15,2) NOT NULL,
    "unpaidLeaseFine" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "ownershipStatus" "LeaseOwnershipStatus" NOT NULL DEFAULT 'SAMITI_OWNED',
    "lifecycleStatus" "ContractLifecycleStatus" NOT NULL DEFAULT 'DRAFT',
    "contractDocUrl" TEXT,
    "transferCertIssuedAt" TIMESTAMP(3),
    "disbursedAt" DATE,
    "maturityDate" DATE,
    "approvedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeaseAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaseRentalSchedule" (
    "id" TEXT NOT NULL,
    "leaseAccountId" TEXT NOT NULL,
    "installmentNo" INTEGER NOT NULL,
    "dueDate" DATE NOT NULL,
    "expectedPrincipal" DECIMAL(15,2) NOT NULL,
    "expectedProfit" DECIMAL(15,2) NOT NULL,
    "expectedTotal" DECIMAL(15,2) NOT NULL,
    "paidAmount" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "fineAssessed" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "finePaid" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "status" "ScheduleRowStatus" NOT NULL DEFAULT 'PENDING',
    "paidAt" TIMESTAMP(3),

    CONSTRAINT "LeaseRentalSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollectionBatch" (
    "id" TEXT NOT NULL,
    "batchNumber" TEXT NOT NULL,
    "officerId" TEXT NOT NULL,
    "areaId" TEXT,
    "collectionDate" DATE NOT NULL,
    "totalExpectedCash" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "totalSubmittedCash" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "status" "BatchStatus" NOT NULL DEFAULT 'OPEN',
    "submittedAt" TIMESTAMP(3),
    "verifiedById" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "discrepancyNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CollectionBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollectionBatchItem" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "provisionalSlipNo" TEXT NOT NULL,
    "paymentMode" "PaymentMode" NOT NULL DEFAULT 'CASH',
    "externalTrxId" TEXT,
    "totalAmount" DECIMAL(15,2) NOT NULL,
    "lineItemsJson" JSONB NOT NULL,
    "isPostedToLedger" BOOLEAN NOT NULL DEFAULT false,
    "postedReceiptId" TEXT,
    "collectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CollectionBatchItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollectionReceipt" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "receiptNumber" TEXT NOT NULL,
    "scrollNumber" INTEGER NOT NULL,
    "receiptDate" DATE NOT NULL,
    "memberId" TEXT NOT NULL,
    "totalAmount" DECIMAL(15,2) NOT NULL,
    "amountInWordsEn" TEXT NOT NULL,
    "amountInWordsBn" TEXT NOT NULL,
    "paymentMode" "PaymentMode" NOT NULL DEFAULT 'CASH',
    "bankOrMfsReference" TEXT,
    "collectorId" TEXT NOT NULL,
    "reconciliationBatchId" TEXT,
    "status" "ReceiptStatus" NOT NULL DEFAULT 'POSTED',
    "reversedReason" TEXT,
    "reversedById" TEXT,
    "reversedAt" TIMESTAMP(3),
    "journalEntryId" TEXT,
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CollectionReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceiptLineItem" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "rowCode" TEXT NOT NULL,
    "subTypeKey" TEXT NOT NULL,
    "accountNumber" TEXT,
    "targetSubAccountId" TEXT,
    "descriptionEn" TEXT NOT NULL,
    "descriptionBn" TEXT NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "glAccountCode" TEXT NOT NULL,

    CONSTRAINT "ReceiptLineItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentVoucher" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "voucherNumber" TEXT NOT NULL,
    "voucherDate" DATE NOT NULL,
    "voucherType" "VoucherType" NOT NULL,
    "memberId" TEXT,
    "targetAccountId" TEXT,
    "payeeName" TEXT NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "amountInWordsEn" TEXT NOT NULL,
    "amountInWordsBn" TEXT NOT NULL,
    "paymentMode" "PaymentMode" NOT NULL DEFAULT 'CASH',
    "chequeOrRefNo" TEXT,
    "narration" TEXT NOT NULL,
    "debitGlCode" TEXT NOT NULL,
    "creditGlCode" TEXT NOT NULL,
    "preparedById" TEXT NOT NULL,
    "approvedById" TEXT,
    "status" "ReceiptStatus" NOT NULL DEFAULT 'POSTED',
    "reversedReason" TEXT,
    "reversedAt" TIMESTAMP(3),
    "journalEntryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentVoucher_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubLedgerTransaction" (
    "id" TEXT NOT NULL,
    "voucherNo" TEXT NOT NULL,
    "transactionType" "SubLedgerTxType" NOT NULL,
    "memberId" TEXT NOT NULL,
    "referenceAccountType" TEXT NOT NULL,
    "referenceAccountId" TEXT NOT NULL,
    "referenceAccountNo" TEXT NOT NULL,
    "rowCode" TEXT,
    "debitAmount" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "creditAmount" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "balanceAfter" DECIMAL(15,2) NOT NULL,
    "paymentMethod" "PaymentMode" NOT NULL DEFAULT 'CASH',
    "externalTrxId" TEXT,
    "collectedOrPreparedBy" TEXT NOT NULL,
    "reconciliationBatchId" TEXT,
    "journalEntryId" TEXT,
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubLedgerTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GlAccount" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameBn" TEXT NOT NULL,
    "category" "GlCategory" NOT NULL,
    "parentCode" TEXT,
    "isSystemLocked" BOOLEAN NOT NULL DEFAULT true,
    "currentBalance" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GlAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalEntry" (
    "id" TEXT NOT NULL,
    "entryNumber" TEXT NOT NULL,
    "entryDate" DATE NOT NULL,
    "referenceType" TEXT NOT NULL,
    "referenceId" TEXT,
    "narration" TEXT NOT NULL,
    "totalDebit" DECIMAL(15,2) NOT NULL,
    "totalCredit" DECIMAL(15,2) NOT NULL,
    "isPosted" BOOLEAN NOT NULL DEFAULT true,
    "isReversed" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JournalEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalLine" (
    "id" TEXT NOT NULL,
    "journalEntryId" TEXT NOT NULL,
    "glAccountCode" TEXT NOT NULL,
    "debit" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "credit" DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    "memberId" TEXT,
    "subAccountNo" TEXT,
    "lineNarration" TEXT,

    CONSTRAINT "JournalLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CredentialVault" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" "CredentialCategory" NOT NULL,
    "serviceUrl" TEXT,
    "usernameOrId" TEXT NOT NULL,
    "encryptedSecret" TEXT NOT NULL,
    "iv" TEXT NOT NULL,
    "authTag" TEXT NOT NULL,
    "recoveryPhoneOrEmail" TEXT,
    "notes" TEXT,
    "allowedRoles" "Role"[] DEFAULT ARRAY['SUPER_ADMIN']::"Role"[],
    "lastRotatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CredentialVault_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PenaltyAssessmentLog" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "accountType" TEXT NOT NULL,
    "billingYear" INTEGER NOT NULL,
    "billingMonth" INTEGER NOT NULL,
    "rowCode" TEXT NOT NULL,
    "penaltyAmount" DECIMAL(15,2) NOT NULL,
    "assessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PenaltyAssessmentLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationLog" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "recipientAddress" TEXT NOT NULL,
    "subject" TEXT,
    "messageBody" TEXT NOT NULL,
    "triggerReason" TEXT NOT NULL,
    "deliveryStatus" TEXT NOT NULL,
    "providerResponse" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "actorRole" "Role" NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "beforeData" JSONB,
    "afterData" JSONB,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_role_status_idx" ON "User"("role", "status");

-- CreateIndex
CREATE INDEX "User_assignedAreaId_idx" ON "User"("assignedAreaId");

-- CreateIndex
CREATE UNIQUE INDEX "AreaCenter_areaCode_key" ON "AreaCenter"("areaCode");

-- CreateIndex
CREATE UNIQUE INDEX "HolidayCalendar_holidayDate_key" ON "HolidayCalendar"("holidayDate");

-- CreateIndex
CREATE UNIQUE INDEX "Member_memberNumber_key" ON "Member"("memberNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Member_passbookNumber_key" ON "Member"("passbookNumber");

-- CreateIndex
CREATE INDEX "Member_memberNumber_idx" ON "Member"("memberNumber");

-- CreateIndex
CREATE INDEX "Member_mobileNumber_idx" ON "Member"("mobileNumber");

-- CreateIndex
CREATE INDEX "Member_fullNameEn_idx" ON "Member"("fullNameEn");

-- CreateIndex
CREATE INDEX "Member_fullNameBn_idx" ON "Member"("fullNameBn");

-- CreateIndex
CREATE INDEX "Member_assignedOfficerId_status_idx" ON "Member"("assignedOfficerId", "status");

-- CreateIndex
CREATE INDEX "Member_areaId_status_idx" ON "Member"("areaId", "status");

-- CreateIndex
CREATE INDEX "Nominee_memberId_idx" ON "Nominee"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "ShareAccount_memberId_key" ON "ShareAccount"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "ShareAccount_accountNumber_key" ON "ShareAccount"("accountNumber");

-- CreateIndex
CREATE UNIQUE INDEX "SavingsAccount_accountNumber_key" ON "SavingsAccount"("accountNumber");

-- CreateIndex
CREATE INDEX "SavingsAccount_memberId_status_idx" ON "SavingsAccount"("memberId", "status");

-- CreateIndex
CREATE INDEX "SavingsDailyBalance_balanceDate_idx" ON "SavingsDailyBalance"("balanceDate");

-- CreateIndex
CREATE UNIQUE INDEX "SavingsDailyBalance_savingsAccountId_balanceDate_key" ON "SavingsDailyBalance"("savingsAccountId", "balanceDate");

-- CreateIndex
CREATE UNIQUE INDEX "SavingsInterestPosting_savingsAccountId_fiscalYear_halfYear_key" ON "SavingsInterestPosting"("savingsAccountId", "fiscalYear", "halfYearPeriod");

-- CreateIndex
CREATE UNIQUE INDEX "SchemeProductConfig_productCode_key" ON "SchemeProductConfig"("productCode");

-- CreateIndex
CREATE UNIQUE INDEX "TermDepositAccount_accountNumber_key" ON "TermDepositAccount"("accountNumber");

-- CreateIndex
CREATE INDEX "TermDepositAccount_memberId_status_idx" ON "TermDepositAccount"("memberId", "status");

-- CreateIndex
CREATE INDEX "TermDepositAccount_consecutiveMissedCount_status_idx" ON "TermDepositAccount"("consecutiveMissedCount", "status");

-- CreateIndex
CREATE INDEX "TermInstallmentSchedule_dueDate_isPaid_idx" ON "TermInstallmentSchedule"("dueDate", "isPaid");

-- CreateIndex
CREATE INDEX "TermInstallmentSchedule_billingYear_billingMonth_isPaid_idx" ON "TermInstallmentSchedule"("billingYear", "billingMonth", "isPaid");

-- CreateIndex
CREATE UNIQUE INDEX "TermInstallmentSchedule_termDepositAccountId_installmentNo_key" ON "TermInstallmentSchedule"("termDepositAccountId", "installmentNo");

-- CreateIndex
CREATE UNIQUE INDEX "FdrAccount_accountNumber_key" ON "FdrAccount"("accountNumber");

-- CreateIndex
CREATE INDEX "FdrAccount_memberId_status_idx" ON "FdrAccount"("memberId", "status");

-- CreateIndex
CREATE INDEX "FdrAccount_maturityDate_status_idx" ON "FdrAccount"("maturityDate", "status");

-- CreateIndex
CREATE UNIQUE INDEX "LoanAccount_accountNumber_key" ON "LoanAccount"("accountNumber");

-- CreateIndex
CREATE INDEX "LoanAccount_memberId_lifecycleStatus_idx" ON "LoanAccount"("memberId", "lifecycleStatus");

-- CreateIndex
CREATE INDEX "LoanAccount_consecutiveMissedCount_status_idx" ON "LoanAccount"("consecutiveMissedCount", "status");

-- CreateIndex
CREATE INDEX "LoanGuarantor_loanAccountId_idx" ON "LoanGuarantor"("loanAccountId");

-- CreateIndex
CREATE INDEX "LoanGuarantor_guarantorMemberId_isLienActive_idx" ON "LoanGuarantor"("guarantorMemberId", "isLienActive");

-- CreateIndex
CREATE INDEX "LoanRepaymentSchedule_dueDate_status_idx" ON "LoanRepaymentSchedule"("dueDate", "status");

-- CreateIndex
CREATE INDEX "LoanRepaymentSchedule_billingYear_billingMonth_isPaid_idx" ON "LoanRepaymentSchedule"("billingYear", "billingMonth", "isPaid");

-- CreateIndex
CREATE UNIQUE INDEX "LoanRepaymentSchedule_loanAccountId_installmentNo_key" ON "LoanRepaymentSchedule"("loanAccountId", "installmentNo");

-- CreateIndex
CREATE UNIQUE INDEX "LeaseAccount_leaseNumber_key" ON "LeaseAccount"("leaseNumber");

-- CreateIndex
CREATE INDEX "LeaseAccount_memberId_lifecycleStatus_idx" ON "LeaseAccount"("memberId", "lifecycleStatus");

-- CreateIndex
CREATE INDEX "LeaseRentalSchedule_dueDate_status_idx" ON "LeaseRentalSchedule"("dueDate", "status");

-- CreateIndex
CREATE UNIQUE INDEX "LeaseRentalSchedule_leaseAccountId_installmentNo_key" ON "LeaseRentalSchedule"("leaseAccountId", "installmentNo");

-- CreateIndex
CREATE UNIQUE INDEX "CollectionBatch_batchNumber_key" ON "CollectionBatch"("batchNumber");

-- CreateIndex
CREATE INDEX "CollectionBatch_officerId_collectionDate_status_idx" ON "CollectionBatch"("officerId", "collectionDate", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CollectionBatchItem_idempotencyKey_key" ON "CollectionBatchItem"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "CollectionBatchItem_provisionalSlipNo_key" ON "CollectionBatchItem"("provisionalSlipNo");

-- CreateIndex
CREATE UNIQUE INDEX "CollectionBatchItem_postedReceiptId_key" ON "CollectionBatchItem"("postedReceiptId");

-- CreateIndex
CREATE UNIQUE INDEX "CollectionReceipt_idempotencyKey_key" ON "CollectionReceipt"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "CollectionReceipt_receiptNumber_key" ON "CollectionReceipt"("receiptNumber");

-- CreateIndex
CREATE UNIQUE INDEX "CollectionReceipt_journalEntryId_key" ON "CollectionReceipt"("journalEntryId");

-- CreateIndex
CREATE INDEX "CollectionReceipt_receiptDate_idx" ON "CollectionReceipt"("receiptDate");

-- CreateIndex
CREATE INDEX "CollectionReceipt_memberId_receiptDate_idx" ON "CollectionReceipt"("memberId", "receiptDate");

-- CreateIndex
CREATE INDEX "CollectionReceipt_receiptNumber_idx" ON "CollectionReceipt"("receiptNumber");

-- CreateIndex
CREATE UNIQUE INDEX "CollectionReceipt_receiptDate_scrollNumber_key" ON "CollectionReceipt"("receiptDate", "scrollNumber");

-- CreateIndex
CREATE INDEX "ReceiptLineItem_receiptId_idx" ON "ReceiptLineItem"("receiptId");

-- CreateIndex
CREATE INDEX "ReceiptLineItem_rowCode_idx" ON "ReceiptLineItem"("rowCode");

-- CreateIndex
CREATE INDEX "ReceiptLineItem_targetSubAccountId_idx" ON "ReceiptLineItem"("targetSubAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentVoucher_idempotencyKey_key" ON "PaymentVoucher"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentVoucher_voucherNumber_key" ON "PaymentVoucher"("voucherNumber");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentVoucher_journalEntryId_key" ON "PaymentVoucher"("journalEntryId");

-- CreateIndex
CREATE INDEX "PaymentVoucher_voucherDate_idx" ON "PaymentVoucher"("voucherDate");

-- CreateIndex
CREATE INDEX "PaymentVoucher_memberId_idx" ON "PaymentVoucher"("memberId");

-- CreateIndex
CREATE INDEX "SubLedgerTransaction_memberId_createdAt_idx" ON "SubLedgerTransaction"("memberId", "createdAt");

-- CreateIndex
CREATE INDEX "SubLedgerTransaction_referenceAccountId_createdAt_idx" ON "SubLedgerTransaction"("referenceAccountId", "createdAt");

-- CreateIndex
CREATE INDEX "SubLedgerTransaction_voucherNo_idx" ON "SubLedgerTransaction"("voucherNo");

-- CreateIndex
CREATE UNIQUE INDEX "GlAccount_code_key" ON "GlAccount"("code");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_entryNumber_key" ON "JournalEntry"("entryNumber");

-- CreateIndex
CREATE INDEX "JournalEntry_entryDate_idx" ON "JournalEntry"("entryDate");

-- CreateIndex
CREATE INDEX "JournalEntry_referenceType_referenceId_idx" ON "JournalEntry"("referenceType", "referenceId");

-- CreateIndex
CREATE INDEX "JournalLine_journalEntryId_idx" ON "JournalLine"("journalEntryId");

-- CreateIndex
CREATE INDEX "JournalLine_glAccountCode_idx" ON "JournalLine"("glAccountCode");

-- CreateIndex
CREATE INDEX "CredentialVault_category_idx" ON "CredentialVault"("category");

-- CreateIndex
CREATE UNIQUE INDEX "PenaltyAssessmentLog_accountId_billingYear_billingMonth_row_key" ON "PenaltyAssessmentLog"("accountId", "billingYear", "billingMonth", "rowCode");

-- CreateIndex
CREATE INDEX "NotificationLog_memberId_sentAt_idx" ON "NotificationLog"("memberId", "sentAt");

-- CreateIndex
CREATE INDEX "NotificationLog_triggerReason_deliveryStatus_idx" ON "NotificationLog"("triggerReason", "deliveryStatus");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "AuditLog_userId_action_idx" ON "AuditLog"("userId", "action");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_assignedAreaId_fkey" FOREIGN KEY ("assignedAreaId") REFERENCES "AreaCenter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "AreaCenter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_assignedOfficerId_fkey" FOREIGN KEY ("assignedOfficerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Nominee" ADD CONSTRAINT "Nominee_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShareAccount" ADD CONSTRAINT "ShareAccount_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavingsAccount" ADD CONSTRAINT "SavingsAccount_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavingsDailyBalance" ADD CONSTRAINT "SavingsDailyBalance_savingsAccountId_fkey" FOREIGN KEY ("savingsAccountId") REFERENCES "SavingsAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavingsInterestPosting" ADD CONSTRAINT "SavingsInterestPosting_savingsAccountId_fkey" FOREIGN KEY ("savingsAccountId") REFERENCES "SavingsAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TermDepositAccount" ADD CONSTRAINT "TermDepositAccount_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TermInstallmentSchedule" ADD CONSTRAINT "TermInstallmentSchedule_termDepositAccountId_fkey" FOREIGN KEY ("termDepositAccountId") REFERENCES "TermDepositAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FdrAccount" ADD CONSTRAINT "FdrAccount_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoanAccount" ADD CONSTRAINT "LoanAccount_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoanAccount" ADD CONSTRAINT "LoanAccount_backedByFdrId_fkey" FOREIGN KEY ("backedByFdrId") REFERENCES "FdrAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoanAccount" ADD CONSTRAINT "LoanAccount_backedByTermDepositId_fkey" FOREIGN KEY ("backedByTermDepositId") REFERENCES "TermDepositAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoanGuarantor" ADD CONSTRAINT "LoanGuarantor_loanAccountId_fkey" FOREIGN KEY ("loanAccountId") REFERENCES "LoanAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoanGuarantor" ADD CONSTRAINT "LoanGuarantor_guarantorMemberId_fkey" FOREIGN KEY ("guarantorMemberId") REFERENCES "Member"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoanRepaymentSchedule" ADD CONSTRAINT "LoanRepaymentSchedule_loanAccountId_fkey" FOREIGN KEY ("loanAccountId") REFERENCES "LoanAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaseAccount" ADD CONSTRAINT "LeaseAccount_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaseRentalSchedule" ADD CONSTRAINT "LeaseRentalSchedule_leaseAccountId_fkey" FOREIGN KEY ("leaseAccountId") REFERENCES "LeaseAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollectionBatch" ADD CONSTRAINT "CollectionBatch_officerId_fkey" FOREIGN KEY ("officerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollectionBatch" ADD CONSTRAINT "CollectionBatch_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollectionBatchItem" ADD CONSTRAINT "CollectionBatchItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "CollectionBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollectionBatchItem" ADD CONSTRAINT "CollectionBatchItem_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollectionReceipt" ADD CONSTRAINT "CollectionReceipt_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollectionReceipt" ADD CONSTRAINT "CollectionReceipt_collectorId_fkey" FOREIGN KEY ("collectorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollectionReceipt" ADD CONSTRAINT "CollectionReceipt_reconciliationBatchId_fkey" FOREIGN KEY ("reconciliationBatchId") REFERENCES "CollectionBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollectionReceipt" ADD CONSTRAINT "CollectionReceipt_reversedById_fkey" FOREIGN KEY ("reversedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptLineItem" ADD CONSTRAINT "ReceiptLineItem_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "CollectionReceipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentVoucher" ADD CONSTRAINT "PaymentVoucher_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentVoucher" ADD CONSTRAINT "PaymentVoucher_preparedById_fkey" FOREIGN KEY ("preparedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentVoucher" ADD CONSTRAINT "PaymentVoucher_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubLedgerTransaction" ADD CONSTRAINT "SubLedgerTransaction_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubLedgerTransaction" ADD CONSTRAINT "SubLedgerTransaction_collectedOrPreparedBy_fkey" FOREIGN KEY ("collectedOrPreparedBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "JournalEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_glAccountCode_fkey" FOREIGN KEY ("glAccountCode") REFERENCES "GlAccount"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CredentialVault" ADD CONSTRAINT "CredentialVault_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationLog" ADD CONSTRAINT "NotificationLog_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

