"use client";

import { Plus, Trash2 } from "lucide-react";
import type { StructureNode, NodeType } from "@/lib/types";
import { NODE_TYPES, acceptanceOf } from "@/lib/types";
import { descendantIds } from "@/lib/edit-ops";
import { Button, Field, IconButton, Input, Select, Textarea } from "./ui";
import { PRIORITY_TEXT, STATUS_TEXT, TYPE_LABEL } from "./format";

const PRIORITIES = ["low", "medium", "high"] as const;
/** "Doğrulandı" elle seçilemez: yalnız testler geçince uygulama atar (T-04). */
const STATUSES = ["planned", "in_progress", "done"] as const;

/** Düğüm düzenleme formu (çekmecede). Değişiklikler çalışma kopyasında birikir; sürüm yalnız şeritteki "Kaydet" ile yazılır. */
export default function NodeEditForm({ node, nodes, onChange }: { node: StructureNode; nodes: StructureNode[]; onChange: (nodes: StructureNode[]) => void }) {
  const isRoot = node.parentId === null;
  const criteria = acceptanceOf(node);
  const set = (patch: Partial<StructureNode>) => onChange(nodes.map((n) => (n.id === node.id ? { ...n, ...patch } : n)));
  const blocked = new Set([node.id, ...descendantIds(nodes, node.id)]);
  return (
    <div className="space-y-5">
      <Field label="Başlık">
        <Input value={node.title} onChange={(e) => set({ title: e.target.value })} aria-invalid={!node.title.trim() || undefined} />
      </Field>
      <Field label="Açıklama">
        <Textarea rows={4} value={node.description} onChange={(e) => set({ description: e.target.value })} />
      </Field>
      <div className="space-y-2" data-testid="criteria-editor">
        <p className="text-sm font-medium">Bitti sayılması için</p>
        <p className="text-sm text-muted">Her satır sınanabilir bir madde olsun: koşul ve beklenen sonuç.</p>
        {criteria.map((c, i) => (
          <div key={i} className="flex gap-2">
            <Input
              value={c}
              autoFocus={c === "" && i === criteria.length - 1}
              aria-label={`Ölçüt ${i + 1}`}
              placeholder="Boş başlıkla kayıt denenirse hata gösterilir"
              onChange={(e) => set({ acceptance: criteria.map((x, j) => (j === i ? e.target.value : x)) })}
            />
            <IconButton aria-label={`Ölçüt ${i + 1} sil`} onClick={() => set({ acceptance: criteria.filter((_, j) => j !== i) })}>
              <Trash2 className="h-4 w-4" />
            </IconButton>
          </div>
        ))}
        <Button variant="secondary" onClick={() => set({ acceptance: [...criteria, ""] })}>
          <Plus className="h-4 w-4" /> Ölçüt ekle
        </Button>
        {node.status === "verified" && <p className="text-sm text-modified">Başlık, açıklama, tür ya da ölçüt değişirse &quot;Doğrulandı&quot; durumu &quot;Yapıldı&quot;ya düşer.</p>}
      </div>
      <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2">
        <Field label="Öncelik">
          <Select className="w-full" value={node.priority} onChange={(e) => set({ priority: e.target.value as StructureNode["priority"] })}>
            {PRIORITIES.map((v) => <option key={v} value={v}>{PRIORITY_TEXT[v]}</option>)}
          </Select>
        </Field>
        <Field label="Durum">
          <Select className="w-full" value={node.status} onChange={(e) => set({ status: e.target.value as StructureNode["status"] })}>
            {STATUSES.map((v) => <option key={v} value={v}>{STATUS_TEXT[v]}</option>)}
            {node.status === "verified" && <option value="verified" disabled>{STATUS_TEXT.verified} (yalnız testle)</option>}
          </Select>
        </Field>
        <Field label="Tür">
          <Select className="w-full" value={node.type} onChange={(e) => set({ type: e.target.value as NodeType })}>
            {NODE_TYPES.map((v) => <option key={v} value={v}>{TYPE_LABEL[v]}</option>)}
          </Select>
        </Field>
        {!isRoot && (
          <Field label="Üst düğüm">
            <Select className="w-full" value={node.parentId ?? ""} onChange={(e) => set({ parentId: e.target.value })}>
              {nodes.filter((n) => !blocked.has(n.id)).map((n) => <option key={n.id} value={n.id}>{n.title}</option>)}
            </Select>
          </Field>
        )}
      </div>
    </div>
  );
}
