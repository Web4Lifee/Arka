import { generateAsync, schema } from 'expo-ai';
import { Tools } from 'expo-ai/apple';
import { Platform } from 'react-native';

import { settleReceipt, type ReceiptRead } from './parse';

const INSTRUCTIONS = `You read photos of receipts and invoices for a group that maintains a shared yard. Money is in euros.
- First copy every line of text on the receipt exactly as printed, top to bottom. Do not translate or fix anything.
- vendor is the shop or company name as printed.
- total is the final amount paid, not a subtotal, tax or the cash handed over.
- date is the purchase date as YYYY-MM-DD, or an empty string if no date is printed.
- items says in a few plain English words what was bought.
- category is the best fit from the list.`;

export async function readReceipt(uri: string, categories: string[], signal: AbortSignal): Promise<ReceiptRead> {
  const ios = Platform.OS === 'ios';
  const list = (categories.length ? categories : ['Other']) as [string, ...string[]];
  const result = await generateAsync(
    ios
      ? 'Read the image "receipt" with the OCR tool, then fill in the fields.'
      : 'Read the attached image "receipt" and fill in the fields.',
    {
      instructions: INSTRUCTIONS,
      tools: ios ? [Tools.ocr] : undefined,
      images: [{ uri, label: 'receipt' }],
      schema: schema.object({
        lines: schema.array(schema.string(), { maxItems: 60 }),
        vendor: schema.string(),
        total: schema.number({ minimum: 0, maximum: 100000, description: 'Euros' }),
        date: schema.string({ description: 'YYYY-MM-DD or empty' }),
        items: schema.string({ description: 'At most eight words' }),
        category: schema.enum(list),
      }),
      signal,
      maximumToolCalls: 2,
      timeoutMs: 90_000,
    },
  );
  return settleReceipt(result.value, categories);
}
