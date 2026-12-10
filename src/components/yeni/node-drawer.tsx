"use client";

import { useMemo, useState } from "react";
import { Pencil, Plus, Square, Trash2 } from "lucide-react";
import type { StructureNode } from "@/lib/types";
import { acceptanceOf } from "@/lib/types";
import { ACCEPTANCE_REQUIRED_TYPES } from "@/lib/ops";
import { makeNodeId, removeNodeFromWork } from "@/lib/edit-ops";
import { statusOf } from "@/lib/diff";
import { formatDate } from "@/lib/client-api";
import type { StudioApi } from "../use-studio";
import DrawerFrame from "./drawer";
import NodeEditForm from "./node-edit";
import { Badge, Button, Checkbox, Fold, Input } from "./ui";
import { PRIORITY_TEXT, STATUS_TEXT, TYPE_LABEL } from "./format";

/** Seçili düğümü bulur: düzenleme kopyası, gösterilen sürüm, önceki sürüm sırasıyla (klasik Detay sekmesiyle aynı sıra). */
export function useDrawerNode(s: StudioApi, id: string | null): StructureNode | null {
  const { canEdit, workNodes, mapVersion, mapPrev } = s;
  return useMemo(() => {
    if (!id) return null;
    return (canEdit ? workNodes.find((n) => n.id === id) : undefined) ?? mapVersion?.structure.nodes.find((n) => n.id === id) ?? mapPrev?.structure.nodes.find((n) => n.id === id) ?? null;
  }, [id, canEdit, workNodes, mapVersion, mapPrev]);
}

