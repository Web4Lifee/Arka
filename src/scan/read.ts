import { generateAsync, schema } from 'expo-ai';
import { Tools } from 'expo-ai/apple';
import { Platform } from 'react-native';

import { amountsIn, type ReadLine } from './parse';

const LIST = schema.object({
  entries: schema.array(
    schema.object({
      line: schema.string({ description: 'The whole line exactly as it was read' }),
      name: schema.string({ description: "The person's name exactly as written" }),
      amount: schema.number({ minimum: 0, maximum: 100000, description: 'Amount in euros' }),
      kind: schema.enum(['yearly', 'extra'], {
        description: 'extra only when the line says shtesë, extra, donacion or dhuratë',
      }),
    }),
    { maxItems: 60 },
  ),
});

const INSTRUCTIONS = `You turn a photo of a paper list into data. The list belongs to someone who collects a yearly yard-maintenance fee, so most lines are a person's name and an amount in euros. The names are Albanian.
- Return one entry for every line that has both a name and an amount.
- Copy names exactly as they appear. Do not translate, shorten or correct them.
- Skip titles, dates, totals and lines without an amount.
- kind is "extra" only when the line mentions shtesë, extra, donacion or dhuratë. Otherwise it is "yearly".`;

export type ReadEntry = ReadLine & { checkAmount: boolean };

export async function readPhoto(uri: string, signal: AbortSignal): Promise<ReadEntry[]> {
  const ios = Platform.OS === 'ios';
  const result = await generateAsync(
    ios
      ? 'Read the image "list" with the OCR tool, then return the payments written on it.'
      : 'Read the attached image "list" and return the payments written on it.',
    {
      instructions: INSTRUCTIONS,
      tools: ios ? [Tools.ocr] : undefined,
      images: [{ uri, label: 'list' }],
      schema: LIST,
      signal,
      maximumToolCalls: 2,
      timeoutMs: 90_000,
    },
  );

  return result.value.entries
    .map((e) => ({ ...e, name: e.name.trim(), line: e.line.trim() }))
    .filter((e) => e.name && e.amount > 0)
    .map((e) => {
      const line = e.line || `${e.name} ${e.amount}`;
      return { ...e, line, checkAmount: !amountsIn(line).includes(e.amount) };
    });
}
