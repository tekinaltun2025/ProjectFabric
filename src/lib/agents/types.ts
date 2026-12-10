/**
 * Kod ajanı bağdaştırıcı arayüzü (K-02a). Çalıştırıcı (src/lib/runs) ajanı tanımaz; yalnız bu arayüzün
 * verdiği komutu, argümanları ve görev aktarma biçimini kullanır. Yeni ajan eklemek için src/lib/agents/
 * altına bir dosya yazıp index.ts içindeki listeye eklemek yeter.
 */

/** "varsayilan": ajan yalnız çalışma klasöründe dosya düzenler, onay sormaz. "tum-izinler": her denetim kapalı (tehlikeli). */
export type PermissionMode = "varsayilan" | "tum-izinler";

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
  /** K-02b: seçili model bağlantısı (şimdilik hiçbir bağdaştırıcı kullanmaz). */
  modelProfile?: ModelProfile;
}

export interface Invocation {
  command: string;
  args: string[];
  /** "task" ise görev dosyasının içeriği sürecin stdin'ine yazılır. Görev asla argümana gömülmez. */
  stdin?: "task";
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
  /** Arayüzde gösterilecek uyarı (tehlikeli seçenekte zorunlu). */
  warning?: string;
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
  /** K-02b: bu ajan özel model bağlantısı alabilir mi. */
  supportsCustomModel: boolean;
  /** K-02b: model bağlantısını ajanın beklediği ortam değişkenlerine/bayraklara çevirir. */
  applyModelProfile?(profile: ModelProfile): { env: Record<string, string>; args: string[] };
  detect(commandOverride?: string): Promise<DetectResult>;
  buildInvocation(ctx: InvocationContext): Invocation;
  /** İsteğe bağlı: ajanın yapılandırılmış çıktı satırını panel olayına çevirir. Tanımsızsa satır düz metindir. */
  parseLine?(line: string): AgentEvent | null;
}

export const PERMISSION_WARNING_ALL =
  "Tüm izin denetimleri kapatılır: ajan bu bilgisayarda çalışma klasörü dışı dahil her dosyayı değiştirebilir ve her komutu çalıştırabilir. Yalnız güvendiğiniz projelerde ve yedeğiniz varken kullanın.";
