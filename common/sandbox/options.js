// A sandbox spec's options (see page.js): the choices offered and the values
// chosen. Pure.

export const choicesOf = (spec, key, values) => {
  const c = spec.options[key].choices;
  return typeof c === "function" ? c(values) : c;
};
export const valueOf = (c) => (typeof c === "object" ? c.value : c);
// An option's default, given the values of the options before it.
export const defaultOf = (opt, values) => (typeof opt.default === "function" ? opt.default(values) : opt.default);

// The option values: the stored ones where still offered, else the defaults.
export function resolve(spec, stored = {}) {
  const values = {};
  for (const [key, opt] of Object.entries(spec.options)) {
    const offered = choicesOf(spec, key, values).map(valueOf);
    const want = stored[key] ?? defaultOf(opt, values);
    values[key] = offered.find((v) => String(v) === String(want)) ?? defaultOf(opt, values);
  }
  return values;
}
