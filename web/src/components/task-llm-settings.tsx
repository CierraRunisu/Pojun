"use client";

import * as React from "react";
import { TaskLLMProfileChain } from "@/components/task-llm-profile-chain";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";
import type { LLMProfile, Task } from "@/lib/types";

export function TaskLLMSettings({ task, onUpdated }: { task: Task | null; onUpdated: (patch: Partial<Task>) => void }) {
  const [profiles, setProfiles] = React.useState<LLMProfile[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [profileIDs, setProfileIDs] = React.useState<string[]>([]);
  const [activeID, setActiveID] = React.useState("");
  const [dirty, setDirty] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  const [message, setMessage] = React.useState("");
  const taskID = task?.id ?? "";
  const savedIDs = task?.llm_profile_ids?.length ? task.llm_profile_ids : task?.llm_profile_id ? [task.llm_profile_id] : [];
  const savedKey = JSON.stringify(savedIDs);
  const savedActive = task?.active_llm_profile_id ? String(task.active_llm_profile_id) : "";
  const previousTaskID = React.useRef(taskID);

  React.useEffect(() => {
    const changedTask = previousTaskID.current !== taskID;
    previousTaskID.current = taskID;
    if (dirty && !changedTask) return;
    const next: string[] = JSON.parse(savedKey).map(String);
    setProfileIDs(next);
    setActiveID(savedActive || next[0] || "");
    if (changedTask) { setDirty(false); setError(""); setMessage(""); }
  }, [taskID, savedKey, savedActive, dirty]);

  const loadProfiles = React.useCallback(async () => {
    setLoading(true);
    setError("");
    try { setProfiles(await api.llmProfiles()); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "加载模型列表失败，请重试"); }
    finally { setLoading(false); }
  }, []);
  React.useEffect(() => { void loadProfiles(); }, [loadProfiles]);

  const edit = () => { setDirty(true); setMessage(""); setError(""); };
  const save = async () => {
    if (!task) return;
    setSaving(true); setError(""); setMessage("");
    try {
      const selected = profileIDs.includes(activeID) ? activeID : profileIDs[0];
      const result = await api.updateTaskLLMProfiles(task.id, profileIDs.map(Number), selected ? Number(selected) : undefined);
      const next = result.llm_profile_ids ?? [];
      onUpdated({
        llm_profile_ids: next,
        llm_profile_id: next[0],
        active_llm_profile_id: result.active_llm_profile_id,
        llm_failover_state: result.llm_failover_state,
      });
      setDirty(false);
      setMessage("已保存，将用于后续模型调用。");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "保存模型设置失败"); }
    finally { setSaving(false); }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{"本任务 LLM · 自定义模型"}</CardTitle>
        <CardDescription>{"选择本任务使用的模型，可配置多个备选并调整顺序。清空选择后跟随全局。保存后从下一次模型调用开始生效，已发出的请求继续使用原模型；任务暂停状态保持不变。"}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <TaskLLMProfileChain
          profiles={profiles}
          value={profileIDs}
          onValueChange={(next) => { edit(); setProfileIDs(next); setActiveID((current) => next.includes(current) ? current : next[0] ?? ""); }}
          activeProfileId={activeID}
          onActiveProfileChange={(next) => { edit(); setActiveID(next); }}
          inputId={`task-overview-llm-${taskID}`}
          disabled={!task || loading || saving}
        />
        <p className="text-xs text-muted-foreground">{"已保存的本任务 Worker 模型分配优先；其余 Agent 和全局 Worker 池仍按各自绑定使用模型。"}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={!task || loading || saving} onClick={() => void save()}>{"保存模型设置"}</Button>
          <Button variant="outline" disabled={loading || saving} onClick={() => void loadProfiles()}>{"刷新模型列表"}</Button>
          <Button variant="ghost" disabled={!task || saving || loading || profileIDs.length === 0} onClick={() => { edit(); setProfileIDs([]); setActiveID(""); }}>{"清空，跟随全局"}</Button>
        </div>
        {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}
