"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api } from "@/lib/api";
import type { LLMProfile, Task } from "@/lib/types";

export function TaskPlannerModel({ task, onUpdated }: { task: Task | null; onUpdated: (task: Task) => void }) {
  const [profiles, setProfiles] = React.useState<LLMProfile[]>([]);
  const [id, setID] = React.useState(0);
  const [dirty, setDirty] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  const [message, setMessage] = React.useState("");
  const taskID = task?.id ?? "";
  const savedID = task?.planner_llm_profile_id ?? 0;
  const previousTask = React.useRef(taskID);
  React.useEffect(() => {
    const changed = previousTask.current !== taskID;
    previousTask.current = taskID;
    if (dirty && !changed) return;
    setID(savedID);
    if (changed) { setDirty(false); setError(""); setMessage(""); }
  }, [taskID, savedID, dirty]);
  const load = React.useCallback(async () => {
    setLoading(true); setError("");
    try { setProfiles(await api.llmProfiles()); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "加载 Planner 模型配置失败"); }
    finally { setLoading(false); }
  }, []);
  React.useEffect(() => { void load(); }, [load]);
  const edit = (next: number) => { setID(next); setDirty(true); setError(""); setMessage(""); };
  const save = async () => {
    if (!task) return;
    setSaving(true); setError(""); setMessage("");
    try {
      const updated = await api.updateTask(task.id, { planner_llm_profile_id: id });
      onUpdated(updated); setDirty(false); setMessage("已保存，下次规划调用生效。");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "保存模型设置失败"); }
    finally { setSaving(false); }
  };
  const missing = id > 0 && !profiles.some((profile) => Number(profile.id) === id);
  const disabled = !task || loading || saving;
  return <Card>
    <CardHeader>
      <CardTitle className="text-base">{"本任务 Planner · 模型分配"}</CardTitle>
      <CardDescription>{"指定此任务规划 Agent 使用的 LLM 配置，优先于原有 Planner 路由。保存后从下一次规划调用生效，已发出的调用保持原配置，不会自动启动或恢复任务。"}</CardDescription>
    </CardHeader>
    <CardContent className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={`planner-model-${taskID}`} className="min-w-24 text-sm font-medium">Planner</label>
        <NativeSelect id={`planner-model-${taskID}`} className="min-w-64 max-w-full" value={String(id)} disabled={disabled} onChange={(event) => edit(Number(event.target.value))}>
          <NativeSelectOption value="0">{"沿用原有 Planner 模型规则"}</NativeSelectOption>
          {missing && <NativeSelectOption value={String(id)}>{`配置 #${id} 已删除，请重新选择`}</NativeSelectOption>}
          {profiles.map((profile) => <NativeSelectOption key={profile.id} value={String(profile.id)}>{profile.name} · {profile.model}</NativeSelectOption>)}
        </NativeSelect>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={disabled} onClick={() => void save()}>{"保存 Planner 模型"}</Button>
        <Button variant="outline" disabled={loading || saving} onClick={() => void load()}>{"刷新模型列表"}</Button>
        <Button variant="ghost" disabled={disabled} onClick={() => edit(0)}>{"清空，沿用原规则"}</Button>
      </div>
      {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </CardContent>
  </Card>;
}
