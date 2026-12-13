/**
 * Kod ajanı bağdaştırıcı arayüzü (K-02a). Çalıştırıcı (src/lib/runs) ajanı tanımaz; yalnız bu arayüzün
 * verdiği komutu, argümanları ve görev aktarma biçimini kullanır. Yeni ajan eklemek için src/lib/agents/
 * altına bir dosya yazıp index.ts içindeki listeye eklemek yeter.
 */

/**
 * "varsayilan": ajan yalnız çalışma klasöründe dosya düzenler, onay sormaz. "tum-izinler": her denetim kapalı (tehlikeli).
 * "komut-izinli": dosya düzenleme + kullanıcının yazdığı komut önekleri (yalnız bunu destekleyen bağdaştırıcıda).
 */
export type PermissionMode = "varsayilan" | "komut-izinli" | "tum-izinler";

/**
 * Ajanın çalışma klasörüyle sınırlanma gücü:
 * - "calisma-klasoru": ajanın kendi izin sistemi dosya yazmayı çalışma klasörüyle sınırlar.
 * - "kismi": yalnız bir kısmı sınırlanır (ör. dosya düzenleme sınırlı, komut çalıştırma sınırsız).
 * - "yok": ajan çalışma klasörü dışına yazabilir; arayüz bunu kullanıcıya göstermeli.
 */
export type SandboxLevel = "calisma-klasoru" | "kismi" | "yok";

export interface ModelProfile {
  baseUrl: string;
  modelName: string;
  apiKey: string;
}

export interface InvocationContext {
  cwd: string;
  /** Görev metnini içeren geçici dosyanın mutlak yolu (çalışma klasörü dışında, mod 600). */
  taskFile: string;
  /** detect()'in bulduğu tam yol. */
  command: string;
  permission: PermissionMode;
  /** Yalnız "Özel komut": kullanıcının yazdığı argümanlar (ayrıştırılmış). */
  customArgs?: string[];
  /** "komut-izinli" kipinde ajanın çalıştırabileceği komut önekleri (doğrulanmış, boş değil). */
  allowedCommands?: string[];
  /** K-02b: seçili model bağlantısı; çalıştırıcı applyModelProfile çıktısını ayrıca ekler. */
  modelProfile?: ModelProfile;
}

export interface Invocation {
  command: string;
  args: string[];
  /**
   * "task": görev metni olduğu gibi sürecin stdin'ine yazılır ve stdin kapatılır.
   * "task-json": görev, tek bir JSON satırına sarılıp yazılır (`{"event":"user","message":{"content":"<görev>"}}`); akış kipi isteyen ajanlar için.
   * Görev asla argümana gömülmez.
   */
  stdin?: "task" | "task-json";
  /** Bağdaştırıcının açıkça verdiği ek ortam değişkenleri. */
  env?: Record<string, string>;
}

export interface AgentEvent {
  kind: "text" | "tool" | "result" | "error" | "info";
  text: string;
}

export interface DetectResult {
  installed: boolean;
  path?: string;
  version?: string;
  /** Kurulu değilse gösterilecek kurulum ipucu. */
  hint?: string;
}

export interface PermissionOption {
  id: PermissionMode;
  label: string;
  /** Arayüzde gösterilecek uyarı (tehlikeli seçenekte zorunlu; kullanıcıdan ayrıca onay kutusu istenir). */
  warning?: string;
  /** Bilgi notu (onay istemez). */
  note?: string;
}

export interface AgentAdapter {
  id: string;
  label: string;
  description: string;
  /** PATH'te aranacak çıplak komut adı (özel komutta yok). */
  defaultCommand: string | null;
  installHint: string;
  sandbox: SandboxLevel;
  sandboxNote: string;
  permissionOptions: PermissionOption[];
  /** Görev metni ajana nasıl verilir (bilgi amaçlı; gerçek aktarım Invocation'dadır). */
  taskTransport: "stdin" | "dosya";
  /** Ajan sürecine, sunucunun ortamından açıkça aktarılacak değişken adları (yalnız tanımlıysa). */
  envPassThrough: string[];
  /** Doğrulama bilgisi: arayüz "denenmedi" rozetini buradan gösterir. */
  verification: { sources: string[]; verifiedAt: string; realRunTested: boolean };
  /** K-02b: bu ajan özel (OpenAI uyumlu /chat/completions) model bağlantısı alabilir mi. */
  supportsCustomModel: boolean;
  /** K-02b: açıksa belgelenmiş ortam değişkeni/bayrak kaynağı; kapalıysa neden kapalı olduğu. */
  customModelNote: string;
  /** K-02b: model bağlantısını ajanın beklediği ortam değişkenlerine/bayraklara çevirir. */
  applyModelProfile?(profile: ModelProfile): { env: Record<string, string>; args: string[] };
  detect(commandOverride?: string): Promise<DetectResult>;
  buildInvocation(ctx: InvocationContext): Invocation;
  /** İsteğe bağlı: ajanın yapılandırılmış çıktı satırını panel olayına çevirir. Tanımsızsa satır düz metindir. */
  parseLine?(line: string): AgentEvent | null;
}

/** Invocation.stdin kipine göre stdin'e yazılacak metin. */
export function stdinPayload(mode: "task" | "task-json", taskText: string): string {
  return mode === "task-json" ? `${JSON.stringify({ event: "user", message: { content: taskText } })}\n` : taskText;
}

export const PERMISSION_WARNING_ALL =
  "Tüm izin denetimleri kapatılır: ajan bu bilgisayarda çalışma klasörü dışı dahil her dosyayı değiştirebilir ve her komutu çalıştırabilir. Yalnız güvendiğiniz projelerde ve yedeğiniz varken kullanın.";
