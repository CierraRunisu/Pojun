"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { WorkerModelPicker } from "@/components/worker-model-picker";
import { api } from "@/lib/api";
import type { LLMProfile, Task } from "@/lib/types";

export function TaskWorkerModels({ task, onUpdated }: { task: Task | null; onUpdated: (task: Task) => void }) {
  const [profiles, setProfiles] = React.useState<LLMProfile[]>([]);
  const [globalWorkers, setGlobalWorkers] = React.useState<number | null>(null);
  const [ids, setIDs] = React.useState<number[]>([]);
  const [dirty, setDirty] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  const [message, setMessage] = React.useState("");
  const taskID = task?.id ?? "";
  const savedKey = JSON.stringify(task?.worker_llm_profile_ids ?? []);
  const previousTask = React.useRef(taskID);
  const count = Math.min(50, Math.max(1, task?.worker_count || globalWorkers || 3));

  React.useEffect(() => {
    const changed = previousTask.current !== taskID;
    previousTask.current = taskID;
    if (dirty && !changed) return;
    setIDs(JSON.parse(savedKey));
    if (changed) { setDirty(false); setError(""); setMessage(""); }
  }, [taskID, savedKey, dirty]);

  const load = React.useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [nextProfiles, settings] = await Promise.all([api.llmProfiles(), api.settings()]);
      setProfiles(nextProfiles); setGlobalWorkers(settings.workers ?? 3);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "加载 Worker 模型配置失败");
    } finally { setLoading(false); }
  }, []);
  React.useEffect(() => { void load(); }, [load]);

  const edit = () => { setDirty(true); setMessage(""); setError(""); };
  const save = async () => {
    if (!task) return;
    setSaving(true); setError(""); setMessage("");
    try {
      const next = Array.from({ length: Math.max(count, ids.length) }, (_, i) => ids[i] ?? 0);
      const updated = await api.updateTask(task.id, { worker_llm_profile_ids: next });
      onUpdated(updated); setDirty(false); setMessage("已保存；运行中的 Worker 平滑更新，未启动的任务下次启动时应用。");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "保存模型设置失败");
    } finally { setSaving(false); }
  };

  return <Card>
    <CardHeader>
      <CardTitle className="text-base">{"本任务 Worker · 模型分配"}</CardTitle>
      <CardDescription>{"按 Worker 序号选择已有 LLM 配置。未指定的跟随任务默认模型（任务 LLM 链，未设置则跟随全局）。保存后平滑热更新；正在执行的意图完成后切换模型，不中断当前工作。"}</CardDescription>
    </CardHeader>
    <CardContent className="flex flex-col gap-3">
      <WorkerModelPicker profiles={profiles} count={count} value={ids} idPrefix={`worker-model-${taskID}`} disabled={!task || loading || saving}
        onChange={(next) => { edit(); setIDs(next); }} />
      <p className="text-xs text-muted-foreground">{"保存后使用此任务的分配，取代全局 Worker 模型池和 Worker 角色绑定。密钥统一保存在 LLM 配置中。减少并发时保留多余序号的分配，增加后恢复。"}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={!task || loading || saving} onClick={() => void save()}>{"保存 Worker 模型分配"}</Button>
        <Button variant="outline" disabled={loading || saving} onClick={() => void load()}>{"刷新模型列表"}</Button>
        <Button variant="ghost" disabled={!task || loading || saving} onClick={() => { edit(); setIDs(Array(count).fill(0)); }}>{"全部跟随任务默认"}</Button>
      </div>
      {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </CardContent>
  </Card>;
}
