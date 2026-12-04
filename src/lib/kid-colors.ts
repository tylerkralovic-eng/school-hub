/**
 * Child colors from the Involved brand guide. The stored keys (violet, teal, …)
 * are kept so existing families don't need a data change; each maps to a brand
 * child color. Always shown next to the child's name or initial.
 */
export const KID_COLORS: Record<string, { hex: string; label: string }> = {
  violet: { hex: "#A54C70", label: "Berry" },
  teal: { hex: "#376CBA", label: "Blue" },
  amber: { hex: "#93651C", label: "Ochre" },
  sky: { hex: "#247A73", label: "Teal" },
  rose: { hex: "#79539A", label: "Plum" },
  emerald: { hex: "#3F6B4F", label: "Forest" },
};

export const kidHex = (c: { color: string } | string) => (KID_COLORS[typeof c === "string" ? c : c.color] ?? KID_COLORS.violet).hex;
export const kidColorLabel = (key: string) => KID_COLORS[key]?.label ?? key;
