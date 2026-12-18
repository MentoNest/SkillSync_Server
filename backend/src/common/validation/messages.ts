/**
 * Validation messages keyed by an i18n key. Only English ships today; add a
 * locale by adding another entry to MESSAGES and passing it to `translate`.
 */
export type MessageKey =
  | 'validation.stellarAddress'
  | 'validation.timezone'
  | 'validation.afterDate'
  | 'validation.availabilitySlot.time'
  | 'validation.availabilitySlot.order'
  | 'validation.availabilitySlots.overlap';

export const MESSAGES: Record<string, Record<MessageKey, string>> = {
  en: {
    'validation.stellarAddress': '$property must be a valid Stellar public key',
    'validation.timezone': '$property must be a valid IANA timezone, e.g. Africa/Lagos',
    'validation.afterDate': '$property must be later than $related',
    'validation.availabilitySlot.time': '$property must be a time in HH:mm format',
    'validation.availabilitySlot.order': 'endTime must be later than startTime',
    'validation.availabilitySlots.overlap':
      '$property must not contain overlapping slots on the same day',
  },
};

export const DEFAULT_LOCALE = 'en';

export function translate(
  key: MessageKey,
  params: Record<string, string> = {},
  locale: string = DEFAULT_LOCALE,
): string {
  const template = (MESSAGES[locale] ?? MESSAGES[DEFAULT_LOCALE])[key];
  return Object.entries(params).reduce(
    (text, [name, value]) => text.split(`$${name}`).join(value),
    template,
  );
}
