import {
  type Book,
  type Invoice,
  LATE_DAYS,
  dueStatus,
  invoiceAge,
  invoiceNo,
  money,
  noticeText,
  openInvoices,
  paidInvoices,
} from "./jobbook";

export type MailContent = { subject: string; text: string; html: string };

function esc(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function prettyDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function shopLines(book: Book) {
  return [book.shop || "Your company", book.city, book.phone].filter((s) => s && s.trim());
}

function wrap(body: string) {
  return `<div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;padding:24px;color:#1b1814;line-height:1.5">${body}</div>`;
}

/** The invoice the customer receives when the owner presses Email invoice. */
export function invoiceMail(book: Book, inv: Invoice, now = new Date()): MailContent {
  const due = dueStatus(inv, now);
  const no = invoiceNo(inv);
  const shop = book.shop || "Your company";
  const status = due.overdue
    ? `Past due ${due.past} days.`
    : due.past === 0
      ? "Due today."
      : `Due ${prettyDate(due.due)}.`;
  const text = [
    `Invoice ${no}`,
    "",
    ...shopLines(book),
    "",
    `Bill to: ${inv.customer}`,
    `Job: ${inv.job}`,
    `Amount: ${money(inv.amount)}`,
    `Billed: ${prettyDate(inv.date)}`,
    `Due: ${prettyDate(due.due)}`,
    status,
    "",
    `Please pay ${shop} directly.${book.phone ? ` Questions: ${book.phone}.` : ""}`,
  ].join("\n");
  const html = wrap(`
    <p style="font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#7a6f60;margin:0">Invoice ${esc(no)}</p>
    <h1 style="font-size:28px;margin:4px 0 2px">${esc(shop)}</h1>
    ${shopLines(book)
      .slice(1)
      .map((l) => `<p style="margin:0;color:#5c544a">${esc(l)}</p>`)
      .join("")}
    <p style="margin:20px 0 2px;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#7a6f60">Bill to</p>
    <p style="margin:0;font-size:18px">${esc(inv.customer)}</p>
    <table style="width:100%;border-top:1px solid #ddd;margin-top:16px;padding-top:12px;border-collapse:collapse">
      <tr><td style="padding:6px 0">${esc(inv.job)}</td><td style="padding:6px 0;text-align:right;font-size:22px;font-weight:600">${esc(money(inv.amount))}</td></tr>
      <tr><td style="padding:2px 0;color:#5c544a">Billed</td><td style="text-align:right;color:#5c544a">${esc(prettyDate(inv.date))}</td></tr>
      <tr><td style="padding:2px 0;color:#5c544a">Due</td><td style="text-align:right;color:#5c544a">${esc(prettyDate(due.due))}</td></tr>
    </table>
    <p style="margin-top:12px">${esc(status)}</p>
    <p style="color:#5c544a">Please pay ${esc(shop)} directly.${book.phone ? ` Questions: ${esc(book.phone)}.` : ""}</p>
  `);
  return { subject: `Invoice ${no} from ${shop}: ${money(inv.amount)}`, text, html };
}

/** A short reminder: what is owed, when it was due, and whether it is past due. */
export function reminderMail(book: Book, inv: Invoice, now = new Date()): MailContent {
  const due = dueStatus(inv, now);
  const shop = book.shop || "Your company";
  const no = invoiceNo(inv);
  const line = due.overdue
    ? `${money(inv.amount)} for ${inv.job} was due ${prettyDate(due.due)}. It is ${due.past} days past due.`
    : `${money(inv.amount)} for ${inv.job} is due ${prettyDate(due.due)}.`;
  const text = [
    `Hi ${inv.customer},`,
    "",
    `A reminder from ${shop}. ${line}`,
    `Invoice ${no}.`,
    "",
    `Please pay ${shop} directly.${book.phone ? ` Questions: ${book.phone}.` : ""}`,
  ].join("\n");
  const html = wrap(`
    <p>Hi ${esc(inv.customer)},</p>
    <p>A reminder from ${esc(shop)}. ${esc(line)}</p>
    <p style="color:#5c544a">Invoice ${esc(no)}.</p>
    <p style="color:#5c544a">Please pay ${esc(shop)} directly.${book.phone ? ` Questions: ${esc(book.phone)}.` : ""}</p>
  `);
  return {
    subject: due.overdue ? `Past due: ${inv.job}, ${money(inv.amount)}` : `Reminder: ${inv.job}, ${money(inv.amount)}`,
    text,
    html,
  };
}

export type OwnerList = {
  late: Invoice[];
  waiting: Invoice[];
  paid: Invoice[];
  /** Jobs that reached 30 days unpaid and have not been flagged to the owner yet. */
  newlyLate: Invoice[];
};

export function ownerList(book: Book, alreadyFlagged: string[] = [], now = new Date()): OwnerList {
  const open = openInvoices(book, now);
  const late = open.filter((i) => invoiceAge(i.date, now).late);
  return {
    late,
    waiting: open.filter((i) => !invoiceAge(i.date, now).late),
    paid: paidInvoices(book),
    newlyLate: late.filter((i) => !alreadyFlagged.includes(i.id)),
  };
}

/**
 * What changed since the last note to the owner, as a short fingerprint. The
 * morning list goes out only when this differs from the last one sent.
 */
export function listFingerprint(book: Book) {
  const open = openInvoices(book)
    .map((i) => `${i.id}:${i.amount}`)
    .sort()
    .join(",");
  const paid = paidInvoices(book)
    .map((i) => i.id)
    .sort()
    .join(",");
  return `open[${open}] paid[${paid}]`;
}

/** The one email the owner gets: who is late, who is not yet, who paid. Never sent to a customer. */
export function ownerMail(book: Book, list: OwnerList, now = new Date()): MailContent {
  const shop = book.shop || "Jobbook";
  const head = list.newlyLate.length
    ? `${list.newlyLate.map((i) => i.customer).join(", ")} hit ${LATE_DAYS} days unpaid.`
    : "";
  const subject = `${shop}: ${list.late.length} late, ${list.waiting.length} not late yet, ${list.paid.length} paid`;
  const text = [head, head ? "" : null, noticeText(book, now), "", "This list is for you only. Jobbook does not send it to customers."]
    .filter((l) => l !== null)
    .join("\n");
  const row = (i: Invoice, tail: string) =>
    `<li style="margin:4px 0">${esc(i.customer)}: ${esc(i.job)}, ${esc(money(i.amount))}${tail ? ` <span style="color:#7a6f60">${esc(tail)}</span>` : ""}</li>`;
  const section = (title: string, items: string[]) =>
    `<h2 style="font-size:18px;margin:18px 0 4px">${esc(title)}</h2>${items.length ? `<ul style="padding-left:18px;margin:0">${items.join("")}</ul>` : `<p style="margin:0;color:#7a6f60">Nobody.</p>`}`;
  const html = wrap(`
    <h1 style="font-size:24px;margin:0 0 4px">${esc(shop)}: who paid and who didn't</h1>
    ${head ? `<p style="color:#a3372b;font-weight:600">${esc(head)}</p>` : ""}
    ${section(
      `Late, ${LATE_DAYS} days or more`,
      list.late.map((i) => row(i, `${invoiceAge(i.date, now).days} days`)),
    )}
    ${section(
      "Not late yet",
      list.waiting.map((i) => row(i, `late in ${invoiceAge(i.date, now).daysUntilLate} days`)),
    )}
    ${section(
      "Paid",
      list.paid.map((i) => row(i, i.paidOn ? `paid ${i.paidOn}` : "")),
    )}
    <p style="margin-top:20px;color:#7a6f60;font-size:13px">This list is for you only. Jobbook does not send it to customers. Record only: Jobbook did not collect this money.</p>
  `);
  return { subject, text, html };
}
