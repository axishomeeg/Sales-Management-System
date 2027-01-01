// Sending from inside the system: what may be sent, and in what order it is recorded. The service itself is in
// whatsapp.ts; while none is switched on, the screens offer WhatsApp itself.
import { fillTemplate, templateParameters } from './templates';

export type Outbound = { phone: string; text: string; template?: { name: string; language: string; parameters: string[] } };
export type SendAnswer = { ref?: string; wamid?: string } | { error: string };
export type OutboundSender = { name: string; send(message: Outbound): Promise<SendAnswer> };

const FREE_WINDOW_MS = 24 * 60 * 60 * 1000;

/** WhatsApp allows free text only for 24 hours after the customer's last message. */
export const windowOpen = (lastInboundAt: string | null | undefined, now: number = Date.now()) => !!lastInboundAt && now - new Date(lastInboundAt).getTime() < FREE_WINDOW_MS;

/**
 * Inside the window the text goes as written. Outside it only an approved template can go, and what is sent
 * there is the approved wording with our values — so the text must not have been edited.
 */
export function planOutbound(input: {
  phone: string;
  text: string;
  template: { body: string; provider_name: string | null; language: string } | null;
  variables: Record<string, string>;
  lastInboundAt: string | null;
  now?: number;
}): { message: Outbound } | { error: string } {
  const { phone, text, template, variables } = input;
  if (windowOpen(input.lastInboundAt, input.now)) return { message: { phone, text } };
  if (!template?.provider_name) {
    return { error: 'العميل ما بعتش حاجة في آخر 24 ساعة: واتساب بيسمح بالقوالب المعتمدة بس. اختار قالب ليه «اسم معتمد»، أو ابعت من واتساب.' };
  }
  const filled = fillTemplate(template.body, variables);
  if (filled.missing.length || filled.text.trim() !== text.trim()) {
    return { error: 'القالب المعتمد بيتبعت بنصه: اختاره تاني من غير تعديل، واختار طلب فيه كل بياناته.' };
  }
  return { message: { phone, text, template: { name: template.provider_name, language: template.language, parameters: templateParameters(template.body, variables) } } };
}

/**
 * The order of work when a service is connected: record the message with its text first, send, then record
 * the answer. The text is in the records even when the service never reports it back.
 */
export async function deliver(
  sender: OutboundSender,
  records: { queue(): Promise<string>; result(id: string, answer: { ref: string | null; wamid: string | null; error: string | null }): Promise<void> },
  message: Outbound,
): Promise<{ id: string; error?: string }> {
  const id = await records.queue();
  let answer: SendAnswer;
  try {
    answer = await sender.send(message);
  } catch {
    // It may or may not have gone: nothing is sent again by itself.
    answer = { error: 'خدمة الإرسال مش بترد: اتأكد من واتساب قبل ما تعيد الإرسال' };
  }
  if ('error' in answer) {
    await records.result(id, { ref: null, wamid: null, error: answer.error });
    return { id, error: answer.error };
  }
  await records.result(id, { ref: answer.ref ?? null, wamid: answer.wamid ?? null, error: null });
  return { id };
}
