/** Research links are displayed as references and never fetched by workers. */
export function isSafeResearchUrl(value) {
  if (typeof value !== 'string' || value.length > 2048 || /[\s()<>\\]/.test(value)) return false;
  const url = URL.parse(value);
  return url?.protocol === 'https:' && !url.username && !url.password;
}
