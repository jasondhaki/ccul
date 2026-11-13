# Things That Need Your Decision

I made a sensible default for each item below so the work could keep going. We'll go through them once the system is fully built. Each item says **what I did** and **what you need to decide**.

---

## Accounting & year-end

1. **Closing the year with a loss.** If the year ends in a loss, the whole loss currently goes against Retained Earnings (3020), and nothing goes to the 15% reserve or the 3% co-op fund.
   *Decide:* Is that what your bylaws say?

2. **When your financial year ends.** The system assumes January–December. The dashboard's "this year" figure and the suggested year-end closing date (31 December) both follow that. Many Bangladeshi co-ops use July–June instead.
   *Decide:* Which does CMCCUL use?

3. **Where the rest of the surplus goes.** After 15% to the Statutory Reserve and 3% to the Co-operative Development Fund, everything left goes to Retained Earnings (3020). The spec also mentions a bad-debt reserve, an education/welfare fund and member dividends.
   *Decide:* Do you want the year-end screen to split the remainder across those? If so, what percentages, or does the committee choose each year?

4. **Two spec documents disagree on account numbers.** One says 3020 is the Co-op Development Fund and 2080 is interest payable. The other says 2080 is the Co-op Development Fund and 3020 is Retained Earnings. The system follows the second one, which also matches the plan.
   *Decide:* Confirm that's right.

5. **When fines count as income.** Late fines are booked as income only when the member actually pays, not when the fine is charged.
   *Decide:* Your auditor should confirm this is acceptable.

## Loans, leases & defaulters

6. **Lease fines.** Late fines are charged on loans, deposits and shares, but not yet on leases. The system also doesn't count missed lease months.
   *Decide:* Should leases have late fines and defaulter tracking? At what rate?

7. **Reminder letter (তাগিদ পত্র) for MSS/CESS and leases.** It exists only for loans right now.
   *Decide:* Do deposit schemes and leases need one too?

## Dashboard & SMS

8. **Daily collection target.** The spec shows a "target vs actual" bar on today's collection card. There's no place to set a target, so I left it out.
   *Decide:* Do you want a daily or monthly target? Who sets it?

9. **What counts as money going out on the chart.** "Withdrawals & loans" on the dashboard chart includes office expenses (salary, rent and so on). Only cash-to-bank transfers are left out.
   *Decide:* Keep it that way, or show member withdrawals and loans only?

10. **Manual "Send SMS" button.** Staff can press it as many times as they like for the same defaulter. Each SMS is logged, but there's no limit.
    *Decide:* Allow only once per day or month?

22. **Name at the end of the "account credited" SMS.** The template in your requirements ends with "(The MCCHS Ltd.)", so that's what the system sends. Everywhere else the organisation is called CMCCUL. *Decide:* Keep "The MCCHS Ltd." or change it? (It's one setting, `SMS_SIGNATURE`, so no code change is needed.)

23. **Which payments trigger the "account credited" SMS.** It goes out for share, general savings, MSS/CESS installments, FDR deposits, loan principal repayments and lease rentals. For a loan or lease, "Current Balance" is the amount still owed. Fines, fees and loan interest don't send an SMS on their own. Each account on a receipt gets one SMS, so a receipt covering 3 accounts sends 3 SMS. *Decide:* Is that the right list, given every SMS costs money?

## Field collections

11. **Who can approve a field officer's batch.** Any manager can approve any officer's batch. Managers can't approve their own.
    *Decide:* Should each manager only approve officers in their own area?

12. **Members moved to another officer.** If a member is moved to a different officer after a slip was collected, the original officer's slip still posts normally.
    *Decide:* Is that fine? I think it is, because the money was really collected.

## Setup you'll need to provide before going live

13. **SMS company.** The system supports SSL Wireless, MimSMS, GreenWeb and BulkSMSBD, and right now it only prints SMS to the screen. *Provide:* which company you use, your account details, and your approved sender ID. I'll check the exact settings against their documentation.

14. **Email.** No mail server is set up, so emails aren't sent yet. *Provide:* the email account or SMTP details to send from.

15. **Running on more than one server.** The nightly jobs assume only one server is running. *Decide:* Will it be one office server? If you ever run two, the jobs need extra protection.

16. **Backup encryption key** (Phase 7.3). Backups are encrypted with a secret key. If the key is lost, the backups can't be opened. *Decide:* Who keeps a copy of the key, and where? Where should backups be stored (an external drive, cloud)?

17. **The system's web address.** The `NEXTAUTH_URL` setting must match the address staff will type in the browser, for example `https://cmccul.example.org` or the office server's IP. In this dev copy it says `localhost:3000`, which is a different project, and that sent field officers to the wrong place after login. I've fixed the code so it no longer depends on that setting for redirects, but it still needs the correct value. *Provide:* the final address once you know it.

18. **Where backups go.** Backups are created every night at 23:59 and on demand, and saved in the `backups` folder on the server. The system keeps the last 30 days plus one backup per month for a year. Backups made on the year-end closing day are not yet kept forever, as the spec asks. *Decide:* Should backups also be copied off the machine automatically (external drive, Google Drive, cloud storage)? And should each year-end closing make a permanent backup?

19. **Who can download Excel exports.** The member list, schemes, loans and monthly ledger can be downloaded by Super Admin, Manager, Accountant and Auditor. These files contain members' personal details, and each download is recorded in the audit log. *Decide:* Is that the right group?

## Housekeeping

20. ~~**Pushing to GitHub.** All work since Phase 6.1 is committed on this computer but not uploaded to GitHub.~~ ✅ Done: pushed to GitHub on 12-11-2026.

21. **Checking the screens yourself.** The dashboard charts, the financial statements, the year-end wizard and the print layouts have passed the automated checks. The new browser tests (`npm run test:e2e`) click through them in a real browser, but a person should still look over the layouts and printouts.

## Editing and deleting (Change #4)

22. **Who can edit and delete.** Super Admin, Manager and Accountant can edit a member. Only Super Admin and Manager can delete a member or edit a receipt, and both need the Security PIN.
    *Decide:* Is that the right split? Should Accountants also be allowed to edit receipts?

23. **Deleting members who have transactions.** Only a member with no transactions at all (for example a duplicate or mistaken enrollment) can be deleted. Anyone who ever had money in or out can only be marked **Closed**, because the books must keep their history. *Decide:* Fine as is? (I recommend keeping it.)

24. **An edited receipt gets a new number.** Editing a receipt cancels the original (it stays on file, marked "Corrected by #new") and issues the corrected receipt under the next receipt number, which is then printed. *Decide:* Is a new number acceptable, or does the office need the corrected receipt to keep the original paper number?
