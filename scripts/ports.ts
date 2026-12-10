/** Test portları: ortam değişkeniyle değiştirilebilir (STUDIO_TEST_PORT, STUDIO_TEST_LLM_PORT). */
const num = (v: string | undefined, d: number) => (v && /^\d+$/.test(v) ? Number(v) : d);

export const APP_PORT = num(process.env.STUDIO_TEST_PORT, 3100);
export const LLM_PORT = num(process.env.STUDIO_TEST_LLM_PORT, 3101);
export const APP_URL = `http://127.0.0.1:${APP_PORT}`;
export const LLM_URL = `http://127.0.0.1:${LLM_PORT}`;
