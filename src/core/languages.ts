/** Common BCP-47 tags offered in the "add language" box. Anything else can be typed. */
export const COMMON_LANGUAGES = [
  'ar', 'bg', 'ca', 'cs', 'da', 'de', 'el', 'en', 'en-GB', 'en-US', 'es', 'et', 'fa', 'fi', 'fr', 'fy',
  'he', 'hi', 'hr', 'hu', 'id', 'it', 'ja', 'ko', 'lt', 'lv', 'nb', 'nl', 'pl', 'pt', 'pt-BR', 'ro',
  'ru', 'sk', 'sl', 'sr', 'sv', 'tr', 'uk', 'vi', 'zh', 'zh-Hans', 'zh-Hant',
];

let names: Intl.DisplayNames | undefined;

/** English display name for a tag, e.g. "nl" -> "Dutch". Falls back to the tag itself. */
export function languageName(tag: string): string {
  try {
    names ??= new Intl.DisplayNames(['en'], { type: 'language' });
    return names.of(tag) ?? tag;
  } catch {
    return tag;
  }
}
