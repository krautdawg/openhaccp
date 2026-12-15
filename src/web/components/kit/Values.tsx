/** A number with its unit, a time, a date or a percent value: "−18 °C", "18:00", "20.12.", "24 %", "5 Min.". */
const VALUE = /[−-]?\d+(?:[.,:/]\d+)*\.?(?:\s?(?:°C|°F|%|[A-Za-z]{1,5}\.?(?![A-Za-z])))?/g;

/**
 * Text with its values as left-to-right islands (bdi dir="ltr"), so Arabic and other right-to-left text never reorders
 * "2 °C", "−18 °C", "18:00" or "24 %". Works for every language: in left-to-right text the islands change nothing.
 */
export function Values({ text }: { text: string }) {
  const out: (string | React.JSX.Element)[] = [];
  let last = 0;
  for (const m of text.matchAll(VALUE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(<bdi key={m.index} dir="ltr">{m[0]}</bdi>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}
