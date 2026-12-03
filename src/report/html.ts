import { formatMoney } from '@/lib/format';

import type { ReportFacts } from './facts';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const MAX_ROWS = 40;

const CSS = `
* { box-sizing: border-box; margin: 0; padding: 0; }
@page { size: A4; margin: 0; }
body { font-family: -apple-system, 'Helvetica Neue', Roboto, Arial, sans-serif; color: #122019; font-size: 10.5pt; line-height: 1.45; padding: 34pt 38pt; }
.org { font-size: 9pt; letter-spacing: 1.5pt; text-transform: uppercase; color: #66756C; font-weight: 600; }
h1 { font-size: 24pt; letter-spacing: -0.5pt; margin-top: 4pt; }
.range { color: #66756C; margin-top: 2pt; }
.summary { margin-top: 16pt; font-size: 12pt; line-height: 1.55; background: #F3F5F1; border-radius: 10pt; padding: 12pt 14pt; }
.boxes { display: flex; gap: 8pt; margin-top: 16pt; }
.box { flex: 1; border: 1px solid #E3E8E2; border-radius: 10pt; padding: 9pt 10pt; }
.box .label { font-size: 8.5pt; color: #66756C; text-transform: uppercase; letter-spacing: .6pt; font-weight: 600; }
.box .value { font-size: 16pt; font-weight: 800; margin-top: 2pt; }
.box.left .value { color: #1E7A4C; }
.box.neg .value, .out { color: #D2483B; }
h2 { font-size: 12.5pt; margin: 20pt 0 7pt; }
table { width: 100%; border-collapse: collapse; }
td, th { padding: 5pt 4pt; text-align: left; border-bottom: 1px solid #EEF1ED; vertical-align: middle; }
th { font-size: 8.5pt; color: #66756C; text-transform: uppercase; letter-spacing: .5pt; font-weight: 600; }
.num { text-align: right; white-space: nowrap; }
.bar { height: 7pt; border-radius: 4pt; background: #EFA79F; }
.track { width: 140pt; background: #F3F5F1; border-radius: 4pt; }
.muted { color: #66756C; }
.names { columns: 2; column-gap: 20pt; }
.foot { margin-top: 24pt; font-size: 8.5pt; color: #9AA59E; border-top: 1px solid #E3E8E2; padding-top: 8pt; }`;

export function reportHtml(f: ReportFacts, summary: string, withNames: boolean): string {
  const maxCat = Math.max(...f.categories.map((c) => c.amount), 1);
  const rows = f.expenses.slice(0, MAX_ROWS);
  const box = (label: string, value: number, cls = '') =>
    `<div class="box ${cls}"><div class="label">${label}</div><div class="value">${formatMoney(value)}</div></div>`;

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<style>${CSS}</style></head><body>
<div class="org">${esc(f.organization)}</div>
<h1>Season report ${esc(f.seasonLabel)}</h1>
<div class="range">${esc(f.range)}${f.asOf ? ` · numbers as of ${esc(f.asOf)}` : ''}</div>

<div class="summary">${esc(summary)}</div>

<div class="boxes">
  ${f.opening ? box(f.opening > 0 ? 'Carried over' : 'Short from before', f.opening, f.opening < 0 ? 'neg' : undefined) : ''}
  ${box('Came in', f.collected)}
  ${box('Spent', f.spent)}
  ${box('Left in the fund', f.balance, f.balance < 0 ? 'neg' : 'left')}
</div>

<h2>Where the money went</h2>
${
  f.categories.length
    ? `<table>${f.categories
        .map(
          (c) => `<tr><td>${esc(c.category)}</td>
          <td><div class="track"><div class="bar" style="width:${Math.max(3, (c.amount / maxCat) * 100)}%"></div></div></td>
          <td class="num muted">${pct(c.amount, f.spent)}%</td><td class="num"><b>${formatMoney(c.amount)}</b></td></tr>`,
        )
        .join('')}</table>`
    : '<p class="muted">Nothing was spent this season.</p>'
}

<h2>Collection</h2>
<table>
  <tr><td>People who paid the yearly fee</td><td class="num"><b>${f.paid} of ${f.people}</b></td></tr>
  <tr><td>Extra payments on top of the fee</td><td class="num">${formatMoney(f.extras)}</td></tr>
  <tr><td>Yearly fees still open</td><td class="num">${f.unpaid} · ${formatMoney(f.outstanding)}</td></tr>
  <tr><td>Season goal</td><td class="num">${formatMoney(f.goal)} · ${pct(f.collected, f.goal)}% reached</td></tr>
</table>

${
  rows.length
    ? `<h2>Expenses</h2><table><tr><th>Date</th><th>Paid to</th><th>Category</th><th class="num">Amount</th></tr>${rows
        .map(
          (e) =>
            `<tr><td class="muted">${esc(e.date)}</td><td>${esc(e.paidTo)}</td><td class="muted">${esc(e.category)}</td><td class="num out">-${formatMoney(e.amount)}</td></tr>`,
        )
        .join('')}</table>${f.expenses.length > MAX_ROWS ? `<p class="muted">…and ${f.expenses.length - MAX_ROWS} more.</p>` : ''}`
    : ''
}

${
  withNames && f.unpaidNames.length
    ? `<h2>Still to pay the yearly fee</h2><div class="names">${f.unpaidNames.map((n) => `<div>${esc(n)}</div>`).join('')}</div>`
    : ''
}

<div class="foot">Prepared by ${esc(f.adminName)} with Arka. All amounts in euros. Every number comes straight from the records kept on the collector’s phone.</div>
</body></html>`;
}
