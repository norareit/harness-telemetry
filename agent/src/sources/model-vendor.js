// The vendor of a model, for the sources whose harness does not say who serves
// it: the provider the price table keys on is then read from the model's name.

const PROVIDERS = [
  [/^claude-/, "anthropic"],
  [/^(gpt-|o\d+(-|$))/, "openai"],
  [/^gemini-/, "google"],
];

/** The vendor of a model by its name, or null, which leaves it unpriced. */
export function providerFromModel(model) {
  if (typeof model !== "string") return null;
  return PROVIDERS.find(([pattern]) => pattern.test(model))?.[1] ?? null;
}
