# Jobbook — read this first

This folder is the app. The book is in `src/lib/jobbook.ts` and `src/components/jobbook-app.tsx`. It is saved on the phone under localStorage key `jobbook-v3`. It is not in raymond-website, Ascend_OS, or AscendOS.

## What it is

A public page for a small company, and a private book: money in, money out, and who still owes them. Customers are appraisers, painters, landscapers, concrete crews, and anyone paid by the job. One price later, $29 a month, everything included. No $9.99 plan. No paid add-ons.

Jobbook does not take the card and does not hold the money. If a customer disputes a charge, the owner marks "Card was disputed" and the book puts the money back out. That is a record, not a bank.

## Already built, keep it

- Month totals: came in, went out, left
- Who owes you, mark paid, called / texted log
- Aging: Not due, 1–30 late, 31–60, 61–90, Over 90. Due 30 days after the job date
- Where the money went this month
- Customer phone and Call
- A printable invoice
- "Text me who paid" and "Copy the notice" (these only fire if the owner taps them)
- Sample company North Gate Concrete, until they edit it
- Plain words. No "accounts receivable." No "pipeline."

## Build these for real

The book is only in localStorage. Mail and a morning email cannot run from the phone. Move the book to the server with sign-in so a second phone sees the same book and a scheduled job can see who is late. Load a book already saved on the phone once, save it to their account, and default any new field in `normalize()`. Do not bump the storage key.

1. Real invoice. Print it. Email it through Resend from a server function to the customer email on that job. Store the time, the address, and whether Resend accepted it or failed. If there is no customer email, the button stays disabled. A second button sends a short reminder. Do not claim the customer opened it.

2. Owner notifications. The owner saves their own email. Email them when a job hits 30 days unpaid. Email them a morning list of who paid and who still owes, only if something changed. Show that same list at the top of the book. Never send that list to the customer unless they pressed Email invoice or Send reminder.

3. Edit an unpaid job: phone, email, amount, job name, and date, without deleting the row.

4. One customer, several jobs. Show each job and that customer's total still owed.

5. Mail key: read `RESEND_API_KEY` from the environment. Never ask for the key in chat and never commit it. If the key is missing, say in one sentence that email is not set up. Do not pretend a message went out. Until a domain is verified, Resend only delivers to the account's own signup email. Test with that address.

## Do not add

Pricing tiers, checkout, payroll, taxes, bank sync, a chart of accounts, or a new visual style. Keep the dark page, Fraunces headings, and the gold accent.

## Done when

Signed in, Alvarez is past due and Kim is not. Email invoice fails clearly if the key is missing, and when the key is set it sends and the row shows the time. The owner gets one email that lists who is late and who is paid. `npm run typecheck` passes. No console errors.
