import type { NodeType } from "./types";

/** Düğüm tiplerinin Türkçe etiketleri ve renkleri (harita + ağaç ortak kullanır). */
export const NODE_TYPE_META: Record<NodeType, { label: string; color: string }> = {
  module: { label: "Modül", color: "#818cf8" },
  feature: { label: "Özellik", color: "#38bdf8" },
  data_model: { label: "Veri Modeli", color: "#34d399" },
  integration: { label: "Entegrasyon", color: "#f472b6" },
  rule: { label: "İş Kuralı", color: "#fbbf24" },
  screen: { label: "Ekran", color: "#a78bfa" },
};

export const PRIORITY_LABEL: Record<string, string> = {
  low: "Düşük",
  medium: "Orta",
  high: "Yüksek",
};

export const STATUS_LABEL: Record<string, string> = {
  planned: "Planlandı",
  in_progress: "Devam Ediyor",
  done: "Tamamlandı",
  verified: "Doğrulandı",
};

export const CATEGORY_LABEL: Record<string, string> = {
  feature: "Yeni Özellik",
  architecture: "Mimari / Teknik",
  ux: "Kullanıcı Deneyimi",
  quick_win: "Hızlı Kazanım",
};

export const FORMAT_LABEL: Record<string, string> = {
  master: "Tek Parça Ana Prompt",
  phased: "Fazlı Uygulama Planı",
  steps: "Çok Aşamalı Plan (onaylı adımlar)",
  docs: "Teknik Doküman Paketi",
  all: "Herşey (Tüm Formatlar)",
  delta: "Fark Promptu (iki sürüm arası)",
};
