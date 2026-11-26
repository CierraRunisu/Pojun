"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import type { Task, TaskLLMResolutions } from "@/lib/types";

export function TaskWorkerCount({ task, onUpdated }: { task: Task | null; onUpdated: (task: Task) => void }) {
  const [value, setValue] = React.useState("0");
  const [dirty, setDirty] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [resolution, setResolution] = React.useState<TaskLLMResolutions | null>(null);
  const [globalCount, setGlobalCount] = React.useState(3);
  const id = task?.id;
  React.useEffect(() => { setValue(String(task?.worker_count ?? 0)); setDirty(false); setError(""); setMessage(""); }, [id]);
  React.useEffect(() => { if (!dirty) setValue(String(task?.worker_count ?? 0)); }, [task?.worker_count, dirty]);
  React.useEffect(() => {
    if (!id) return;
    let cancelled = false;
    const load = async () => {
      try {
        const [next, settings] = await Promise.all([api.taskLLMResolution(id), api.settings()]);
        if (!cancelled) { setResolution(next); setGlobalCount(settings.workers || 3); }
      } catch { /* the editable settings remain usable while status retries */ }
    };
    void load();
    const timer = window.setInterval(() => void load(), 5000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [id]);
  const save = async () => {
    if (!task) return;
    const count = Number(value);
    if (!Number.isInteger(count) || count < 0 || count > 50) { setError("请输入 0–50 的整数"); return; }
    setSaving(true); setError(""); setMessage("");
    try {
      onUpdated(await api.updateTask(task.id, { worker_count: count }));
      setDirty(false); setMessage("已保存；运行中的意图完成后平滑更新，暂停状态保持不变。");
      setResolution(await api.taskLLMResolution(task.id));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "保存失败"); }
    finally { setSaving(false); }
  };
  return <Card>
    <CardHeader>
      <CardTitle className="text-base">工作并发 · 本任务 Worker 数</CardTitle>
      <CardDescription>0 跟随全局；1–50 为本任务覆盖。缩容等待当前意图完成，不中断工作。未启动的任务下次启动时应用。</CardDescription>
    </CardHeader>
    <CardContent className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={`worker-count-${id}`} className="text-sm">Worker 数量（0–50）</label>
        <Input id={`worker-count-${id}`} className="w-28" type="number" min={0} max={50} step={1} value={value} disabled={!task || saving} onChange={(event) => { setValue(event.target.value); setDirty(true); setMessage(""); }} />
        <Button disabled={!task || saving} onClick={() => void save()}>保存并发设置</Button>
      </div>
      <p className="text-xs text-muted-foreground">实际存活 / 保存目标：{resolution?.workers_applied ? Object.keys(resolution.workers ?? {}).length : 0} / {task?.worker_count || globalCount}（实际包含正在退出的旧代 Worker）</p>
      {resolution?.workers_converged === false && <p role="status" className="text-sm text-muted-foreground">配置更新中：等待当前意图写回后切换。</p>}
      <div className="grid gap-1 text-xs text-muted-foreground">
        {Object.entries(resolution?.workers ?? {}).map(([slot, model]) => <p key={slot}>{slot} · {resolution?.workers_applied ? "当前" : "计划"}：{model.available ? model.name || model.model : model.reason || "配置不可用"}{resolution?.workers_pending?.[slot] && ` · 待应用：${resolution.workers_pending[slot].name || resolution.workers_pending[slot].model || resolution.workers_pending[slot].reason || "不可用"}`}</p>)}
      </div>
      {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </CardContent>
  </Card>;
}