export function NodeDrawer({ s, node, onClose }: { s: StudioApi; node: StructureNode; onClose: () => void }) {
  const { detail, mapVersion, canEdit, workNodes, baseNodes, setEditNodes, setSelectedNodeId } = s;
  const brokenIds = detail?.testHealth.brokenNodeIds ?? [];
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [childTitle, setChildTitle] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!detail || !mapVersion) return null;
  const id = node.id;
  const inView = mapVersion.structure.nodes.some((n) => n.id === id) || (canEdit && workNodes.some((n) => n.id === id));
  const removed = !inView;
  const isNew = canEdit && !baseNodes.some((n) => n.id === id);
  const old = baseNodes.find((n) => n.id === id);
  const dirty = canEdit && (!old || (["parentId", "type", "title", "description", "priority", "status"] as const).some((f) => old[f] !== node[f]) || JSON.stringify(acceptanceOf(old)) !== JSON.stringify(acceptanceOf(node)));
  const diffState = statusOf(mapVersion.diff, "nodes", id);
  const criteria = acceptanceOf(node);
  const history = detail.versions.map((v) => ({ v, n: v.structure.nodes.find((x) => x.id === id) })).filter((h): h is { v: typeof h.v; n: StructureNode } => !!h.n);
  const pool = canEdit ? workNodes : mapVersion.structure.nodes;
  const kids = pool.filter((n) => n.parentId === id);
  const isRoot = node.parentId === null;
  const needsCriteria = (ACCEPTANCE_REQUIRED_TYPES as readonly string[]).includes(node.type);

  const addChild = () => {
    const title = childTitle.trim();
    if (!title) return;
    const child: StructureNode = { id: makeNodeId(title, workNodes.map((n) => n.id)), parentId: id, type: "feature", title, description: "", priority: "medium", status: "planned" };
    setEditNodes([...workNodes, child]);
    setChildTitle("");
    setAdding(false);
    setSelectedNodeId(child.id);
  };
  const remove = () => {
    setEditNodes(removeNodeFromWork(workNodes, id));
    setConfirmDelete(false);
    setSelectedNodeId(null);
  };

  const footer =
    canEdit && !removed ? (
      confirmDelete ? (
        <div className="space-y-3">
          <p className="text-base">
            &quot;{node.title}&quot; silinsin mi?{kids.length > 0 ? ` Altındaki ${kids.length} düğüm silinmez, köke bağlanır.` : ""} Kaydet&apos;e basana kadar sürüm yazılmaz.
          </p>
          <div className="flex gap-2">
            <Button variant="danger" onClick={remove}>Sil</Button>
            <Button variant="text" onClick={() => setConfirmDelete(false)}>Vazgeç</Button>
          </div>
        </div>
      ) : adding ? (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addChild();
          }}
        >
          <Input aria-label="Alt düğümün başlığı" placeholder="Alt düğümün başlığı" value={childTitle} autoFocus onChange={(e) => setChildTitle(e.target.value)} />
          <Button type="submit" variant="secondary" disabled={!childTitle.trim()}>Ekle</Button>
          <Button variant="text" onClick={() => setAdding(false)}>Vazgeç</Button>
        </form>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={() => setEditing((v) => !v)} aria-pressed={editing}>
            <Pencil className="h-4 w-4" /> {editing ? "Düzenlemeyi kapat" : "Düzenle"}
          </Button>
          <Button variant="secondary" onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" /> Alt düğüm ekle
          </Button>
          {!isRoot && (
            <Button variant="danger" className="justify-self-start" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="h-4 w-4" /> Sil
            </Button>
          )}
        </div>
      )
    ) : null;

  return (
    <DrawerFrame label="Düğüm ayrıntısı" title={node.title || "Başlıksız düğüm"} subtitle={`${TYPE_LABEL[node.type]} · ${STATUS_TEXT[node.status]}`} focusKey={id} onClose={onClose} footer={footer}>
      <div className="space-y-6">
        {(removed || dirty || diffState !== "unchanged" || brokenIds.includes(id)) && (
          <div className="flex flex-wrap gap-2">
            {removed && <Badge tone="removed">Bu sürümde yok</Badge>}
            {!removed && diffState === "added" && <Badge tone="added">Yeni</Badge>}
            {!removed && diffState === "modified" && <Badge tone="modified">Değişti</Badge>}
            {brokenIds.includes(id) && <Badge tone="removed">Bozuldu: testi kalıyor</Badge>}
            {dirty && <Badge tone="modified">{isNew ? "Yeni, kaydedilmedi" : "Değişti, kaydedilmedi"}</Badge>}
          </div>
        )}

        {editing && canEdit && !removed ? (
          <NodeEditForm node={node} nodes={workNodes} onChange={setEditNodes} />
        ) : (
          <>
            <section>
              <h3 className="mb-1 text-sm font-semibold text-muted">Açıklama</h3>
              <p className="text-base">{node.description || <span className="text-muted">Açıklama yok.</span>}</p>
            </section>
            <section data-testid="node-acceptance">
              <h3 className="mb-2 text-sm font-semibold text-muted">Bitti sayılması için</h3>
              {criteria.length > 0 ? (
                <ul className="space-y-2">
                  {criteria.map((c, i) => (
                    <li key={i} className="flex gap-3 text-base">
                      <Square aria-hidden className="mt-1 h-4 w-4 shrink-0 text-muted" />
                      <span>{c}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-base text-muted" data-testid={needsCriteria ? "node-no-acceptance" : undefined}>{needsCriteria ? "Henüz ölçüt yok." : "Bu tür için ölçüt gerekmez."}</p>
              )}
            </section>
            {kids.length > 0 && (
              <section>
                <h3 className="mb-2 text-sm font-semibold text-muted">Alt düğümler</h3>
                <ul className="space-y-1">
                  {kids.map((k) => (
                    <li key={k.id}>
                      <button type="button" onClick={() => setSelectedNodeId(k.id)} className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-[10px] px-3 text-left text-base hover:bg-panel2">
                        <span className="min-w-0 truncate">{k.title}</span>
                        <span className="shrink-0 text-[13px] text-muted">{TYPE_LABEL[k.type]}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}

        <Fold title="Sürüm geçmişi" count={history.length}>
          <ul className="space-y-3">
            {history.map(({ v, n }) => {
              const st = statusOf(v.diff, "nodes", id);
              return (
                <li key={v.id} className="rounded-[10px] border border-edge p-3 text-base">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">Sürüm {v.versionNumber}</span>
                    {st === "added" && <Badge tone="added">Yeni</Badge>}
                    {st === "modified" && <Badge tone="modified">Değişti</Badge>}
                    <span className="ml-auto text-[13px] text-muted">{formatDate(v.createdAt)}</span>
                  </div>
                  <p className="mt-1">{n.title}</p>
                  {n.description && <p className="mt-0.5 text-sm text-muted">{n.description}</p>}
                </li>
              );
            })}
            {history.length === 0 && <li className="text-base text-muted">{isNew ? "Yeni düğüm: kaydedilene kadar geçmişi yok." : "Bu düğüm hiçbir sürümde bulunamadı."}</li>}
          </ul>
        </Fold>

        <Fold title="Ayrıntı">
          <dl className="space-y-2 text-base">
            <div><dt className="text-sm text-muted">Düğüm kimliği</dt><dd className="font-mono text-sm">{node.id}</dd></div>
            {node.parentId && <div><dt className="text-sm text-muted">Üst düğüm kimliği</dt><dd className="font-mono text-sm">{node.parentId}</dd></div>}
            <div><dt className="text-sm text-muted">Öncelik</dt><dd>{PRIORITY_TEXT[node.priority]}</dd></div>
          </dl>
        </Fold>
      </div>
    </DrawerFrame>
  );
}

/** Taslaktaki silme önerileri: işaretlenenler kabulle birlikte silinir. */
export function RemovalsDrawer({ s, onClose }: { s: StudioApi; onClose: () => void }) {
  const { draft, approvedRemovals, setApprovedRemovals, busy } = s;
  if (!draft) return null;
  const kind = { node: "Düğüm", edge: "Bağlantı", techDecision: "Teknik karar" } as Record<string, string>;
  return (
    <DrawerFrame label="Silme önerileri" title="Silme önerileri" subtitle={`${draft.removals.length} öneri`} focusKey="removals" onClose={onClose}>
      <p className="mb-4 text-base text-muted">Model bunları silmek istiyor. İşaretlediklerin kabulle birlikte silinir. İşaretlemediklerin kalır.</p>
      <ul className="space-y-1">
        {draft.removals.map((r) => (
          <li key={r.key}>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-[10px] px-3 py-2 hover:bg-panel2">
              <Checkbox
                checked={approvedRemovals.includes(r.key)}
                disabled={!!busy}
                onChange={() => setApprovedRemovals((a) => (a.includes(r.key) ? a.filter((k) => k !== r.key) : [...a, r.key]))}
              />
              <span className="text-base">
                <span className="block text-[13px] text-muted">{kind[r.kind] ?? r.kind}</span>
                {r.label}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </DrawerFrame>
  );
}
