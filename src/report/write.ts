import { generateAsync } from 'expo-ai';

import { factsText, templateSummary, unknownNumbers, type ReportFacts } from './facts';

export type Summary = { text: string; by: 'ai' | 'template'; note?: string };

const INSTRUCTIONS = `You write a short summary for neighbours who share the cost of looking after a yard.
- Three to five sentences of plain text. No lists, no headings, no greeting, no sign-off.
- Use only the facts you are given. Copy every amount exactly as written, with the € sign. Never round, add up or work out new numbers.
- Do not mention anyone by name, and do not mention dates.
- Do not invent plans, reasons or promises.
- Write in English, in a warm and matter-of-fact tone.`;

export async function writeSummary(facts: ReportFacts, signal: AbortSignal): Promise<Summary> {
  const base = `Facts:\n${factsText(facts)}\n\nWrite the summary.`;
  let prompt = base;
  let rejected: string[] = [];
  for (let round = 0; round < 2; round++) {
    const result = await generateAsync(prompt, { instructions: INSTRUCTIONS, signal, timeoutMs: 60_000 });
    const text = result.value.trim().replace(/\s+/g, ' ');
    rejected = unknownNumbers(text, facts);
    if (!rejected.length && text.length > 40) return { text, by: 'ai' };
    prompt = `${base}\n\nYour last text used numbers that are not in the facts (${rejected.join(', ')}). Use only the amounts from the facts, exactly as written.`;
  }
  return {
    text: templateSummary(facts),
    by: 'template',
    note: rejected.length ? `The AI used numbers that aren’t in your data (${rejected.slice(0, 3).join(', ')}), so the standard text is used.` : undefined,
  };
}
