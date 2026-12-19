"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowUp, Folder, GitBranch } from "lucide-react";
import { clientApi } from "@/lib/client-api";
import { Badge, Button, Input, Modal, Notice, Spinner } from "./ui";

type Listing = Awaited<ReturnType<typeof clientApi.browseDirs>>;

/** Klasör gezgini penceresi: yalnız ev dizini içi, yalnız klasörler. Klasöre tıkla = içine gir; "Bu klasörü seç" = yolu döndür. */
export default function FolderPicker({ open, onOpenChange, start, onPick }: { open: boolean; onOpenChange: (v: boolean) => void; start?: string; onPick: (path: string) => void }) {
  const [list, setList] = useState<Listing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);

  const go = useCallback(async (path?: string) => {
    setLoading(true);
    setError(null);
    try {
      setList(await clientApi.browseDirs(path));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setName("");
    // Başlangıç yolu geçersizse (silinmiş klasör) varsayılana düşer.
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        setList(await clientApi.browseDirs(start || undefined).catch(() => clientApi.browseDirs()));
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    })();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const create = async () => {
    if (!list || !name.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const { path } = await clientApi.makeFolder(list.path, name.trim());
      setName("");
      await go(path);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setCreating(false);
    }
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Klasör seç" description="Kodun yazılacağı klasörü bul. Yalnız ev dizinindeki klasörler görünür.">
      <div className="space-y-4" data-testid="folder-picker">
        <div className="flex items-start gap-2">
          <Button variant="secondary" onClick={() => list?.parent && void go(list.parent)} disabled={!list?.parent || loading} aria-label="Üst klasör" className="shrink-0">
            <ArrowUp aria-hidden className="h-4 w-4" />
          </Button>
          <p className="min-w-0 flex-1 break-all py-2 font-mono text-sm" data-testid="picker-path">{list?.path ?? "…"}</p>
        </div>
        {error && <Notice tone="removed" role="alert">{error}</Notice>}
        <div className="max-h-[40dvh] overflow-y-auto rounded-[10px] border border-edge" data-testid="picker-list">
          {loading && !list ? (
            <div className="flex items-center gap-2 p-4 text-base text-muted"><Spinner className="h-4 w-4" /> Yükleniyor…</div>
          ) : list && list.dirs.length === 0 ? (
            <p className="p-4 text-base text-muted">Bu klasörde alt klasör yok.</p>
          ) : (
            <ul className="divide-y divide-edge">
              {list?.dirs.map((d) => (
                <li key={d.name}>
                  <button type="button" onClick={() => list && void go(`${list.path}/${d.name}`)} className="flex min-h-11 w-full cursor-pointer items-center gap-3 px-3 py-2 text-left text-base hover:bg-panel2">
                    <Folder aria-hidden className="h-5 w-5 shrink-0 text-muted" />
                    <span className="min-w-0 flex-1 truncate">{d.name}</span>
                    {d.git && <Badge icon={<GitBranch aria-hidden className="h-3.5 w-3.5" />}>git</Badge>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Yeni klasörün adı" aria-label="Yeni klasörün adı" autoComplete="off" spellCheck={false} onKeyDown={(e) => { if (e.key === "Enter") void create(); }} data-testid="picker-new-name" />
          <Button variant="secondary" onClick={() => void create()} busy={creating} disabled={!name.trim() || !list} className="shrink-0">Yeni klasör</Button>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="text" onClick={() => onOpenChange(false)}>Vazgeç</Button>
          <Button variant="primary" disabled={!list || loading} onClick={() => list && onPick(list.path)} data-testid="picker-choose">Bu klasörü seç</Button>
        </div>
      </div>
    </Modal>
  );
}
