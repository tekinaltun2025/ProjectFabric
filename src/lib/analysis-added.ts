/**
 * Analiz maddelerinin "projeye eklendi" durumu. Ayrı bir kayıt tutulmaz: madde metni netleştirme akışına
 * `Analiz raporundaki eksik: <madde>` satırı olarak girer; bu satır oturumun, taslağın ve kabul edilen sürümün
 * `userInput` alanında kalır. Durum bu alanlardan türetilir, bu yüzden sayfa yenilense de sürer;
 * netleştirme iptal edilirse ya da taslak reddedilirse madde kendiliğinden yeniden seçilebilir olur.
 */
export const ADD_PREFIX = { gaps: "Analiz raporundaki eksik: ", contradictions: "Analiz raporundaki çelişki: " } as const;
export type AddKind = keyof typeof ADD_PREFIX;
export type AddState = "added" | "pending" | null;

export const addLine = (kind: AddKind, item: string) => ADD_PREFIX[kind] + item;

/** Seçilen maddeleri tek bir ekleme metnine toplar (proje başına tek netleştirme oturumu açılır). */
export const batchAddText = (picks: { kind: AddKind; item: string }[]) => picks.map((p) => addLine(p.kind, p.item)).join("\n");

const has = (text: string, line: string) => text.split("\n").includes(line) || (line.includes("\n") && text.includes(line));

export interface AddSource {
  versions: { userInput: string }[];
  draft: { userInput: string } | null;
  clarify: { status: string; userInput: string } | null;
}

export function addState(kind: AddKind, item: string, src: AddSource): AddState {
  const line = addLine(kind, item);
  if (src.versions.some((v) => has(v.userInput, line))) return "added";
  if (src.draft && has(src.draft.userInput, line)) return "pending";
  if (src.clarify && src.clarify.status === "active" && has(src.clarify.userInput, line)) return "pending";
  return null;
}
