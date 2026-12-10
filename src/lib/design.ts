import { DEFAULT_DESIGN, DEFAULT_THEME, THEMES } from "./themes";

/** localStorage anahtarları: tasarım ("yeni" | "klasik") ve tema kimliği. */
export const DESIGN_KEY = "pes-tasarim";
export const THEME_KEY = "pes-tema";

/**
 * <head> içinde, boyamadan önce çalışan satır içi betik: seçimi okuyup <html> niteliklerini ayarlar.
 * localStorage erişimi try/catch içindedir; okunamazsa varsayılan (yeni / Kâğıt) kalır.
 */
export const bootScript = `(function(){var h=document.documentElement;try{var d=localStorage.getItem("${DESIGN_KEY}"),t=localStorage.getItem("${THEME_KEY}"),ids=${JSON.stringify(THEMES.map((x) => x.id))};h.setAttribute("data-design",d==="klasik"?"klasik":"${DEFAULT_DESIGN}");h.setAttribute("data-theme",ids.indexOf(t)>-1?t:"${DEFAULT_THEME}")}catch(e){}})();`;
