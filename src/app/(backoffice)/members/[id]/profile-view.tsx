"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useLanguage } from "@/components/language-provider";
import { toBengaliDigits } from "@/lib/formatters";
import { Decimal } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { MemberProfile, PassbookRow, savingsHalfYearTracker } from "@/modules/members/queries";
import type { Jsonify } from "@/types/json";
import { STATUS_STYLE } from "../member-directory";

type Member = Jsonify<MemberProfile>;
type Tracker = Awaited<ReturnType<typeof savingsHalfYearTracker>>;
const TABS = ["overview", "nominees", "shareSavings", "loansLeases", "guarantorLien", "passbook"] as const;
type Tab = (typeof TABS)[number];
const NOMINEE_COLORS = ["bg-blue-900", "bg-emerald-600", "bg-amber-500"];

export function ProfileView({ member: m, trackers, maxWithdrawable, shareUnitValue }: { member: Member; trackers: Record<string, Tracker>; maxWithdrawable: Record<string, string>; shareUnitValue: string }) {
  const { t, locale, formatMoney, formatDate } = useLanguage();
  const [tab, setTab] = useState<Tab>("overview");
  const d = (s: string | number) => (locale === "bn" ? toBengaliDigits(String(s)) : String(s));
  const money = (v: string) => <span className="font-mono tabular-nums">{formatMoney(v)}</span>;
  const date = (v: string | null | undefined) => (v ? <span className="font-mono">{formatDate(v)}</span> : "—");
  const isDefaulter = [...m.loans, ...m.termDeposits].some((a) => a.status === "DEFAULTER");
  const badge = isDefaulter ? "DEFAULTER" : m.status;

  return (
    <div className="space-y-4">
      {/* Header banner */}
      <section className="flex flex-wrap items-start gap-4 rounded-lg border bg-white p-4">
        {m.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- authenticated private file
          <img src={`/api/files/${m.photoUrl}`} alt={m.fullNameEn} className="aspect-[7/9] w-24 rounded border object-cover" />
        ) : (
          <div className="flex aspect-[7/9] w-24 items-center justify-center rounded border bg-stone-50 text-xs text-stone-400">{t("profile.noPhoto")}</div>
        )}
        <div className="min-w-60 flex-1 space-y-1">
          <h1 className="text-xl font-semibold">{m.fullNameEn}</h1>
          <p className="text-lg" lang="bn">{m.fullNameBn}</p>
          <p className="flex flex-wrap gap-x-4 text-sm text-stone-700">
            <span>{t("member.memberNumber")}: <b className="font-mono">{d(m.memberNumber)}</b></span>
            {m.passbookNumber && <span>{t("member.passbookNumber")}: <b className="font-mono">{d(m.passbookNumber)}</b></span>}
            <span>{t("member.churchName")}: {m.churchName}</span>
            <span>{t("member.mobileNumber")}: <span className="font-mono">{d(m.mobileNumber)}</span></span>
          </p>
          <span className={cn("inline-block rounded-full px-2 py-0.5 text-xs font-medium", STATUS_STYLE[badge] ?? "bg-stone-200 text-stone-700")}>{t(`status.${badge}`)}</span>
        </div>
        <Link href={`/members/${m.id}/id-card`} className="inline-flex min-h-10 items-center rounded-md bg-blue-900 px-4 text-sm font-medium text-white hover:bg-blue-800">
          🪪 {t("profile.printIdCard")}
        </Link>
      </section>

      <nav role="tablist" className="flex flex-wrap gap-1 border-b">
        {TABS.map((k) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}
            className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium", tab === k ? "border-blue-900 text-blue-900" : "border-transparent text-stone-600 hover:text-stone-900")}>
            {t(`member.tabs.${k}`)}
          </button>
        ))}
      </nav>

      {tab === "overview" && (
        <div className="grid gap-4 md:grid-cols-2">
          <Card title={t("profile.personal")}>
            <Dl rows={[
              [t("member.fatherOrHusbandName"), m.fatherOrHusbandName],
              [t("member.motherName"), m.motherName],
              [t("member.dateOfBirth"), date(m.dateOfBirth)],
              [t("member.gender"), t(`gender.${m.gender}`)],
              [t("member.nid"), m.nidOrBirthCertNo ? <span className="font-mono">{d(m.nidOrBirthCertNo)}</span> : "—"],
              [t("member.bloodGroup"), m.bloodGroup ?? "—"],
              [t("member.profession"), m.profession ?? "—"],
              [t("enroll.birthPlace"), m.birthPlace ?? "—"],
              [t("member.nationality"), m.nationality],
              [t("member.religion"), m.religion],
              [t("member.email"), m.email ?? "—"],
              [t("enroll.secondaryPhone"), m.secondaryPhone ? <span className="font-mono">{d(m.secondaryPhone)}</span> : "—"],
              [t("member.admissionDate"), date(m.admissionDate)],
            ]} />
          </Card>
          <div className="space-y-4">
            <Card title={t("profile.addresses")}>
              <Dl rows={[[t("member.presentAddress"), m.presentAddress], [t("member.permanentAddress"), m.permanentAddress], [t("enroll.workplaceAddress"), m.workplaceAddress ?? "—"]]} />
            </Card>
            <Card title={t("profile.assignment")}>
              <Dl rows={[
                [t("member.churchName"), m.churchName],
                [t("member.area"), m.area ? `${m.area.areaCode} — ${locale === "bn" ? m.area.nameBn : m.area.nameEn}` : t("profile.notAssigned")],
                [t("member.assignedOfficer"), m.assignedOfficer ? `${locale === "bn" && m.assignedOfficer.fullNameBn ? m.assignedOfficer.fullNameBn : m.assignedOfficer.fullNameEn} (${m.assignedOfficer.username})` : t("profile.notAssigned")],
              ]} />
            </Card>
            <Card title={t("member.signature")}>
              {m.signatureUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- authenticated private file
                <img src={`/api/files/${m.signatureUrl}`} alt={t("member.signature")} className="max-h-24 rounded border bg-white" />
              ) : (
                <p className="text-sm text-stone-500">{t("profile.noSignature")}</p>
              )}
            </Card>
          </div>
        </div>
      )}

      {tab === "nominees" && (
        <Card title={t("nominee.title")}>
          <div className="mb-4 flex h-4 overflow-hidden rounded bg-stone-200" aria-hidden>
            {m.nominees.map((n, i) => <div key={n.id} style={{ width: `${n.sharePercentage}%` }} className={NOMINEE_COLORS[i % 3]} />)}
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {m.nominees.map((n, i) => (
              <div key={n.id} className="space-y-1 rounded-md border p-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-medium"><span className={cn("mr-2 inline-block size-3 rounded-sm", NOMINEE_COLORS[i % 3])} />{n.fullName}</span>
                  <span className="font-mono text-lg tabular-nums">{d(n.sharePercentage)}%</span>
                </div>
                {n.photoUrl && (
                  // eslint-disable-next-line @next/next/no-img-element -- authenticated private file
                  <img src={`/api/files/${n.photoUrl}`} alt={n.fullName} className="aspect-[7/9] w-16 rounded border object-cover" />
                )}
                <p>{t("nominee.relationship")}: {n.relationship}</p>
                {n.phone && <p>{t("nominee.phone")}: <span className="font-mono">{d(n.phone)}</span></p>}
                {n.nidOrBirthCert && <p>{t("nominee.nid")}: <span className="font-mono">{d(n.nidOrBirthCert)}</span></p>}
                <p className="text-stone-600">{n.address}</p>
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === "shareSavings" && (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            {m.shareAccount && (
              <Card title={`${t("accounts.share")} · ${m.shareAccount.accountNumber}`}>
                <p className="text-2xl">{money(m.shareAccount.totalBalance)}</p>
                <p className="text-sm text-stone-600">{t("profile.totalShares", { count: new Decimal(m.shareAccount.totalBalance).div(shareUnitValue).floor().toFixed(0) })}</p>
                <Dl rows={[[t("accounts.lienLocked"), money(m.shareAccount.lienLockedAmount)], [t("accounts.unpaidFines"), money(m.shareAccount.unpaidShareFine)], [t("member.status"), t(`status.${m.shareAccount.status}`)]]} />
              </Card>
            )}
            {m.savingsAccounts.map((s) => {
              const tr = trackers[s.id];
              return (
                <Card key={s.id} title={`${t("accounts.generalSavings")} · ${s.accountNumber}`}>
                  <p className="text-2xl">{money(s.currentBalance)}</p>
                  <Dl rows={[
                    [t("accounts.lienLocked"), money(s.lienLockedAmount)],
                    [t("accounts.unpaidFines"), money(s.unpaidDepositFine)],
                    [t("accounts.maxWithdrawable"), money(maxWithdrawable[s.id] ?? "0")],
                    [t("accounts.interestRate"), <span key="r" className="font-mono">{d(s.interestRate)}%</span>],
                  ]} />
                  {tr && (
                    <div className="mt-3">
                      <p className="mb-1 text-xs font-medium text-stone-600">{t("profile.minBalanceTracker", { period: `${tr.period === "JAN_JUN" ? "Jan–Jun" : "Jul–Dec"} ${tr.year}` })}</p>
                      <table className="w-full text-xs">
                        <tbody>
                          {tr.months.map((mo) => (
                            <tr key={mo.month} className={cn("border-t", mo.future && "text-stone-400")}>
                              <td className="py-0.5">{new Date(Date.UTC(tr.year, mo.month - 1, 1)).toLocaleString(locale === "bn" ? "bn-BD" : "en-GB", { month: "short", timeZone: "UTC" })}</td>
                              <td className="py-0.5 text-right">{mo.future ? "—" : money(mo.minimumBalance)}</td>
                              <td className="py-0.5 text-right">{mo.future ? "" : money(mo.interest)}</td>
                              <td className="py-0.5 pl-2 text-amber-700">{mo.provisional && !mo.future ? t("profile.provisional") : ""}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <p className="mt-1 text-right text-xs">{t("profile.projectedInterest")}: {money(tr.projectedInterest)}</p>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>

          <h2 className="font-semibold">{t("accounts.mss")} / {t("accounts.cess")}</h2>
          {m.termDeposits.length === 0 && <p className="text-sm text-stone-500">{t("profile.noAccounts")}</p>}
          <div className="grid gap-4 md:grid-cols-2">
            {m.termDeposits.map((a) => (
              <Card key={a.id} title={`${a.schemeType === "CHILD_EDUCATION_SAVINGS" ? t("accounts.cess") : t("accounts.mss")} · ${a.accountNumber}`}>
                <Progress paid={a.paidInstallmentsCount} total={a.totalInstallments} label={t("profile.progress", { paid: a.paidInstallmentsCount, total: a.totalInstallments })} />
                <Dl rows={[
                  [t("accounts.monthlyInstallment"), money(a.monthlyInstallment)],
                  [t("accounts.balance"), money(a.principalDeposited)],
                  [t("accounts.maturityAmount"), money(a.expectedMaturityAmount)],
                  [t("accounts.maturityDate"), date(a.maturityDate)],
                  [t("accounts.unpaidFines"), money(a.unpaidLateFine)],
                  [t("member.status"), <StatusText key="s" status={a.status} extra={a.consecutiveMissedCount > 0 ? t("profile.missed", { count: a.consecutiveMissedCount }) : undefined} />],
                  ...(a.childFullName ? ([[t("accounts.childName"), a.childFullName], [t("accounts.childDob"), date(a.childDateOfBirth)]] as [string, ReactNode][]) : []),
                ]} />
                {a.birthCertOrSchoolDocUrl && (
                  <a href={`/api/files/${a.birthCertOrSchoolDocUrl}`} target="_blank" rel="noopener" className="mt-2 inline-block text-sm text-blue-800 underline">📄 {t("accounts.birthCertDoc")}</a>
                )}
              </Card>
            ))}
          </div>

          <h2 className="font-semibold">{t("accounts.fdr")}</h2>
          {m.fdrAccounts.length === 0 && <p className="text-sm text-stone-500">{t("profile.noAccounts")}</p>}
          <div className="grid gap-4 md:grid-cols-2">
            {m.fdrAccounts.map((f) => (
              <Card key={f.id} title={`${t("accounts.fdr")} · ${f.accountNumber}`}>
                <p className="text-2xl">{money(f.principalAmount)}</p>
                <Dl rows={[
                  [t("accounts.interestRate"), <span key="r" className="font-mono">{d(f.interestRate)}%</span>],
                  [t("accounts.tenure"), d(f.tenureMonths)],
                  [t("accounts.maturityAmount"), money(f.maturityAmount)],
                  [t("accounts.maturityDate"), date(f.maturityDate)],
                  [t("member.status"), <StatusText key="s" status={f.status} extra={f.lienLockedForLoan ? t("accounts.lienLocked") : undefined} />],
                ]} />
                <a href={`/savings/fdr/${f.id}/certificate`} className="mt-2 inline-block text-sm text-blue-800 underline print:hidden">📜 {t("schemes.certificate")}</a>
              </Card>
            ))}
          </div>
        </div>
      )}

      {tab === "loansLeases" && (
        <div className="space-y-4">
          <p className="text-sm text-stone-600">{t("profile.settlementNote")}</p>
          {m.loans.length === 0 && m.leases.length === 0 && <p className="text-sm text-stone-500">{t("profile.noAccounts")}</p>}
          {m.loans.map((l) => (
            <Card key={l.id} title={`${t("accounts.loan")} · ${l.accountNumber}`}>
              <Progress paid={l.paidInstallmentsCount} total={l.totalInstallments} label={t("profile.progress", { paid: l.paidInstallmentsCount, total: l.totalInstallments })} />
              <div className="grid gap-x-6 md:grid-cols-2">
                <Dl rows={[
                  [t("accounts.principalOutstanding"), money(l.principalOutstanding)],
                  [t("accounts.monthlyInstallment"), money(l.monthlyInstallmentAmt)],
                  [t("accounts.interestRate"), <span key="r" className="font-mono">{d(l.interestRate)}%</span>],
                ]} />
                <Dl rows={[
                  [t("accounts.unpaidFines"), money(l.unpaidLoanFine)],
                  [t("accounts.maturityDate"), date(l.maturityDate)],
                  [t("member.status"), <StatusText key="s" status={l.status} extra={l.consecutiveMissedCount > 0 ? t("profile.missed", { count: l.consecutiveMissedCount }) : undefined} />],
                ]} />
              </div>
              <details className="mt-2">
                <summary className="cursor-pointer text-sm text-blue-900">{t("profile.schedule")}</summary>
                <ScheduleTable rows={l.repaymentSchedule.map((r) => ({ no: r.installmentNo, due: r.dueDate, principal: r.principalDue, interest: r.interestDue, total: r.totalDue, paid: new Decimal(r.principalPaid).plus(r.interestPaid).toFixed(2), status: r.status }))} />
              </details>
            </Card>
          ))}
          {m.leases.map((l) => (
            <Card key={l.id} title={`${t("accounts.lease")} · ${l.leaseNumber}`}>
              <Progress paid={l.paidRentalsCount} total={l.totalRentals} label={t("profile.progress", { paid: l.paidRentalsCount, total: l.totalRentals })} />
              <Dl rows={[
                [t("profile.leaseAsset"), `${l.assetName}${l.registrationNo ? ` (${l.registrationNo})` : ""}`],
                [t("profile.outstanding"), money(l.outstandingBalance)],
                [t("accounts.monthlyInstallment"), money(l.rentalAmount)],
                [t("accounts.maturityDate"), date(l.maturityDate)],
              ]} />
              <details className="mt-2">
                <summary className="cursor-pointer text-sm text-blue-900">{t("profile.schedule")}</summary>
                <ScheduleTable rows={l.rentalSchedule.map((r) => ({ no: r.installmentNo, due: r.dueDate, principal: r.expectedPrincipal, interest: r.expectedProfit, total: r.expectedTotal, paid: r.paidAmount, status: r.status }))} />
              </details>
            </Card>
          ))}
        </div>
      )}

      {tab === "guarantorLien" && (
        <div className="space-y-4">
          <p className="rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-900">
            {t("profile.exposureSummary", {
              share: formatMoney(m.shareAccount?.lienLockedAmount ?? "0"),
              savings: formatMoney(m.savingsAccounts.reduce((a, s) => a.plus(s.lienLockedAmount), new Decimal(0)).toFixed(2)),
              max: formatMoney(m.savingsAccounts.reduce((a, s) => a.plus(maxWithdrawable[s.id] ?? "0"), new Decimal(0)).toFixed(2)),
            })}
          </p>
          <Card title={t("profile.guarantorsOfMine")}>
            <GuarantorTable
              rows={m.loans.flatMap((l) => l.guarantors.map((g) => ({ key: g.id, loan: l.accountNumber, person: g.guarantorMember ? { id: g.guarantorMember.id, label: `${d(g.guarantorMember.memberNumber)} · ${locale === "bn" ? g.guarantorMember.fullNameBn : g.guarantorMember.fullNameEn}` } : { id: null, label: g.guarantorName }, share: g.pledgedShareAmount, savings: g.pledgedSavingsAmt, active: g.isLienActive })))}
              personLabel={t("profile.guarantor")}
            />
          </Card>
          <Card title={t("profile.iGuarantee")}>
            <GuarantorTable
              rows={m.guaranteesGiven.map((g) => ({ key: g.id, loan: g.loanAccount.accountNumber, person: { id: g.loanAccount.member.id, label: `${d(g.loanAccount.member.memberNumber)} · ${locale === "bn" ? g.loanAccount.member.fullNameBn : g.loanAccount.member.fullNameEn}` }, share: g.pledgedShareAmount, savings: g.pledgedSavingsAmt, active: g.isLienActive, outstanding: g.loanAccount.principalOutstanding }))}
              personLabel={t("profile.borrower")}
            />
          </Card>
        </div>
      )}

      {tab === "passbook" && <Passbook memberId={m.id} accounts={[m.shareAccount?.accountNumber, ...m.savingsAccounts.map((s) => s.accountNumber), ...m.termDeposits.map((a) => a.accountNumber), ...m.fdrAccounts.map((f) => f.accountNumber), ...m.loans.map((l) => l.accountNumber), ...m.leases.map((l) => l.leaseNumber)].filter((x): x is string => Boolean(x))} />}
    </div>
  );

  function StatusText({ status, extra }: { status: string; extra?: string }) {
    return <span className={cn(status === "DEFAULTER" && "font-medium text-red-700")}>{t(`status.${status as "ACTIVE"}`)}{extra ? ` · ${extra}` : ""}</span>;
  }

  function ScheduleTable({ rows }: { rows: { no: number; due: string; principal: string; interest: string; total: string; paid: string; status: string }[] }) {
    return (
      <div className="mt-2 max-h-80 overflow-y-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-stone-100"><tr>
            <th className="px-2 py-1 text-right">#</th><th className="px-2 py-1">{t("profile.dueDate")}</th>
            <th className="px-2 py-1 text-right">{t("profile.principal")}</th><th className="px-2 py-1 text-right">{t("profile.interest")}</th>
            <th className="px-2 py-1 text-right">{t("profile.totalDue")}</th><th className="px-2 py-1 text-right">{t("profile.paid")}</th><th className="px-2 py-1">{t("member.status")}</th>
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.no} className={cn("border-t", r.status === "OVERDUE" && "bg-red-50")}>
                <td className="px-2 py-0.5 text-right font-mono">{d(r.no)}</td><td className="px-2 py-0.5">{date(r.due)}</td>
                <td className="px-2 py-0.5 text-right">{money(r.principal)}</td><td className="px-2 py-0.5 text-right">{money(r.interest)}</td>
                <td className="px-2 py-0.5 text-right">{money(r.total)}</td><td className="px-2 py-0.5 text-right">{money(r.paid)}</td>
                <td className="px-2 py-0.5">{t(`status.${r.status as "PAID"}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  function GuarantorTable({ rows, personLabel }: { rows: { key: string; loan: string; person: { id: string | null; label: string }; share: string; savings: string; active: boolean; outstanding?: string }[]; personLabel: string }) {
    if (rows.length === 0) return <p className="text-sm text-stone-500">{t("profile.noGuarantees")}</p>;
    return (
      <table className="w-full text-sm">
        <thead className="bg-stone-100"><tr>
          <th className="px-2 py-1 text-left">{t("accounts.loan")}</th><th className="px-2 py-1 text-left">{personLabel}</th>
          <th className="px-2 py-1 text-right">{t("profile.pledgedShare")}</th><th className="px-2 py-1 text-right">{t("profile.pledgedSavings")}</th>
          {rows.some((r) => r.outstanding) && <th className="px-2 py-1 text-right">{t("accounts.principalOutstanding")}</th>}
          <th className="px-2 py-1 text-left">{t("member.status")}</th>
        </tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t">
              <td className="px-2 py-1 font-mono">{r.loan}</td>
              <td className="px-2 py-1">{r.person.id ? <Link href={`/members/${r.person.id}`} className="text-blue-900 underline">{r.person.label}</Link> : r.person.label}</td>
              <td className="px-2 py-1 text-right">{money(r.share)}</td><td className="px-2 py-1 text-right">{money(r.savings)}</td>
              {r.outstanding !== undefined && <td className="px-2 py-1 text-right">{money(r.outstanding)}</td>}
              <td className="px-2 py-1">{r.active ? <span className="font-medium text-amber-700">🔒 {t("profile.lienActive")}</span> : t("profile.released")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
}

function Passbook({ memberId, accounts }: { memberId: string; accounts: string[] }) {
  const { t, locale, formatMoney, formatDate } = useLanguage();
  const [account, setAccount] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [rows, setRows] = useState<PassbookRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const d = (s: string) => (locale === "bn" ? toBengaliDigits(s) : s);

  useEffect(() => {
    let cancelled = false;
    const p = new URLSearchParams();
    if (account) p.set("account", account);
    if (/^\d{4}-\d{2}-\d{2}$/.test(from)) p.set("from", from);
    if (/^\d{4}-\d{2}-\d{2}$/.test(to)) p.set("to", to);
    setRows(null);
    fetch(`/api/members/${memberId}/passbook?${p}`)
      .then(async (r) => {
        const data = await r.json();
        if (cancelled) return;
        if (!r.ok) setError(data.message ?? `HTTP ${r.status}`);
        else setRows(data.rows);
      })
      .catch((e) => !cancelled && setError(String(e)));
    return () => {
      cancelled = true;
    };
  }, [memberId, account, from, to]);

  const input = "rounded-md border border-stone-300 px-2 py-1.5 text-sm";
  return (
    <section className="space-y-3 rounded-lg border bg-white p-4">
      <div className="flex flex-wrap items-end gap-2 print:hidden">
        <select value={account} onChange={(e) => setAccount(e.target.value)} aria-label={t("receipt.accountNo")} className={input}>
          <option value="">{t("profile.allAccounts")}</option>
          {accounts.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <label className="text-sm">{t("common.from")} <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={input} /></label>
        <label className="text-sm">{t("common.to")} <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={input} /></label>
        <button type="button" onClick={() => window.print()} className="ml-auto min-h-9 rounded-md border px-3 text-sm">🖨 {t("actions.print")}</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {rows === null && !error && <p className="text-sm text-stone-500">{t("common.loading")}</p>}
      {rows && rows.length === 0 && <p className="text-sm text-stone-500">{t("profile.noTransactions")}</p>}
      {rows && rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-stone-100"><tr>
              <th className="px-2 py-1 text-left">{t("receipt.date")}</th><th className="px-2 py-1 text-left">{t("profile.voucherNo")}</th>
              <th className="px-2 py-1 text-left">{t("receipt.code")}</th><th className="px-2 py-1 text-left">{t("receipt.accountNo")}</th>
              <th className="px-2 py-1 text-right">{t("statements.debit")}</th><th className="px-2 py-1 text-right">{t("statements.credit")}</th>
              <th className="px-2 py-1 text-right">{t("profile.runningBalance")}</th>
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="px-2 py-1 font-mono">{formatDate(r.date)}</td>
                  <td className="px-2 py-1 font-mono">{d(r.voucherNo)}</td>
                  <td className="px-2 py-1 font-mono">{r.rowCode ? d(r.rowCode) : "—"}</td>
                  <td className="px-2 py-1 font-mono">{r.accountNo}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{r.debit !== "0.00" ? formatMoney(r.debit) : ""}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{r.credit !== "0.00" ? formatMoney(r.credit) : ""}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{formatMoney(r.balanceAfter)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border bg-white p-4">
      <h3 className="mb-2 font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Dl({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-stone-600">{k}</dt>
          <dd className="text-right">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Progress({ paid, total, label }: { paid: number; total: number; label: string }) {
  const pct = total > 0 ? Math.min(100, (paid / total) * 100) : 0; // display width only
  return (
    <div className="mb-2">
      <div className="h-2 overflow-hidden rounded bg-stone-200"><div className="h-full bg-blue-900" style={{ width: `${pct}%` }} /></div>
      <p className="mt-1 text-xs text-stone-600">{label}</p>
    </div>
  );
}
